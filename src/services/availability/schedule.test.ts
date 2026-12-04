import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OPEN_SESSION_EXTRA_SLOTS,
  OPEN_WEEKLY_SLOTS,
} from "@/constants.server";
import { extraSlotsFromThemedOpenSessions } from "@/services/catalog/themedOpenSessions";
import { filterToSchedule, generateBookedSlots } from "./schedule";

const OPTIONS = {
  remapHolidays: false,
  extraSlots: {
    ...OPEN_SESSION_EXTRA_SLOTS,
    ...extraSlotsFromThemedOpenSessions(),
  },
};

describe("open session extra slots", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps 14:00 and 16:00 on 31 Oct 2026", () => {
    const at14 = "2026-10-31T13:00:00.000Z";
    const at16 = "2026-10-31T15:00:00.000Z";
    const otherSaturday = "2026-10-24T12:00:00.000Z";

    const result = filterToSchedule(
      [at14, at16, otherSaturday],
      OPEN_WEEKLY_SLOTS,
      OPTIONS,
    );

    expect(result.map((slot) => slot.time)).toEqual([at14, at16]);
  });

  it("keeps the usual 18:00 and adds 19:45 on 23 Oct 2026", () => {
    const at18 = "2026-10-23T16:00:00.000Z";
    const at1945 = "2026-10-23T17:45:00.000Z";
    const otherFriday = "2026-10-16T17:45:00.000Z";

    const result = filterToSchedule(
      [at18, at1945, otherFriday],
      OPEN_WEEKLY_SLOTS,
      OPTIONS,
    );

    expect(result.map((slot) => slot.time)).toEqual([at18, at1945]);
  });

  it("keeps the usual 18:00 and adds 12:00 on 11 Dec 2026", () => {
    const at12 = "2026-12-11T11:00:00.000Z";
    const at18 = "2026-12-11T17:00:00.000Z";
    const otherFriday = "2026-12-04T11:00:00.000Z";

    const result = filterToSchedule(
      [at12, at18, otherFriday],
      OPEN_WEEKLY_SLOTS,
      OPTIONS,
    );

    expect(result.map((slot) => slot.time)).toEqual([at12, at18]);
  });

  it("keeps the usual 18:00 and adds 12:00 on 16 Dec 2026", () => {
    const at12 = "2026-12-16T11:00:00.000Z";
    const at18 = "2026-12-16T17:00:00.000Z";
    const otherWednesday = "2026-12-09T11:00:00.000Z";

    const result = filterToSchedule(
      [at12, at18, otherWednesday],
      OPEN_WEEKLY_SLOTS,
      OPTIONS,
    );

    expect(result.map((slot) => slot.time)).toEqual([at12, at18]);
  });

  it("keeps the usual 18:00 and adds 12:00 on 23 Dec 2026", () => {
    const at12 = "2026-12-23T11:00:00.000Z";
    const at18 = "2026-12-23T17:00:00.000Z";
    const otherWednesday = "2026-12-09T11:00:00.000Z";

    const result = filterToSchedule(
      [at12, at18, otherWednesday],
      OPEN_WEEKLY_SLOTS,
      OPTIONS,
    );

    expect(result.map((slot) => slot.time)).toEqual([at12, at18]);
  });

  it("replaces Thursday 19:45 with Halloween 18:00 on 29 Oct 2026", () => {
    const at18 = "2026-10-29T17:00:00.000Z";
    const at1945 = "2026-10-29T18:45:00.000Z";

    const result = filterToSchedule(
      [at18, at1945],
      OPEN_WEEKLY_SLOTS,
      OPTIONS,
    );

    expect(result.map((slot) => slot.time)).toEqual([at18]);
  });

  it("shows the extra session as booked when Calendly has no such time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-01T10:00:00.000Z"));

    const result = generateBookedSlots([], 40, OPEN_WEEKLY_SLOTS, OPTIONS);
    const at14 = result.find((slot) =>
      slot.time.startsWith("2026-10-31T13:00:00"),
    );
    const at16 = result.find((slot) =>
      slot.time.startsWith("2026-10-31T15:00:00"),
    );

    expect(at14).toMatchObject({ booked: true });
    expect(at16).toMatchObject({ booked: true });
  });
});
