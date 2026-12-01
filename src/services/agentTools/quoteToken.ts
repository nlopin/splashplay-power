import * as z from "zod";

import { BookingSelectionSchema } from "@/services/catalog/bookingSelection";
import type { BookingSelection } from "@/services/catalog/bookingSelection";
import { languages, type Language } from "@/utils/i18n";

// The MCP quote_booking tool hands this token to the agent, and
// create_booking_checkout accepts nothing else. That way the checkout is for
// exactly what the user saw and confirmed. It isn't signed: the server prices
// the selection again at checkout, so a forged token can't lower the price,
// only ask for a different booking, which quote_booking would allow anyway.

export type QuotedBooking = {
  selection: BookingSelection;
  datetime: string;
  lang: Language;
  amountCents: number;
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
    a: quote.amountCents,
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
      amountCents: parsed.data.a,
    };
  } catch {
    return null;
  }
}
