import * as z from "zod";

import { BookingSelectionSchema } from "@/services/catalog/bookingSelection";
import type { BookingSelection } from "@/services/catalog/bookingSelection";
import { languages, type Language } from "@/utils/i18n";

export type QuotedBooking = {
  selection: BookingSelection;
  datetime: string;
  lang: Language;
  quotedAmountCents: number;
};

const QuoteTokenSchema = z.object({
  v: z.literal(1),
  s: BookingSelectionSchema,
  d: z.iso.datetime({ offset: true }),
  l: z.enum(languages as [Language, ...Language[]]),
  a: z.number().int().nonnegative(),
});

export function encodeQuoteToken(quote: QuotedBooking): string {
  const payload: z.infer<typeof QuoteTokenSchema> = {
    v: 1,
    s: quote.selection,
    d: quote.datetime,
    l: quote.lang,
    a: quote.quotedAmountCents,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeQuoteToken(token: string): QuotedBooking | null {
  try {
    const json: unknown = JSON.parse(
      Buffer.from(token, "base64url").toString("utf8"),
    );
    const parsed = QuoteTokenSchema.safeParse(json);
    if (!parsed.success) return null;
    return {
      selection: parsed.data.s,
      datetime: parsed.data.d,
      lang: parsed.data.l,
      quotedAmountCents: parsed.data.a,
    };
  } catch {
    return null;
  }
}
