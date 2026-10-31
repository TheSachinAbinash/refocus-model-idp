import { ApiError, type ApiClient } from './api';
import type { AppointmentRecord } from './contracts';
import type { Language } from './i18n';

export type AppointmentPeriod = 'upcoming' | 'recent';
const DAY = 86400000;

export function appointmentWindow(period: AppointmentPeriod, now: number) {
  return {
    from: new Date(period === 'upcoming' ? now : now - 90 * DAY).toISOString(),
    through: new Date(period === 'upcoming' ? now + 365 * DAY : now).toISOString(),
  };
}

// Reload the whole bounded window rather than merging an old time/status after rescheduling.
export async function loadPatientAppointments(
  api: Pick<ApiClient, 'patientAppointments'>,
  patientId: string,
  period: AppointmentPeriod,
  now = Date.now(),
) {
  const window = appointmentWindow(period, now);
  const records = new Map<string, AppointmentRecord>();
  let after: number | undefined;
  do {
    const page = await api.patientAppointments(patientId, window.from, window.through, after);
    for (const item of page.items) {
      if (item.patient_id !== patientId) throw new ApiError(0, 'contract');
      const prior = records.get(item.record_id);
      if (!prior || item.version > prior.version) records.set(item.record_id, item);
    }
    if (page.next_after_id !== null && page.next_after_id <= (after ?? 0))
      throw new ApiError(0, 'contract');
    after = page.next_after_id ?? undefined;
  } while (after !== undefined);
  const items = [...records.values()]
    .filter((item) => period === 'upcoming' || Date.parse(item.data.end_at) <= now)
    .sort((a, b) => {
      const difference = Date.parse(a.data.start_at) - Date.parse(b.data.start_at);
      return (
        (period === 'upcoming' ? difference : -difference) || a.record_id.localeCompare(b.record_id)
      );
    });
  return { items, ...window, refreshedAt: new Date(now).toISOString() };
}

export function appointmentTime(start: string, end: string, language: Language, timeZone?: string) {
  const locale = language === 'ta' ? 'ta-IN' : 'en-IN';
  const format = new Intl.DateTimeFormat(locale, {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${format.format(new Date(start))} – ${format.format(new Date(end))}`;
}
