import type { PricingData } from "../types";
import type { ActivityFormat } from "./ActivityFormatSelector";
import {
  COUPLES_PRICE,
  type CouplesPicture,
} from "@/services/catalog/couplesPricing";
import {
  MAX_TOTAL,
  MIN_ADULTS,
  MIN_KIDS,
  MIN_TOTAL,
  calculateFamilyPrice,
  clampFamilyCanvases,
  type CanvasType,
} from "@/services/catalog/familyPricing";
import {
  MAX_GUESTS,
  MIN_GUESTS,
  calculateFriendsPrice,
  clampFriendsCanvases,
} from "@/services/catalog/friendsPricing";
import {
  OPEN_SESSION_TICKETS,
  clampOpenSessionCart,
  openSessionAmountCents,
  openSessionPeople,
  type OpenSessionCart,
} from "@/services/catalog/openSessionPricing";

// Pure state transitions behind the booking option widgets. The widgets'
// click handlers and the WebMCP `set_booking_options` tool both go through
// these, so an agent gets exactly the clamping a person gets.

export type OptionsPatch = {
  activityFormat?: ActivityFormat;
  picture?: CouplesPicture;
  canvasType?: CanvasType;
  canvases?: number;
  adults?: number;
  kids?: number;
  solo?: number;
  pair_shared?: number;
  pair_two?: number;
};

// A requested value the rules didn't allow, and what was set instead.
export type Adjustment = {
  field: keyof OptionsPatch;
  requested: string | number;
  actual: string | number;
};

export type OptionsApplyResult = { data: PricingData; adjusted: Adjustment[] };

export interface OptionsHandle {
  apply(patch: OptionsPatch): OptionsApplyResult;
}

function adjustments<S extends object>(
  patch: OptionsPatch,
  next: S,
  fields: (keyof OptionsPatch & keyof S)[],
): Adjustment[] {
  return fields.flatMap((field) => {
    const requested = patch[field];
    const actual = next[field] as unknown as string | number;
    return requested !== undefined && requested !== actual
      ? [{ field, requested, actual }]
      : [];
  });
}

// --- Family and friends ---------------------------------------------------

// Both are groups of adults and kids; they differ only in the minimum size
// and the price table.
export interface GroupFormData {
  adults: number;
  kids: number;
  canvases: number;
  canvasType: CanvasType;
  activityFormat: ActivityFormat;
}

