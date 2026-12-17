import { describe, expect, it } from "vitest";

import {
  decodeQuoteToken,
  encodeQuoteToken,
  type QuotedBooking,
} from "./quoteToken";

const QUOTE: QuotedBooking = {
  selection: {
    eventType: "friends",
    adults: 3,
    kids: 0,
    canvases: 3,
    canvasType: "standard",
    activityFormat: "pouring",
  },
  datetime: "2026-12-06T11:00:00Z",
  lang: "en",
  quotedAmountCents: 12600,
};

describe("quote token", () => {
  it("round-trips a quoted booking", () => {
    expect(decodeQuoteToken(encodeQuoteToken(QUOTE))).toEqual(QUOTE);
  });

  it("is URL-safe", () => {
    expect(encodeQuoteToken(QUOTE)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("rejects text that isn't a token", () => {
    expect(decodeQuoteToken("not a token")).toBeNull();
    expect(decodeQuoteToken("")).toBeNull();
  });

  it("rejects a token whose selection is invalid", () => {
    const bad = Buffer.from(
      JSON.stringify({
        v: 1,
        s: { eventType: "friends" },
        d: QUOTE.datetime,
        l: "en",
        a: 1,
      }),
    ).toString("base64url");
    expect(decodeQuoteToken(bad)).toBeNull();
  });
});
