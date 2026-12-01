import { describe, expect, it, vi } from "vitest";
import type { APIContext } from "astro";

vi.mock("@/services/mcp/rateLimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
}));
vi.mock("@/services/availability", () => ({ getAvailability: vi.fn() }));
vi.mock("@/services/checkout/createCheckoutSession", () => ({
  createHostedCheckoutSession: vi.fn(),
}));
vi.mock("@/services/checkout/status", () => ({
  getCheckoutSessionStatus: vi.fn(),
}));

const { POST } = await import("./mcp");

async function listTools() {
  const request = new Request("https://splashplay.es/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const res = await POST({
    request,
    clientAddress: "203.0.113.1",
  } as APIContext);
  const body = (await res.json()) as {
    result: {
      tools: {
        name: string;
        title?: string;
        annotations?: Record<string, unknown>;
      }[];
    };
  };
  return body.result.tools;
}

describe("POST /api/mcp tools/list", () => {
  // ChatGPT's app review rejects tools without all three hints set explicitly;
  // Claude's directory needs a title plus readOnlyHint/destructiveHint.
  it("gives every tool a title and explicit readOnly, destructive and openWorld hints", async () => {
    const tools = await listTools();
    expect(tools).toHaveLength(4);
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
