export type Daytime = "morning" | "day" | "evening" | "night";
export type Season = "spring" | "summer" | "autumn" | "winter";

/** When the film is watched, which decides the light and the weather in the glass. */
export interface Occasion {
  readonly daytime: Daytime;
  readonly season: Season;
}

const SEASONS = ["winter", "spring", "summer", "autumn"] as const;

/**
 * @param month - 0 for January, as `Date` counts.
 * @param hour - 0 to 23.
 */
export function occasionOf(month: number, hour: number): Occasion {
  let daytime: Daytime = "night";
  if (hour >= 5 && hour < 10) daytime = "morning";
  else if (hour >= 10 && hour < 16) daytime = "day";
  else if (hour >= 16 && hour < 19) daytime = "evening";
  // December belongs to the winter of January and February.
  const season = SEASONS[Math.floor(((month + 1) % 12) / 3)] ?? "winter";
  return { daytime, season };
}
