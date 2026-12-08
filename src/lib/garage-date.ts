/** The garage's calendar date, independent of the browser/server timezone. */
export function todayInGarageTimezone(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
