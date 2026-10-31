import { describe, expect, it, vi } from 'vitest';
import {
  ApiClient,
  ApiError,
  appointmentTime,
  appointmentWindow,
  loadPatientAppointments,
  type AppointmentRecord,
} from '../src';

const now = Date.parse('2026-10-15T12:00:00Z');
function record(id: string, start = '2026-10-16T04:30:00Z', version = 1): AppointmentRecord {
  return {
    record_id: id,
    version,
    created_at: '2026-10-15T12:00:00Z',
    author_id: 'clinician-a',
    author_name: 'QA Clinician',
    change_reason: 'Synthetic QA appointment',
    patient_id: 'patient/a',
    patient_name: 'QA Patient',
    clinician_name: 'QA Clinician',
    data: {
      title: 'QA appointment',
      start_at: start,
      end_at: new Date(Date.parse(start) + 1800000).toISOString(),
      timezone: 'Asia/Kolkata',
      clinician_id: 'clinician-a',
      status: 'scheduled',
      notes: 'QA session details',
    },
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('patient appointment discovery', () => {
  it('uses the patient-scoped path, encoded identifiers, bounds and bearer session', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        json({
          access_token: 'qa-session',
          token_type: 'bearer',
          expires_in: 28800,
          user: {
            id: 'patient/a',
            name: 'QA Patient',
            username: 'qa@example.test',
            role: 'patient',
          },
        }),
      )
      .mockResolvedValueOnce(json({ items: [record('one')], next_after_id: null }));
    const api = new ApiClient('http://localhost:8001', fetcher);
    await api.login('qa@example.test', 'synthetic-test-password');
    const page = await api.patientAppointments(
      'patient/a',
      '2026-10-15T12:00:00Z',
      '2027-10-15T12:00:00Z',
      12,
    );
    const url = new URL(String(fetcher.mock.calls[1][0]));
    expect(url.pathname).toBe('/api/v1/patients/patient%2Fa/appointments');
    expect(url.searchParams.get('after_id')).toBe('12');
    expect(url.searchParams.get('from_utc')).toBe('2026-10-15T12:00:00Z');
    expect(fetcher.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer qa-session' });
    expect(page.items[0].clinician_name).toBe('QA Clinician');
  });

  it('loads every page, keeps the latest version and orders by appointment time', async () => {
    const revised = {
      ...record('one', '2026-10-18T04:30:00Z', 2),
      data: { ...record('one', '2026-10-18T04:30:00Z').data, status: 'cancelled' as const },
    };
    const api = {
      patientAppointments: vi
        .fn<ApiClient['patientAppointments']>()
        .mockResolvedValueOnce({ items: [record('one')], next_after_id: 5 })
        .mockResolvedValueOnce({
          items: [revised, record('two', '2026-10-17T04:30:00Z')],
          next_after_id: null,
        }),
    };
    const result = await loadPatientAppointments(api, 'patient/a', 'upcoming', now);
    expect(result.items.map((item) => [item.record_id, item.version, item.data.status])).toEqual([
      ['two', 1, 'scheduled'],
      ['one', 2, 'cancelled'],
    ]);
    expect(api.patientAppointments.mock.calls[1][3]).toBe(5);
    // A refresh starts a new list; a moved-out appointment cannot linger from an older load.
    api.patientAppointments.mockResolvedValueOnce({ items: [], next_after_id: null });
    expect((await loadPatientAppointments(api, 'patient/a', 'upcoming', now)).items).toEqual([]);
  });

  it('rejects partial downloads, nonadvancing cursors and another patient’s records', async () => {
    const api = { patientAppointments: vi.fn<ApiClient['patientAppointments']>() };
    api.patientAppointments
      .mockResolvedValueOnce({ items: [record('one')], next_after_id: 5 })
      .mockRejectedValueOnce(new ApiError(0, 'network'));
    await expect(loadPatientAppointments(api, 'patient/a', 'upcoming', now)).rejects.toMatchObject({
      kind: 'network',
    });
    api.patientAppointments.mockResolvedValue({ items: [], next_after_id: 5 });
    await expect(loadPatientAppointments(api, 'patient/a', 'upcoming', now)).rejects.toMatchObject({
      kind: 'contract',
    });
    api.patientAppointments.mockResolvedValue({
      items: [{ ...record('private'), patient_id: 'patient-b' }],
      next_after_id: null,
    });
    await expect(loadPatientAppointments(api, 'patient/a', 'upcoming', now)).rejects.toMatchObject({
      kind: 'contract',
    });
  });

  it('bounds each period and shows recent sessions newest first without duplicating ongoing ones', async () => {
    const recent = appointmentWindow('recent', now);
    expect(Date.parse(recent.through) - Date.parse(recent.from)).toBe(90 * 86400000);
    const upcoming = appointmentWindow('upcoming', now);
    expect(Date.parse(upcoming.through) - Date.parse(upcoming.from)).toBe(365 * 86400000);
    const api = {
      patientAppointments: vi.fn<ApiClient['patientAppointments']>().mockResolvedValue({
        items: [
          record('old', '2026-10-13T12:00:00Z'),
          record('new', '2026-10-14T12:00:00Z'),
          record('ongoing', '2026-10-15T11:45:00Z'),
        ],
        next_after_id: null,
      }),
    };
    expect(
      (await loadPatientAppointments(api, 'patient/a', 'recent', now)).items.map(
        (item) => item.record_id,
      ),
    ).toEqual(['new', 'old']);
  });

  it('formats both dates across local midnight, with English and Tamil text', () => {
    const start = '2026-10-15T18:15:00Z',
      end = '2026-10-15T19:15:00Z';
    const english = appointmentTime(start, end, 'en', 'Asia/Kolkata');
    expect(english).toMatch(/15 Oct 2026/);
    expect(english).toMatch(/16 Oct 2026/);
    expect(english).toMatch(/11:45/);
    expect(english).toMatch(/12:45/);
    expect(appointmentTime(start, end, 'ta', 'Asia/Kolkata')).toMatch(/[\u0B80-\u0BFF]/);
  });
});
