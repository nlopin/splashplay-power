import type { Discount } from "@/services/availability/types";

type SlotConfig = { time: string; discount?: Discount };

// DD-MM dates always treated as non-discount (public holidays)
export const HOLIDAYS = new Set<string>([
  "25-05", // Lunes de Pentecostés
  "24-06", // Sant Joan (Cataluña)
  "11-09", // Diada de Catalunya
  "24-09", // La Mercè (Barcelona)
  "12-10", // Día de la Hispanidad
  "08-12", // Inmaculada Concepción
  "25-12", // Navidad
]);

export const OPEN_WEEKLY_SLOTS: Record<string, SlotConfig[]> = {
  Mon: [{ time: "18:00" }],
  Tue: [{ time: "19:45" }],
  Wed: [{ time: "18:00" }],
  Thu: [{ time: "19:45" }],
  Fri: [{ time: "18:00" }],
  Sat: [{ time: "16:00" }],
  Sun: [{ time: "16:00" }],
};

/** Replaces the weekly open-session times on that Madrid date. */
export const OPEN_SESSION_EXTRA_SLOTS: Record<string, SlotConfig[]> = {
  "2026-10-23": [{ time: "18:00" }, { time: "19:45" }],
  "2026-10-31": [{ time: "14:00" }, { time: "16:00" }],
  "2026-12-11": [{ time: "12:00" }, { time: "18:00" }],
  "2026-12-16": [{ time: "12:00" }, { time: "18:00" }],
  "2026-12-23": [{ time: "12:00" }, { time: "18:00" }],
};

export const WEEKLY_SLOTS: Record<string, SlotConfig[]> = {
  Mon: [
    { time: "14:00", discount: 20 },
    { time: "16:00", discount: 15 },
    { time: "18:00" },
    { time: "19:45" },
  ],
  Tue: [
    { time: "14:00", discount: 20 },
    { time: "16:00", discount: 15 },
    { time: "18:00" },
    { time: "19:45" },
  ],
  Wed: [
    { time: "10:15", discount: 15 },
    { time: "12:00", discount: 20 },
    { time: "14:00", discount: 20 },
    { time: "16:00", discount: 15 },
    { time: "18:00" },
    { time: "19:45" },
  ],
  Thu: [
    { time: "12:00", discount: 20 },
    { time: "14:00", discount: 20 },
    { time: "16:00", discount: 15 },
    { time: "18:00" },
    { time: "19:45" },
  ],
  Fri: [
    { time: "10:15", discount: 10 },
    { time: "12:00", discount: 10 },
    { time: "14:00", discount: 10 },
    { time: "16:00" },
    { time: "18:00" },
    { time: "19:45" },
  ],
  Sat: [
    { time: "10:15" },
    { time: "12:00" },
    { time: "14:00" },
    { time: "16:00" },
    { time: "18:00" },
    { time: "19:45" },
  ],
  Sun: [
    { time: "10:15" },
    { time: "12:00" },
    { time: "14:00" },
    { time: "16:00" },
    { time: "18:00" },
    { time: "19:45" },
  ],
};
