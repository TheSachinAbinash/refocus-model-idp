export const patientPages = [
  'overview',
  'history',
  'treatment',
  'observations',
  'reports',
  'support',
  'appointments',
  'details',
] as const;
export type PatientPage = (typeof patientPages)[number];
export type Route =
  | { page: 'patients' | 'calendar' | 'notifications' | 'profile' }
  | { page: 'patient'; patientId: string; tab: PatientPage }
  | { page: 'missing' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (!path || path === '/') return { page: 'patients' };
  if (['/patients', '/calendar', '/notifications', '/profile'].includes(path)) {
    return { page: path.slice(1) as 'patients' | 'calendar' | 'notifications' | 'profile' };
  }
  const match = /^\/patients\/([^/]+)\/([^/]+)$/.exec(path);
  if (match && patientPages.includes(match[2] as PatientPage)) {
    try {
      return {
        page: 'patient',
        patientId: decodeURIComponent(match[1]),
        tab: match[2] as PatientPage,
      };
    } catch {
      /* Malformed URLs must not silently select another patient. */
    }
  }
  return { page: 'missing' };
}
export function patientPath(patientId: string, tab: PatientPage = 'overview') {
  return `/patients/${encodeURIComponent(patientId)}/${tab}`;
}
