import type { CheckRecord, DeviceStatus, HistoryPage } from './contracts';
import type { Language } from './i18n';

export function formatTime(value: string | null, language: Language): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
export function mergeRecords(newer: CheckRecord[], older: CheckRecord[]): CheckRecord[] {
  return [
    ...new Map([...older, ...newer].map((record) => [record.record_id, record])).values(),
  ].sort((a, b) => b.record_id - a.record_id);
}
export function reconcileHistory(page: HistoryPage, previous: HistoryPage): HistoryPage {
  // A burst larger than one page can leave a gap. Restart pagination rather than skip those checks.
  const hasGap =
    page.next_before_id !== null &&
    previous.items.length > 0 &&
    !page.items.some((record) => previous.items.some((old) => old.record_id === record.record_id));
  if (hasGap || previous.items.length === 0) return page;
  return {
    items: mergeRecords(page.items, previous.items),
    next_before_id: previous.next_before_id,
  };
}
// Recalculate freshness between polls; an old successful response cannot stay "online".
export function effectiveConnection(
  device: DeviceStatus,
  now = Date.now(),
): DeviceStatus['connection_status'] {
  if (device.connection_status !== 'online') return device.connection_status;
  if (!device.last_seen_at) return 'never_seen';
  const age = now - Date.parse(device.last_seen_at);
  return age >= 0 && age <= 30_000 ? 'online' : 'stale';
}
export const designTokens = {
  background: '#f5f6f2',
  surface: '#ffffff',
  ink: '#20372e',
  muted: '#64776d',
  accent: '#245c46',
  border: '#e0e6de',
  fixture: '#875d23',
} as const;
