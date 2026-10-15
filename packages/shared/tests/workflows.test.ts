import { describe, expect, it, vi } from 'vitest';
import { ApiClient, commandSchema, noteSchema, reportSchema, supportSchema } from '../src';
import { loadedPages } from '../src/workflows';

const when = '2026-10-14T12:00:00Z';
const care = {
  id: 1,
  patient_id: 'patient-a',
  request_id: 'same-request',
  text: 'My experience',
  check_record_id: null,
  created_at: when,
};
const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
describe('care and report contracts', () => {
  it('keeps self reports separate from device findings', () => {
    expect(noteSchema.parse({ ...care, record_type: 'self_report' }).record_type).toBe(
      'self_report',
    );
    expect(noteSchema.safeParse({ ...care, record_type: 'hardware' }).success).toBe(false);
  });
  it('reads caregiver acknowledgement and retains null linkage', () => {
    const request = supportSchema.parse({
      ...care,
      record_type: 'support_request',
      status: 'acknowledged',
      acknowledged_by: 'caregiver-a',
      acknowledged_at: when,
    });
    expect(request.check_record_id).toBeNull();
    expect(request.acknowledged_by).toBe('caregiver-a');
  });
  it('reads sparse observation counts without inventing clinical metrics', () => {
    expect(
      reportSchema.parse({
        total: 1,
        vision: { detected: 1 },
        audio: { unable_to_assess: 1 },
        sources: { fixture: 1 },
        time_basis: 'server_received',
      }).audio.unable_to_assess,
    ).toBe(1);
    expect(
      reportSchema.safeParse({
        total: 1,
        vision: { hallucination: 1 },
        audio: {},
        sources: {},
        time_basis: 'server_received',
      }).success,
    ).toBe(false);
  });
  it('preserves completed command correlation and late delivery', () => {
    const command = commandSchema.parse({
      command_id: 'cmd-1',
      request_id: 'same-request',
      device_id: 'fixture-001',
      status: 'completed',
      created_at: when,
      expires_at: when,
      accepted_at: when,
      finished_at: when,
      reason_code: null,
      record_id: 3,
      late_completion: true,
      data_source: 'fixture',
    });
    expect(command.record_id).toBe(3);
    expect(command.late_completion).toBe(true);
  });
});
describe('workflow API requests', () => {
  it('uses the same idempotency identity and text for a repeated note submission', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => json({ ...care, record_type: 'self_report' }));
    const api = new ApiClient('http://localhost:8000', fetcher);
    const body = { request_id: 'same-request', text: 'My experience', check_record_id: null };
    await api.createNote('patient-a', body);
    await api.createNote('patient-a', body);
    expect(fetcher.mock.calls[0][1]?.body).toBe(fetcher.mock.calls[1][1]?.body);
  });
  it('exports text and sends the same filters as the summary', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('record_id,data_source\n1,fixture\n'));
    const csv = await new ApiClient('http://localhost:8000', fetcher).exportCsv('patient-a', {
      source: 'fixture',
      vision: 'uncertain',
    });
    expect(csv).toContain('1,fixture');
    expect(String(fetcher.mock.calls[0][0])).toContain('source=fixture&vision=uncertain');
  });
  it('refreshes older loaded requests so acknowledgements beyond page one appear', async () => {
    const loader = vi
      .fn()
      .mockResolvedValueOnce({
        items: [
          { id: 30, status: 'open' },
          { id: 29, status: 'open' },
        ],
        next_before_id: 29,
      })
      .mockResolvedValueOnce({
        items: [
          { id: 28, status: 'acknowledged' },
          { id: 27, status: 'open' },
        ],
        next_before_id: 27,
      });
    const result = await loadedPages<{ id: number; status: string }>(loader, 28);
    expect(loader.mock.calls).toEqual([[], [29]]);
    expect(result.items.find((item) => item.id === 28)?.status).toBe('acknowledged');
    expect(result.next_before_id).toBe(27);
  });
});
