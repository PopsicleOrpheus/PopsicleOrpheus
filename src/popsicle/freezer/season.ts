/*
 * The real season and time of day, for what Popsicle says through the
 * rewards room's porthole (Freezer.tsx).
 */

export type Season = "winter" | "spring" | "summer" | "autumn";

export function seasonOf(date: Date): Season {
  const m = date.getMonth();
  if (m === 11 || m <= 1) return "winter";
  if (m <= 4) return "spring";
  if (m <= 7) return "summer";
  return "autumn";
}

export function isNight(date: Date): boolean {
  const h = date.getHours();
  return h >= 20 || h < 7;
}