type GroupRules = {
  eventType: "family" | "friends";
  minTotal: number;
  maxTotal: number;
  clampCanvases: (
    canvases: number,
    total: number,
    canvasType: CanvasType,
  ) => number;
  calculatePrice: (
    canvases: number,
    total: number,
    canvasType: CanvasType,
  ) => number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function groupTransitions(rules: GroupRules) {
  const { eventType, minTotal, maxTotal, clampCanvases } = rules;

  function setCanvasType(prev: GroupFormData, type: CanvasType): GroupFormData {
    const total = prev.adults + prev.kids;
    // Big starts from one shared canvas, standard from one per person.
    return {
      ...prev,
      canvasType: type,
      canvases: clampCanvases(type === "big" ? 1 : total, total, type),
    };
  }

  function setActivityFormat(
    prev: GroupFormData,
    format: ActivityFormat,
  ): GroupFormData {
    const next =
      format === "pouring" && prev.canvasType === "big"
        ? setCanvasType(prev, "standard")
        : prev;
    return { ...next, activityFormat: format };
  }

  function withPeople(
    prev: GroupFormData,
    adults: number,
    kids: number,
  ): GroupFormData {
    const total = adults + kids;
    const canvases = prev.canvasType === "big" ? prev.canvases : total;
    return {
      ...prev,
      adults,
      kids,
      canvases: clampCanvases(canvases, total, prev.canvasType),
    };
  }

  // Setting one count adjusts the other to keep the total within bounds.
  function setAdults(prev: GroupFormData, value: number): GroupFormData {
    const adults = clamp(value, MIN_ADULTS, maxTotal - MIN_KIDS);
    const kids = clamp(
      prev.kids,
      Math.max(MIN_KIDS, minTotal - adults),
      maxTotal - adults,
    );
    return withPeople(prev, adults, kids);
  }

  function setKids(prev: GroupFormData, value: number): GroupFormData {
    const kids = clamp(value, MIN_KIDS, maxTotal - MIN_ADULTS);
    const adults = clamp(
      prev.adults,
      Math.max(MIN_ADULTS, minTotal - kids),
      maxTotal - kids,
    );
    return withPeople(prev, adults, kids);
  }

  function setCanvases(prev: GroupFormData, value: number): GroupFormData {
    const total = prev.adults + prev.kids;
    return { ...prev, canvases: clampCanvases(value, total, prev.canvasType) };
  }

  function pricingData(formData: GroupFormData): PricingData {
    const total = formData.adults + formData.kids;
    return {
      amount: rules.calculatePrice(
        formData.canvases,
        total,
        formData.canvasType,
      ),
      guests: total,
      selection: { eventType, ...formData },
    };
  }

  function applyPatch(
    prev: GroupFormData,
    patch: OptionsPatch,
  ): { next: GroupFormData; adjusted: Adjustment[] } {
    let next = prev;
    if (patch.activityFormat) {
      next = setActivityFormat(next, patch.activityFormat);
    }
    // Big canvases only exist with Splash; the widget hides the option.
    if (
      patch.canvasType &&
      !(patch.canvasType === "big" && next.activityFormat === "pouring")
    ) {
      next = setCanvasType(next, patch.canvasType);
    }
    if (patch.adults !== undefined) next = setAdults(next, patch.adults);
    if (patch.kids !== undefined) next = setKids(next, patch.kids);
    if (patch.canvases !== undefined) next = setCanvases(next, patch.canvases);
    return {
      next,
      adjusted: adjustments(patch, next, [
        "activityFormat",
        "canvasType",
        "adults",
        "kids",
        "canvases",
      ]),
    };
  }

  return {
    setActivityFormat,
    setCanvasType,
    setAdults,
    setKids,
    setCanvases,
    pricingData,
    applyPatch,
  };
}

export const familyForm = groupTransitions({
  eventType: "family",
  minTotal: MIN_TOTAL,
  maxTotal: MAX_TOTAL,
  clampCanvases: clampFamilyCanvases,
  calculatePrice: calculateFamilyPrice,
});

export const friendsForm = groupTransitions({
  eventType: "friends",
  minTotal: MIN_GUESTS,
  maxTotal: MAX_GUESTS,
  clampCanvases: clampFriendsCanvases,
  calculatePrice: calculateFriendsPrice,
});

// --- Couples --------------------------------------------------------------

export const DEFAULT_SPLASH_PICTURE: CouplesPicture = "one_big";
export const DEFAULT_POURING_PICTURE: CouplesPicture = "individual";

export function isSplashOnlyPicture(value: CouplesPicture): boolean {
  return value === "one_big" || value === "two_big";
}

export type CouplesFormState = {
  picture: CouplesPicture;
  activityFormat: ActivityFormat;
  // Splash picture to restore when switching back from Pouring.
  savedSplashPicture: CouplesPicture;
};

export function couplesSetPicture(
  prev: CouplesFormState,
  picture: CouplesPicture,
): CouplesFormState {
  return {
    ...prev,
    picture,
    savedSplashPicture:
      prev.activityFormat === "splash" ? picture : prev.savedSplashPicture,
  };
}

export function couplesSetActivityFormat(
  prev: CouplesFormState,
  format: ActivityFormat,
): CouplesFormState {
  if (format === prev.activityFormat) return prev;
  if (format === "pouring") {
    return {
      picture: DEFAULT_POURING_PICTURE,
      activityFormat: "pouring",
      savedSplashPicture: prev.picture,
    };
  }
  return {
    ...prev,
    activityFormat: "splash",
    picture: prev.savedSplashPicture,
  };
}

export function couplesPricingData(state: CouplesFormState): PricingData {
  return {
    amount: COUPLES_PRICE[state.picture],
    guests: 2,
    selection: {
      eventType: "couples",
      picture: state.picture,
      activityFormat: state.activityFormat,
    },
  };
}

export function applyCouplesPatch(
  prev: CouplesFormState,
  patch: OptionsPatch,
): { next: CouplesFormState; adjusted: Adjustment[] } {
  let next = prev;
  if (patch.activityFormat) {
    next = couplesSetActivityFormat(next, patch.activityFormat);
  }
  if (patch.picture) {
    if (
      isSplashOnlyPicture(patch.picture) &&
      next.activityFormat === "pouring"
    ) {
      // Splash-only canvas: switch to Splash unless Pouring was asked for.
      if (!patch.activityFormat) {
        next = couplesSetPicture(
          couplesSetActivityFormat(next, "splash"),
          patch.picture,
        );
      }
    } else {
      next = couplesSetPicture(next, patch.picture);
    }
  }
  return {
    next,
    adjusted: adjustments(patch, next, ["activityFormat", "picture"]),
  };
}

// --- Open session ---------------------------------------------------------

export function openSessionPricingData(cart: OpenSessionCart): PricingData {
  return {
    amount: openSessionAmountCents(cart),
    guests: openSessionPeople(cart),
    selection: { eventType: "open_session", openCart: cart },
  };
}

export function applyOpenSessionPatch(
  prev: OpenSessionCart,
  patch: OptionsPatch,
  spotsLeft?: number | null,
): { next: OpenSessionCart; adjusted: Adjustment[] } {
  const requested = { ...prev };
  for (const ticket of OPEN_SESSION_TICKETS) {
    const quantity = patch[ticket];
    if (quantity !== undefined) requested[ticket] = quantity;
  }
  const next = clampOpenSessionCart(requested, spotsLeft);
  return {
    next,
    adjusted: adjustments(patch, next, [...OPEN_SESSION_TICKETS]),
  };
}
