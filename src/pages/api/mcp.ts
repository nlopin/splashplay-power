import type { APIContext, APIRoute } from "astro";
import * as z from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { EVENT_TYPE } from "@/components/booking/types";
import { isSplashOnlyPicture } from "@/components/booking/eventTypeOptions/formState";
import { getAvailability } from "@/services/availability";
import { getExperiences, getGuestBounds } from "@/services/catalog/experiences";
import { getFaq, getLocationInfo } from "@/services/catalog/faq";
import type { BookingSelection } from "@/services/catalog/bookingSelection";
import type { CouplesPicture } from "@/services/catalog/couplesPricing";
import { createHostedCheckoutSession } from "@/services/checkout/createCheckoutSession";
import { quoteBooking } from "@/services/checkout/quote";
import { getCheckoutSessionStatus } from "@/services/checkout/status";
import { checkRateLimit } from "@/services/mcp/rateLimit";
import {
  ActivityFormatSchema,
  AdultsSchema,
  CanvasesSchema,
  CanvasTypeSchema,
  CouplesPictureSchema,
  KidsSchema,
} from "@/services/agentTools/schemas";
import {
  MCP_EVENT_TYPES,
  getActivityDetails,
  getAgentFaq,
  getExperienceDetails,
  type McpEventType,
} from "@/services/agentTools/mcpContent";
import {
  decodeQuoteToken,
  encodeQuoteToken,
} from "@/services/agentTools/quoteToken";
import { languages, type Language } from "@/utils/i18n";
import { formatPrice } from "@/utils/price";
import { DEFAULT_LOCALE } from "@/constants";

export const prerender = false;

const LANG_VALUES = ["es", "en", "ca"] satisfies Language[];
const STUDIO_TIME_ZONE = "Europe/Madrid";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, mcp-session-id, mcp-protocol-version, Last-Event-ID",
  "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
};

const SERVER_NAME = "splashplay-booking";
const SERVER_VERSION = "0.2.0";
// Mirrors the registerTool() calls below — no programmatic way to list them
// off the McpServer instance, so kept in sync by hand.
const TOOL_NAMES = [
  "list_experiences",
  "get_experience_details",
  "get_activity_details",
  "get_faq",
  "check_availability",
  "quote_booking",
  "create_booking_checkout",
  "get_booking_status",
] as const;

const SERVER_INSTRUCTIONS = `SplashPlay is a painting studio in Barcelona (El Clot) that runs private, playful abstract-painting sessions: couples, families, and groups of friends.

Answer questions from the tools, not from memory or web searches: get_experience_details (what's included, options, sizes, prices), get_activity_details (what happens in a Splash or Pouring session), get_faq (clothes and protective gear, taking the painting home, cancellation, kids' ages, languages, location, gift cards). If the tools don't answer something, give the studio's WhatsApp or email from get_faq.

Booking flow — follow it in order:
1. Find out which experience fits (list_experiences) and how many people.
2. check_availability, and offer the user times in Barcelona time (the "local" field).
3. Ask the user to choose the options: Splash or Pouring, and the canvas option. Explain them with get_experience_details and get_activity_details. Don't pick options for the user.
4. Call quote_booking. Show the user the summary and the total price, and ask them to confirm.
5. Only after the user confirms in a new message, call create_booking_checkout with the quoteId, and give them the checkout link. A booking is confirmed only when they pay.
6. After they say they paid, call get_booking_status.`;

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const LangSchema = z
  .enum(LANG_VALUES)
  .describe(
    "Language for names/descriptions and the Stripe checkout page: es, en, or ca. Match the user's conversation language.",
  );
const EventTypeSchema = z.enum(MCP_EVENT_TYPES);
// individual and open sessions stay bookable on-site but aren't offered through the agent.
const MCP_HIDDEN_EXPERIENCES = new Set<string>([
  EVENT_TYPE.INDIVIDUAL,
  EVENT_TYPE.OPEN_SESSION,
]);
const DISCOUNTED_FROM_PRICE_NOTE =
  "A 'from' price inside a description already includes the largest weekday discount (up to 20%). fromPriceCents is the price without a discount.";

