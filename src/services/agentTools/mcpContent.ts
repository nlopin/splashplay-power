import { EVENT_TYPE } from "@/components/booking/types";
import { isSplashOnlyPicture } from "@/components/booking/eventTypeOptions/formState";
import { CONTACT_EMAIL, WHATSAPP_PHONE } from "@/constants";
import {
  COUPLES_PICTURES,
  COUPLES_PRICE,
  type CouplesPicture,
} from "@/services/catalog/couplesPricing";
import { getBookingPath, getExperience } from "@/services/catalog/experiences";
import * as familyPricing from "@/services/catalog/familyPricing";
import { getFaq, getLocationInfo } from "@/services/catalog/faq";
import * as friendsPricing from "@/services/catalog/friendsPricing";
import { getPageTranslations, type Language } from "@/utils/i18n";

import { buildActivities, type WebMcpActivity } from "./webmcpData";
import { htmlToText } from "./text";

// Long-form content for the server MCP (src/pages/api/mcp.ts): the same copy
// as the marketing pages, as plain text, so the agent answers from it
// instead of guessing.

export const MCP_EVENT_TYPES = [
  EVENT_TYPE.COUPLES,
  EVENT_TYPE.FAMILY,
  EVENT_TYPE.FRIENDS,
] as const;

export type McpEventType = (typeof MCP_EVENT_TYPES)[number];

type PriceTable = Record<number, Record<number, number>>;

type GroupPrices = {
  guests: number;
  standardCanvases: Record<number, number>;
  bigCanvases: Record<number, number>;
}[];

export type ExperienceDetails = {
  eventType: McpEventType;
  name: string;
  about: string;
  durationMinutes: number;
  guestMin: number;
  guestMax: number;
  activityFormats: ["splash", "pouring"];
  included: string[];
  options: CouplesOptions | GroupOptions;
  pricing: string;
  bookingPage: string;
};

type CouplesOptions = {
  pictures: {
    picture: CouplesPicture;
    label: string;
    priceCents: number;
    splashOnly: boolean;
  }[];
};

type GroupOptions = {
  canvasTypes: {
    standard: string;
    big: string;
  };
  bigCanvasSplashOnly: true;
  priceCentsByGuestsAndCanvases: GroupPrices;
};

const INCLUDED_KEYS = [
  "included_1",
  "included_2",
  "included_3",
  "included_4",
  "included_5",
] as const;

const PRICING_NOTE =
  "Prices are list prices in EUR cents for the whole booking. Many weekday slots have a discount: check_availability shows it, and quote_booking gives the final price.";

function groupPrices(standard: PriceTable, big: PriceTable): GroupPrices {
  return Object.keys(standard)
    .map(Number)
    .map((guests) => ({
      guests,
      standardCanvases: standard[guests],
      bigCanvases: big[guests],
    }));
}

function couplesOptions(lang: Language): CouplesOptions {
  const book = getPageTranslations(lang, "book");
  const labels: Record<CouplesPicture, string> = {
    one_small: book.couples_one_small,
    one_big: book.couples_one_big,
    two_big: book.couples_two_big,
    individual: book.couples_individual,
  };
  return {
    pictures: COUPLES_PICTURES.map((picture) => ({
      picture,
      label: labels[picture],
      priceCents: COUPLES_PRICE[picture],
      splashOnly: isSplashOnlyPicture(picture),
    })),
  };
}

function groupOptions(
  eventType: typeof EVENT_TYPE.FAMILY | typeof EVENT_TYPE.FRIENDS,
  lang: Language,
  origin: string,
): GroupOptions {
  const page = getPageTranslations(lang, eventType);
  const prices =
    eventType === EVENT_TYPE.FAMILY ? familyPricing : friendsPricing;
  return {
    canvasTypes: {
      standard: htmlToText(
        page.activity_splash_format_standard_description,
        origin,
      ),
      big: htmlToText(page.activity_splash_format_big_description, origin),
    },
    bigCanvasSplashOnly: true,
    priceCentsByGuestsAndCanvases: groupPrices(
      prices.STANDARD_PRICES,
      prices.BIG_CANVAS_PRICES,
    ),
  };
}

export function getExperienceDetails(
  eventType: McpEventType,
  lang: Language,
  origin: string,
): ExperienceDetails {
  const experience = getExperience(eventType, lang);
  const page = getPageTranslations(lang, eventType) as Record<string, unknown>;
  const text = (key: string) => htmlToText(String(page[key] ?? ""), origin);

  const options =
    eventType === EVENT_TYPE.COUPLES
      ? couplesOptions(lang)
      : groupOptions(eventType, lang, origin);

  return {
    eventType,
    name: experience.name,
    about: text("hero_subtitle"),
    durationMinutes: experience.durationMinutes,
    guestMin: experience.guestMin,
    guestMax: experience.guestMax,
    activityFormats: ["splash", "pouring"],
    included: INCLUDED_KEYS.map(text).filter(Boolean),
    options,
    pricing: PRICING_NOTE,
    bookingPage: `${origin}/${lang}/${getBookingPath(eventType)}`,
  };
}

export function getActivityDetails(
  activity: string,
  lang: Language,
): WebMcpActivity | undefined {
  return buildActivities(lang).find((entry) => entry.activity === activity);
}

export type AgentFaq = {
  faq: { question: string; answer: string }[];
  location: { address?: string; metro?: string };
  contact: { whatsapp: string; email: string };
};

export function getAgentFaq(lang: Language, origin: string): AgentFaq {
  const location = getLocationInfo(lang);
  return {
    faq: getFaq(lang).map(({ question, answer }) => ({
      question: htmlToText(question, origin),
      answer: htmlToText(answer, origin),
    })),
    location: { address: location.address, metro: location.metro },
    contact: {
      whatsapp: location.whatsapp ?? WHATSAPP_PHONE,
      email: CONTACT_EMAIL,
    },
  };
}
