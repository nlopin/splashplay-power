import { beforeEach, describe, expect, it, vi } from "vitest";
import type { APIContext } from "astro";

import { COUPLES_PRICE } from "@/services/catalog/couplesPricing";

const mocks = vi.hoisted(() => ({
  getAvailability: vi.fn(),
  createHostedCheckoutSession: vi.fn(),
}));

vi.mock("@/services/mcp/rateLimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
}));
vi.mock("@/services/availability", () => ({
  getAvailability: mocks.getAvailability,
}));
vi.mock("@/services/checkout/createCheckoutSession", () => ({
  createHostedCheckoutSession: mocks.createHostedCheckoutSession,
}));
vi.mock("@/services/checkout/status", () => ({
  getCheckoutSessionStatus: vi.fn(),
}));

const { GET, POST } = await import("./mcp");

const SLOT = "2026-12-05T09:15:00Z";

type RpcBody = {
  result: {
    tools?: {
      name: string;
      title?: string;
      annotations?: Record<string, unknown>;
    }[];
    content?: { type: string; text: string }[];
    isError?: boolean;
    instructions?: string;
  };
};

async function rpc(method: string, params?: unknown): Promise<RpcBody> {
  const request = new Request("https://splashplay.es/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const res = await POST({
    request,
    clientAddress: "203.0.113.1",
  } as APIContext);
  return (await res.json()) as RpcBody;
}

async function callTool(name: string, args: Record<string, unknown>) {
  const { result } = await rpc("tools/call", { name, arguments: args });
  const text = result.content?.[0]?.text ?? "";
  return { isError: result.isError === true, text };
}

function parseResult(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>;
}

async function listTools() {
  return (await rpc("tools/list")).result.tools ?? [];
}

const COUPLES_QUOTE = {
  eventType: "couples",
  datetime: SLOT,
  guests: 2,
  activityFormat: "splash",
  picture: "one_big",
  lang: "en",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAvailability.mockResolvedValue([{ time: SLOT }]);
  mocks.createHostedCheckoutSession.mockResolvedValue({
    id: "cs_test_1",
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
  });
});

describe("POST /api/mcp tools/list", () => {
  it("gives every tool a title and explicit readOnly, destructive and openWorld hints", async () => {
    const tools = await listTools();
    expect(tools).toHaveLength(8);
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe("boolean");
      expect(typeof tool.annotations?.destructiveHint, tool.name).toBe(
        "boolean",
      );
      expect(typeof tool.annotations?.openWorldHint, tool.name).toBe("boolean");
    }
  });

  it("marks only create_booking_checkout as a write", async () => {
    const tools = await listTools();
    const writes = tools.filter(
      (tool) => tool.annotations?.readOnlyHint === false,
    );
    expect(writes.map((tool) => tool.name)).toEqual([
      "create_booking_checkout",
    ]);
    expect(
      tools.every((tool) => tool.annotations?.destructiveHint === false),
    ).toBe(true);
  });
});

describe("GET /api/mcp", () => {
  it("lists the same tools as tools/list", async () => {
    const res = await GET({
      request: new Request("https://splashplay.es/api/mcp"),
    } as APIContext);
    const info = (await res.json()) as { tools: string[] };
    const tools = await listTools();
    expect(info.tools).toEqual(tools.map((tool) => tool.name));
  });
});

describe("check_availability", () => {
  it("gives each slot its Barcelona local time", async () => {
    const result = await callTool("check_availability", {
      eventType: "couples",
    });
    expect(parseResult(result.text)).toEqual([
      { time: SLOT, local: "2026-12-05 10:15" },
    ]);
  });
});

describe("POST /api/mcp initialize", () => {
  it("sends instructions that require confirmation before checkout", async () => {
    const { result } = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(result.instructions).toMatch(/quote_booking/);
    expect(result.instructions).toMatch(/confirm/i);
  });
});

