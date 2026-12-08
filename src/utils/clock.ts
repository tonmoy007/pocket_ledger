export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/** UTC ISO-8601 timestamp used for all `*_at` audit columns. */
export function toUtcTimestamp(date: Date): string {
  return date.toISOString();
}
