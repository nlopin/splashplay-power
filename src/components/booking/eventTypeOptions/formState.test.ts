import { describe, expect, it } from "vitest";

import {
  applyCouplesPatch,
  applyOpenSessionPatch,
  couplesSetActivityFormat,
  couplesSetPicture,
  type CouplesFormState,
  type GroupFormData,
  familyForm,
  friendsForm,
} from "./formState";

const family: GroupFormData = {
  adults: 2,
  kids: 1,
  canvases: 3,
  canvasType: "standard",
  activityFormat: "splash",
};

const friends: GroupFormData = {
  adults: 2,
  kids: 0,
  canvases: 2,
  canvasType: "standard",
  activityFormat: "splash",
};

const couples: CouplesFormState = {
  picture: "one_big",
  activityFormat: "splash",
  savedSplashPicture: "one_big",
};

describe("family transitions (same rules as the widget)", () => {
  it("defaults standard canvases to one per person", () => {
    expect(familyForm.setKids(family, 3)).toMatchObject({
      adults: 2,
      kids: 3,
      canvases: 5,
    });
  });

  it("keeps the total at 6 by trimming the other count", () => {
    expect(familyForm.setAdults({ ...family, kids: 4 }, 5)).toMatchObject({
      adults: 5,
      kids: 1,
    });
    expect(familyForm.setKids({ ...family, adults: 4 }, 5)).toMatchObject({
      adults: 1,
      kids: 5,
    });
  });

  it("keeps the total at 3 by raising the other count", () => {
    expect(familyForm.setAdults(family, 1)).toMatchObject({
      adults: 1,
      kids: 2,
    });
    expect(familyForm.setKids(family, 0)).toMatchObject({ adults: 3, kids: 0 });
  });

  it("pouring switches a big canvas back to standard", () => {
    const big = familyForm.setCanvasType(family, "big");
    expect(big).toMatchObject({ canvasType: "big", canvases: 1 });
    expect(familyForm.setActivityFormat(big, "pouring")).toMatchObject({
      activityFormat: "pouring",
      canvasType: "standard",
      canvases: 3,
    });
  });
});

describe("applyFamilyPatch", () => {
  it("applies a full selection in one call", () => {
    const { next, adjusted } = familyForm.applyPatch(family, {
      adults: 2,
      kids: 2,
      activityFormat: "pouring",
    });
    expect(next).toEqual({
      adults: 2,
      kids: 2,
      canvases: 4,
      canvasType: "standard",
      activityFormat: "pouring",
    });
    expect(adjusted).toEqual([]);
  });

  it("reports values it couldn't set", () => {
    const { next, adjusted } = familyForm.applyPatch(family, {
      activityFormat: "pouring",
      canvasType: "big",
    });
    expect(next.canvasType).toBe("standard");
    expect(adjusted).toEqual([
      { field: "canvasType", requested: "big", actual: "standard" },
    ]);
  });

  it("caps the group at 6", () => {
    const { next, adjusted } = familyForm.applyPatch(family, {
      adults: 4,
      kids: 4,
    });
    expect(next.adults + next.kids).toBe(6);
    expect(adjusted.map((a) => a.field)).toContain("adults");
  });

  it("gives 3 people at least two standard canvases, or one big", () => {
    const standard = familyForm.applyPatch(family, { canvases: 1 });
    expect(standard.next.canvases).toBe(2);
    expect(standard.adjusted).toEqual([
      { field: "canvases", requested: 1, actual: 2 },
    ]);
    const big = familyForm.applyPatch(family, {
      canvasType: "big",
      canvases: 1,
    });
    expect(big.next.canvases).toBe(1);
  });

  it("raises a group of 2 to 3 and reports it", () => {
    const { next, adjusted } = familyForm.applyPatch(family, {
      adults: 1,
      kids: 1,
    });
    expect(next).toMatchObject({ adults: 2, kids: 1 });
    expect(adjusted).toEqual([{ field: "adults", requested: 1, actual: 2 }]);
  });
});

describe("applyFriendsPatch", () => {
  it("keeps the group at 2–6 people with at least one adult", () => {
    expect(friendsForm.setAdults(friends, 1)).toMatchObject({
      adults: 1,
      kids: 1,
      canvases: 2,
    });
    expect(friendsForm.setAdults(friends, 9)).toMatchObject({
      adults: 6,
      kids: 0,
    });
    expect(friendsForm.setKids(friends, 9)).toMatchObject({
      adults: 1,
      kids: 5,
    });
    const { adjusted } = friendsForm.applyPatch(friends, { adults: 9 });
    expect(adjusted).toEqual([{ field: "adults", requested: 9, actual: 6 }]);
  });

  it("books one adult with one kid", () => {
    const { next, adjusted } = friendsForm.applyPatch(friends, {
      adults: 1,
      kids: 1,
    });
    expect(adjusted).toEqual([]);
    expect(friendsForm.pricingData(next)).toMatchObject({
      amount: 9000,
      guests: 2,
      selection: { eventType: "friends", adults: 1, kids: 1 },
    });
  });

  it("gives 3 friends at least two standard canvases, 2 friends one", () => {
    const three = friendsForm.applyPatch(friends, { adults: 3, canvases: 1 });
    expect(three.next.canvases).toBe(2);
    const two = friendsForm.applyPatch(friends, { adults: 2, canvases: 1 });
    expect(two.next.canvases).toBe(1);
  });

  it("sets a big canvas for a Splash group", () => {
    const { next, adjusted } = friendsForm.applyPatch(friends, {
      adults: 4,
      canvasType: "big",
    });
    expect(next).toMatchObject({ adults: 4, canvasType: "big", canvases: 1 });
    expect(adjusted).toEqual([]);
  });
});

describe("couples transitions", () => {
  it("pouring uses individual canvases and restores the Splash choice after", () => {
    const pouring = couplesSetActivityFormat(
      couplesSetPicture(couples, "two_big"),
      "pouring",
    );
    expect(pouring).toMatchObject({
      picture: "individual",
      activityFormat: "pouring",
    });
    expect(couplesSetActivityFormat(pouring, "splash").picture).toBe("two_big");
  });

  it("a Splash-only canvas switches to Splash when no format was asked for", () => {
    const pouring = couplesSetActivityFormat(couples, "pouring");
    const { next, adjusted } = applyCouplesPatch(pouring, {
      picture: "two_big",
    });
    expect(next).toMatchObject({
      picture: "two_big",
      activityFormat: "splash",
    });
    expect(adjusted).toEqual([]);
  });

  it("refuses a Splash-only canvas with Pouring", () => {
    const { next, adjusted } = applyCouplesPatch(couples, {
      activityFormat: "pouring",
      picture: "one_big",
    });
    expect(next.picture).toBe("individual");
    expect(adjusted).toEqual([
      { field: "picture", requested: "one_big", actual: "individual" },
    ]);
  });
});

describe("applyOpenSessionPatch", () => {
  const empty = { solo: 0, pair_shared: 0, pair_two: 0 };

  it("sets ticket counts", () => {
    const { next, adjusted } = applyOpenSessionPatch(empty, {
      solo: 1,
      pair_two: 1,
    });
    expect(next).toEqual({ solo: 1, pair_shared: 0, pair_two: 1 });
    expect(adjusted).toEqual([]);
  });

  it("caps at the spots left in the slot", () => {
    const { next, adjusted } = applyOpenSessionPatch(empty, { pair_two: 2 }, 3);
    expect(next.pair_two).toBe(1);
    expect(adjusted).toEqual([{ field: "pair_two", requested: 2, actual: 1 }]);
  });
});