// Shared field schemas are written for one experience at a time; this tool
// takes every experience's fields, so say which experience each is for.
function scoped(scope: string, schema: z.ZodType, extra?: string): string {
  return [`${scope}: ${schema.description ?? ""}`, extra]
    .filter(Boolean)
    .join(" ");
}

function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

function getClientIp(ctx: APIContext): string {
  try {
    return ctx.clientAddress;
  } catch {
    return (
      ctx.request.headers.get("x-nf-client-connection-ip") ??
      ctx.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown"
    );
  }
}

// "2026-12-05 10:15" in the studio's time zone. sv-SE formats as ISO-like.
function studioLocalTime(iso: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: STUDIO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function studioLongTime(iso: string, lang: Language): string {
  return new Intl.DateTimeFormat(lang, {
    timeZone: STUDIO_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

// Derives whichever of adults/kids is missing and validates the sum in every
// case — not just when both are given (guests=3, kids=1 must resolve to 2
// adults, not "3 adults" via a naive `?? guests` default).
function resolveFamilySplit(
  guests: number,
  adults: number | undefined,
  kids: number | undefined,
): { adults: number; kids: number } | null {
  const resolvedAdults =
    adults ?? (kids !== undefined ? guests - kids : guests);
  const resolvedKids = kids ?? (adults !== undefined ? guests - adults : 0);
  if (
    resolvedAdults < 0 ||
    resolvedKids < 0 ||
    resolvedAdults + resolvedKids !== guests
  ) {
    return null;
  }
  return { adults: resolvedAdults, kids: resolvedKids };
}

const QuoteInputSchema = {
  eventType: EventTypeSchema,
  datetime: z.iso
    .datetime({ offset: true })
    .describe(
      "ISO 8601 datetime with offset: a `time` from check_availability.",
    ),
  guests: z
    .number()
    .int()
    .positive()
    .describe(
      "Number of participants. couples: 2. For other experiences, ask the user.",
    ),
  activityFormat: ActivityFormatSchema.describe(
    `${ActivityFormatSchema.description ?? ""} Ask the user; don't choose for them.`,
  ),
  lang: LangSchema.optional(),
  canvasType: CanvasTypeSchema.optional().describe(
    scoped(
      "family/friends only, required there",
      CanvasTypeSchema,
      "Ask the user.",
    ),
  ),
  canvases: CanvasesSchema.optional().describe(
    scoped(
      "family/friends only",
      CanvasesSchema,
      "Defaults to one per guest (standard) or 1 (big).",
    ),
  ),
  picture: CouplesPictureSchema.optional().describe(
    scoped(
      "couples only, required there",
      CouplesPictureSchema,
      "Ask the user.",
    ),
  ),
  adults: AdultsSchema.optional().describe(
    scoped(
      "family only",
      AdultsSchema,
      "If given with `kids`, must add up to `guests`.",
    ),
  ),
  kids: KidsSchema.optional().describe(
    scoped(
      "family only",
      KidsSchema,
      "If given with `adults`, must add up to `guests`.",
    ),
  ),
};

type QuoteInput = {
  eventType: McpEventType;
  guests: number;
  activityFormat: "splash" | "pouring";
  canvasType?: "standard" | "big";
  canvases?: number;
  picture?: CouplesPicture;
  adults?: number;
  kids?: number;
};

type SelectionResult =
  { ok: true; selection: BookingSelection } | { ok: false; error: string };

// Turns the agent's flat tool input into a booking selection. Options the
// user has to choose are required here rather than defaulted, so the agent
// asks instead of picking for them.
function buildSelection(input: QuoteInput): SelectionResult {
  const { eventType, guests, activityFormat } = input;
  const bounds = getGuestBounds(eventType);
  if (guests < bounds.min || guests > bounds.max) {
    return {
      ok: false,
      error: `${eventType} bookings take ${bounds.min}–${bounds.max} guests, got ${guests}.`,
    };
  }

  if (eventType === EVENT_TYPE.COUPLES) {
    if (!input.picture) {
      return {
        ok: false,
        error:
          "Ask the user which canvas option they want (`picture`). get_experience_details lists the options with sizes and prices.",
      };
    }
    if (activityFormat === "pouring" && isSplashOnlyPicture(input.picture)) {
      return {
        ok: false,
        error: `The ${input.picture} canvas option is Splash only. Ask the user to choose Splash or another canvas option.`,
      };
    }
    return {
      ok: true,
      selection: { eventType, picture: input.picture, activityFormat },
    };
  }

  if (!input.canvasType) {
    return {
      ok: false,
      error:
        "Ask the user which canvas type they want (`canvasType`: standard or big). get_experience_details lists the options with sizes and prices.",
    };
  }
  if (activityFormat === "pouring" && input.canvasType === "big") {
    return {
      ok: false,
      error:
        "Big canvases are Splash only. Ask the user to choose Splash or standard canvases.",
    };
  }
  // Big canvas defaults to one shared canvas; standard to one per guest.
  const canvases = input.canvases ?? (input.canvasType === "big" ? 1 : guests);

  if (eventType === EVENT_TYPE.FAMILY) {
    const split = resolveFamilySplit(guests, input.adults, input.kids);
    if (!split) {
      return {
        ok: false,
        error: `adults (${input.adults ?? "?"}) and kids (${input.kids ?? "?"}) must add up to guests (${guests}), with neither negative.`,
      };
    }
    return {
      ok: true,
      selection: {
        eventType,
        adults: split.adults,
        kids: split.kids,
        canvases,
        canvasType: input.canvasType,
        activityFormat,
      },
    };
  }

  return {
    ok: true,
    selection: {
      eventType,
      guests,
      canvases,
      canvasType: input.canvasType,
      activityFormat,
    },
  };
}

function slotUnavailable(eventType: string, datetime: string) {
  return errorResult(
    `${datetime} is not an open ${eventType} slot. Call check_availability and pick one of the returned times.`,
  );
}

/** Fresh server per request — this endpoint runs stateless (see WebStandardStreamableHTTPServerTransport docs). */
function createMcpServer(origin: string): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  server.registerTool(
    "list_experiences",
    {
      title: "List experiences",
      description:
        'List SplashPlay\'s painting experiences with name, short description, starting price (EUR cents), duration, and guest count range. Call this first. Check each entry\'s `booking.method`: "checkout" means it can be booked here; "contact" (e.g. team building) has no online booking — give the user the WhatsApp/email instead. For what\'s included, options and prices, call get_experience_details.',
      inputSchema: { lang: LangSchema.optional() },
      annotations: READ_ONLY,
    },
    async ({ lang }) =>
      jsonResult({
        experiences: getExperiences(lang ?? DEFAULT_LOCALE).filter(
          (experience) => !MCP_HIDDEN_EXPERIENCES.has(experience.eventType),
        ),
        priceNote: DISCOUNTED_FROM_PRICE_NOTE,
      }),
  );

  server.registerTool(
    "get_experience_details",
    {
      title: "Get experience details",
      description:
        "Full details of one bookable experience: who it's for, what's included, the Splash/Pouring choice, every canvas option with its size and list price, and the guest limits. Use it to answer questions and to explain the options before quote_booking.",
      inputSchema: { eventType: EventTypeSchema, lang: LangSchema.optional() },
      annotations: READ_ONLY,
    },
    async ({ eventType, lang }) =>
      jsonResult(
        getExperienceDetails(eventType, lang ?? DEFAULT_LOCALE, origin),
      ),
  );

  server.registerTool(
    "get_activity_details",
    {
      title: "Get activity details",
      description:
        "What a Splash or a Pouring session consists of: the techniques and how each works, what's included, how the session goes, and when the painting is ready. Splash is the energetic one, Pouring the calm one. Every private experience (couples, family, friends) offers both.",
      inputSchema: {
        activity: z.enum(["splash", "pouring"]),
        lang: LangSchema.optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ activity, lang }) => {
      const details = getActivityDetails(activity, lang ?? DEFAULT_LOCALE);
      return details
        ? jsonResult(details)
        : errorResult(`No details for ${activity}.`);
    },
  );

  server.registerTool(
    "get_faq",
    {
      title: "Get FAQ",
      description:
        "All of the studio's frequently asked questions with answers: what to wear and the protective gear provided, when you can take the painting home, changes and cancellations, kids' ages, languages, weekday discounts, location and how to get there, groups over 6, gift cards. Also the address and the WhatsApp/email contact. Call it before you say something isn't known.",
      inputSchema: { lang: LangSchema.optional() },
      annotations: READ_ONLY,
    },
    async ({ lang }) => jsonResult(getAgentFaq(lang ?? DEFAULT_LOCALE, origin)),
  );

  server.registerTool(
    "check_availability",
    {
      title: "Check availability",
      description:
        "List open time slots for one experience over the next N days (default 45, max 45). Only unbooked slots are returned. `time` is UTC; `local` is the same time in Barcelona — show the user `local`.",
      inputSchema: {
        eventType: EventTypeSchema,
        days: z.number().int().positive().max(45).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ eventType, days = 45 }) => {
      // getAvailability's own `days` doesn't actually bound a warm cache's
      // results, so the window is re-applied here to match what we advertise.
      const cutoff = Date.now() + days * 24 * 60 * 60 * 1000;
      const slots = await getAvailability(eventType, days);
      return jsonResult(
        slots
          .filter(
            (slot) => !slot.booked && new Date(slot.time).getTime() <= cutoff,
          )
          .map((slot) => ({
            time: slot.time,
            local: studioLocalTime(slot.time),
            discountPercent: slot.discount,
          })),
      );
    },
  );

  server.registerTool(
    "quote_booking",
    {
      title: "Quote a booking",
      description:
        "Price a booking without creating anything: checks that the slot is still open and returns a summary, the total price (with the slot's discount), and a quoteId. Ask the user for every option first — don't choose for them. Show the user the summary and the price, and ask them to confirm before you call create_booking_checkout.",
      inputSchema: QuoteInputSchema,
      annotations: READ_ONLY,
    },
    async (input) => {
      const lang = input.lang ?? DEFAULT_LOCALE;
      const built = buildSelection(input);
      if (!built.ok) return errorResult(built.error);

      const quoted = await quoteBooking({
        selection: built.selection,
        datetime: input.datetime,
        lang,
      });
      if (!quoted.ok) {
        return quoted.reason === "slot_unavailable"
          ? slotUnavailable(input.eventType, input.datetime)
          : errorResult(quoted.error);
      }
      const { quote } = quoted;

      return jsonResult({
        quoteId: encodeQuoteToken({
          selection: built.selection,
          datetime: quote.datetime,
          lang,
          amountCents: quote.amountCents,
        }),
        summary: quote.productName,
        when: studioLongTime(quote.datetime, lang),
        guests: quote.guests,
        activityFormat: input.activityFormat,
        total: formatPrice(quote.amountCents),
        amountCents: quote.amountCents,
        listAmountCents: quote.listAmountCents,
        discountPercent: quote.discountPercent,
        currency: "EUR",
        nextStep:
          "Show this summary and the total to the user and ask them to confirm. Call create_booking_checkout with this quoteId only after they say yes.",
      });
    },
  );

  server.registerTool(
    "create_booking_checkout",
    {
      title: "Create booking checkout",
      description:
        "Create a Stripe-hosted checkout for a quote and return its payment URL. Call it ONLY after you showed the user the quote_booking summary and price and the user confirmed in a new message. Takes only the quoteId from quote_booking. If the price changed since the quote, it creates nothing and returns an error — quote again and ask the user again. Call get_booking_status after the user pays.",
      inputSchema: {
        quoteId: z
          .string()
          .min(1)
          .describe("The quoteId from quote_booking that the user confirmed."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ quoteId }) => {
      const confirmed = decodeQuoteToken(quoteId);
      if (
        !confirmed ||
        !(MCP_EVENT_TYPES as readonly string[]).includes(
          confirmed.selection.eventType,
        )
      ) {
        return errorResult(
          "Invalid quoteId. Call quote_booking, confirm with the user, and use its quoteId.",
        );
      }
      const eventType = confirmed.selection.eventType as McpEventType;

      const quoted = await quoteBooking({
        selection: confirmed.selection,
        datetime: confirmed.datetime,
        lang: confirmed.lang,
      });
      if (!quoted.ok) {
        return quoted.reason === "slot_unavailable"
          ? errorResult(
              `The ${eventType} slot at ${confirmed.datetime} is no longer open. Call check_availability, then quote_booking again and confirm the new time with the user.`,
            )
          : errorResult(quoted.error);
      }
      const { quote } = quoted;
      if (quote.amountCents !== confirmed.amountCents) {
        return errorResult(
          `The price changed from ${formatPrice(confirmed.amountCents)} to ${formatPrice(quote.amountCents)} since the quote. Nothing was created. Call quote_booking again and confirm the new price with the user.`,
        );
      }

      const session = await createHostedCheckoutSession({
        amount: quote.amountCents,
        productName: quote.productName,
        guests: quote.guests,
        datetime: quote.datetime,
        lang: confirmed.lang,
        eventType,
        origin,
      });

      return jsonResult({
        checkoutUrl: session.url,
        sessionId: session.id,
        amountCents: quote.amountCents,
        discountPercent: quote.discountPercent,
        currency: "EUR",
      });
    },
  );

  server.registerTool(
    "get_booking_status",
    {
      title: "Get booking status",
      description:
        "Check whether a checkout session (from create_booking_checkout) has been paid, to confirm the booking to the user.",
      inputSchema: { sessionId: z.string().min(1) },
      annotations: READ_ONLY,
    },
    async ({ sessionId }) => {
      try {
        return jsonResult(await getCheckoutSessionStatus(sessionId));
      } catch (error) {
        // Stripe's actual "no such session" signal — anything else (network
        // blip, outage) is a lookup failure, not proof the booking doesn't exist.
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "resource_missing"
        ) {
          return errorResult(
            `No checkout session found for id "${sessionId}".`,
          );
        }
        console.error("get_booking_status: lookup failed", error);
        return errorResult(
          "Couldn't check the booking status right now — this looks like a temporary issue, not a missing booking. Please try again in a moment.",
        );
      }
    },
  );

  for (const lang of languages) {
    server.registerResource(
      `faq-${lang}`,
      `splashplay://faq/${lang}`,
      {
        title: "FAQ & policies",
        description:
          "Frequently asked questions, studio location, and cancellation policy, in " +
          lang,
        mimeType: "application/json",
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              { faq: getFaq(lang), location: getLocationInfo(lang) },
              null,
              2,
            ),
          },
        ],
      }),
    );
  }

  return server;
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, { status: response.status, headers });
}