describe("quote_booking", () => {
  it.each(["splash", "pouring"])(
    "gives couples a canvas each when no canvas option is chosen (%s)",
    async (activityFormat) => {
      const { picture: _omitted, ...withoutPicture } = COUPLES_QUOTE;
      const result = await callTool("quote_booking", {
        ...withoutPicture,
        activityFormat,
      });
      expect(result.isError).toBe(false);
      expect(parseResult(result.text).amountCents).toBe(
        COUPLES_PRICE.individual,
      );
    },
  );

  it("asks family and friends for the canvas type", async () => {
    const result = await callTool("quote_booking", {
      eventType: "friends",
      datetime: SLOT,
      guests: 3,
      activityFormat: "splash",
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/Ask the user/);
  });

  it("quotes a friends session for one adult and one kid", async () => {
    const result = await callTool("quote_booking", {
      eventType: "friends",
      datetime: SLOT,
      guests: 2,
      kids: 1,
      activityFormat: "splash",
      canvasType: "standard",
      lang: "en",
    });
    expect(result.isError).toBe(false);
    const quote = parseResult(result.text);
    expect(quote.amountCents).toBe(9000);
    expect(quote.summary).toContain("1 adult, 1 kid");
  });

  it("rejects a group without an adult", async () => {
    const result = await callTool("quote_booking", {
      eventType: "friends",
      datetime: SLOT,
      guests: 3,
      kids: 3,
      activityFormat: "splash",
      canvasType: "standard",
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/at least one adult/);
  });

  it("rejects a big canvas with Pouring", async () => {
    const result = await callTool("quote_booking", {
      ...COUPLES_QUOTE,
      activityFormat: "pouring",
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/Splash only/);
  });

  it("returns the price, the Barcelona time and a quoteId, and creates nothing", async () => {
    const result = await callTool("quote_booking", COUPLES_QUOTE);
    expect(result.isError).toBe(false);
    const quote = parseResult(result.text);
    expect(quote.amountCents).toBe(COUPLES_PRICE.one_big);
    expect(quote.when).toMatch(/10:15/);
    expect(quote.quoteId).toEqual(expect.any(String));
    expect(mocks.createHostedCheckoutSession).not.toHaveBeenCalled();
  });
});

describe("create_booking_checkout", () => {
  async function quoteId(): Promise<string> {
    const result = await callTool("quote_booking", COUPLES_QUOTE);
    return String(parseResult(result.text).quoteId);
  }

  it("creates the checkout for exactly the quoted booking", async () => {
    const result = await callTool("create_booking_checkout", {
      quoteId: await quoteId(),
    });
    expect(result.isError).toBe(false);
    expect(parseResult(result.text).checkoutUrl).toMatch(/checkout\.stripe/);
    expect(mocks.createHostedCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "couples",
        amount: COUPLES_PRICE.one_big,
        datetime: SLOT,
        lang: "en",
      }),
    );
  });

  it("creates nothing when the price changed after the quote", async () => {
    const id = await quoteId();
    mocks.getAvailability.mockResolvedValue([{ time: SLOT, discount: 20 }]);

    const result = await callTool("create_booking_checkout", { quoteId: id });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/price changed/);
    expect(mocks.createHostedCheckoutSession).not.toHaveBeenCalled();
  });

  it("creates nothing when the slot was taken after the quote", async () => {
    const id = await quoteId();
    mocks.getAvailability.mockResolvedValue([]);

    const result = await callTool("create_booking_checkout", { quoteId: id });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/no longer open/);
    expect(mocks.createHostedCheckoutSession).not.toHaveBeenCalled();
  });

  it("rejects a quoteId that quote_booking didn't make", async () => {
    const result = await callTool("create_booking_checkout", {
      quoteId: "made-up",
    });
    expect(result.isError).toBe(true);
    expect(mocks.createHostedCheckoutSession).not.toHaveBeenCalled();
  });
});
