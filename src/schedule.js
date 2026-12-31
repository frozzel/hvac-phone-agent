import { DateTime } from 'luxon';

// Builds appointment slots for the next `days` days, starting tomorrow.
export function buildSlots({ company, technicians, now = new Date(), days = 14 }) {
  const today = DateTime.fromJSDate(now, { zone: company.timeZone }).startOf('day');
  const slots = [];
  for (let i = 1; i <= days; i++) {
    const day = today.plus({ days: i });
    if (company.holidays.includes(day.toISODate())) continue;
    for (const tech of technicians) {
      for (const [from, to] of tech.windows[day.weekday] ?? []) {
        const start = at(day, from);
        slots.push({
          // The same technician and time always get the same ID, so reruns never duplicate.
          _id: `${tech.id}_${start.toFormat("yyyyMMdd'T'HHmm")}`,
          technicianId: tech.id,
          visitType: tech.visitType,
          start: start.toJSDate(),
          end: at(day, to).toJSDate(),
          status: 'open',
        });
      }
    }
  }
  return slots;
}

export function isOfficeOpen({ company, now = new Date() }) {
  const time = DateTime.fromJSDate(now, { zone: company.timeZone });
  const { days, opens, closes } = company.officeHours;
  return days.includes(time.weekday) && !company.holidays.includes(time.toISODate()) && time.hour >= opens && time.hour < closes;
}

function at(day, time) {
  const [hour, minute] = time.split(':').map(Number);
  return day.set({ hour, minute });
}