const methodNotAllowed = () =>
  withCors(
    new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      }),
      { status: 405, headers: { "Content-Type": "application/json" } },
    ),
  );

export const OPTIONS: APIRoute = async () =>
  withCors(new Response(null, { status: 204 }));

// Bare GET isn't part of the MCP protocol (the transport is POST-only JSON-RPC),
// but a browser, crawler, or an agent that just followed a link lands here with
// one — answer with plain info instead of a bare 405, so "booking MCP for
// agents" is discoverable by just opening the URL.
export const GET: APIRoute = async () =>
  withCors(
    new Response(
      JSON.stringify(
        {
          name: SERVER_NAME,
          version: SERVER_VERSION,
          description:
            "Booking MCP for agents — browse Splashplay's painting experiences, check availability, and create a Stripe checkout on the user's behalf.",
          protocol: "mcp",
          transport: "streamable-http",
          endpoint: {
            url: "/api/mcp",
            method: "POST",
            contentType: "application/json",
            note: "JSON-RPC 2.0 per the MCP spec — this GET response is informational only.",
          },
          tools: TOOL_NAMES,
          resources: ["faq"],
          documentation: "https://splashplay.es/llms.txt",
        },
        null,
        2,
      ),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
export const DELETE: APIRoute = async () => methodNotAllowed();

export const POST: APIRoute = async (ctx) => {
  const clientIp = getClientIp(ctx);
  const rateLimit = await checkRateLimit(clientIp);
  if (!rateLimit.allowed) {
    return withCors(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Rate limit exceeded, try again shortly." },
          id: null,
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / 1000)),
          },
        },
      ),
    );
  }

  const origin = new URL(ctx.request.url).origin;

  try {
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless — no session to resume, so no SSE stream needed either
      enableJsonResponse: true,
    });
    const server = createMcpServer(origin);
    await server.connect(transport);
    return withCors(await transport.handleRequest(ctx.request));
  } catch (error) {
    console.error("Error handling MCP request:", error);
    return withCors(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      ),
    );
  }
};
