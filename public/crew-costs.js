// Hours throughout the app are TOTAL worker-hours, not elapsed two-person crew-hours.
export const standardCrew = { lead: 75, helper: 31 };
// Monthly overhead is spread over the crew's working hours in a month (40 h x 52 weeks / 12), shared by both workers.
export const CREW_MONTH_HOURS = (40 * 52) / 12;
export const standardMonthlyOverhead = 8000;
const workerHourOverhead = (monthly) => Math.round((monthly / CREW_MONTH_HOURS / 2) * 100) / 100;
export function crewSettings(settings) {
  if (!settings.crewRates) return settings;
  const hourlyRate = (settings.crewRates.lead + settings.crewRates.helper) / 2;
  // An explicitly chosen job percentage still works; otherwise overhead is monthly overhead per worker-hour.
  if (Object.hasOwn(settings, 'overheadPercent')) return { ...settings, hourlyRate, overheadPerHour: 0 };
  return { ...settings, hourlyRate, overheadPerHour: workerHourOverhead(settings.monthlyOverhead ?? standardMonthlyOverhead) };
}
export function overheadCost(settings, hours, labor, materials, waste = 0) {
  if (Object.hasOwn(settings, 'overheadPercent')) {
    return settings.overheadPercent == null ? null : (labor + materials + waste) * settings.overheadPercent / 100;
  }
  return settings.overheadPerHour == null ? null : hours * settings.overheadPerHour;
}
