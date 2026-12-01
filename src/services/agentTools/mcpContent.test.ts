import { describe, expect, it } from "vitest";

import { COUPLES_PRICE } from "@/services/catalog/couplesPricing";
import { STANDARD_PRICES } from "@/services/catalog/friendsPricing";

import {
  MCP_EVENT_TYPES,
  getActivityDetails,
  getAgentFaq,
  getExperienceDetails,
} from "./mcpContent";

const ORIGIN = "https://splashplay.es";
const HTML_TAG = /<\/?[a-z][^>]*>/i;

describe("getExperienceDetails", () => {
  it("lists every couples canvas option with its size, price and Splash-only flag", () => {
    const details = getExperienceDetails("couples", "en", ORIGIN);
    const options =
      "pictures" in details.options ? details.options.pictures : [];

    expect(options.map((o) => o.picture)).toEqual([
      "one_small",
      "one_big",
      "two_big",
      "individual",
    ]);
    const oneBig = options.find((o) => o.picture === "one_big");
    expect(oneBig?.label).toMatch(/60\s*x\s*90/i);
    expect(oneBig?.priceCents).toBe(COUPLES_PRICE.one_big);
    expect(oneBig?.splashOnly).toBe(true);
    expect(
      "defaultPicture" in details.options && details.options.defaultPicture,
    ).toBe("individual");
    expect(options.find((o) => o.picture === "one_small")?.splashOnly).toBe(
      false,
    );
  });

  it("gives friends the price table for standard and big canvases", () => {
    const details = getExperienceDetails("friends", "en", ORIGIN);
    if (!("priceCentsByGuestsAndCanvases" in details.options)) {
      throw new Error("expected group options");
    }
    const forThree = details.options.priceCentsByGuestsAndCanvases.find(
      (row) => row.guests === 3,
    );
    expect(forThree?.standardCanvases).toEqual(STANDARD_PRICES[3]);
    expect(details.options.bigCanvasSplashOnly).toBe(true);
  });

  it.each(MCP_EVENT_TYPES)(
    "%s: has plain-text copy and what's included",
    (eventType) => {
      const details = getExperienceDetails(eventType, "en", ORIGIN);
      expect(details.about.length).toBeGreaterThan(50);
      expect(details.included.length).toBe(5);
      expect(JSON.stringify(details)).not.toMatch(HTML_TAG);
      expect(details.bookingPage).toMatch(new RegExp(`^${ORIGIN}/en/book/`));
    },
  );
});

describe("getActivityDetails", () => {
  it("explains Splash with its techniques", () => {
    const splash = getActivityDetails("splash", "en");
    expect(splash?.techniques.length).toBeGreaterThan(0);
    expect(splash?.session.length).toBeGreaterThan(0);
  });

  it("returns undefined for an unknown activity", () => {
    expect(getActivityDetails("karaoke", "en")).toBeUndefined();
  });
});

describe("getAgentFaq", () => {
  const { faq, location, contact } = getAgentFaq("en", ORIGIN);
  const answer = (pattern: RegExp) =>
    faq.find((entry) => pattern.test(entry.question))?.answer ?? "";

  it("answers what to wear, when to take the painting home, and cancellations", () => {
    expect(answer(/wear/i)).toMatch(/protective suit/i);
    expect(answer(/collected|home/i)).toMatch(/24.48 hours/);
    expect(answer(/cancel/i)).toMatch(/24 hours/);
  });

  it("keeps link targets as absolute URLs and drops the HTML", () => {
    expect(JSON.stringify(faq)).not.toMatch(HTML_TAG);
    expect(answer(/cancel/i)).toContain("(https://wa.me/");
    expect(answer(/more than 6/i)).toContain(`(${ORIGIN}/en/corporate)`);
  });

  it("includes the address and contact", () => {
    expect(location.address).toMatch(/Concili de Trento/);
    expect(contact.email).toMatch(/@splashplay\.es$/);
  });
});
