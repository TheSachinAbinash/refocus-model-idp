import { describe, expect, it, vi } from 'vitest';
import fixture from '../../contracts/fixtures/check.v1.json';
import heartbeat from '../../contracts/fixtures/heartbeat.v1.json';
import {
  ApiClient,
  checkRecordSchema,
  deviceCheckSchema,
  effectiveConnection,
  heartbeatSchema,
  mergeRecords,
  reconcileHistory,
  translate,
  english,
  type CheckRecord,
  type DeviceStatus,
} from '../src';

const user = {
  id: 'clinician-a',
  username: 'clinician@refocus.test',
  name: 'Demo Clinician',
  role: 'clinician',
};
const login = { access_token: 'test-session', token_type: 'bearer', expires_in: 28800, user };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const record = (id = 1): CheckRecord =>
  checkRecordSchema.parse({
    record_id: id,
    patient_id: 'patient-a',
    received_at: '2026-10-14T10:00:00+00:00',
    data_source: 'fixture',
    check: fixture,
  });

describe('shared device contracts and presentation', () => {
  it('reads the fixtures exported for the firmware/backend contract', () => {
    expect(deviceCheckSchema.parse(fixture).vision.observation).toBe('detected');
    expect(heartbeatSchema.parse(heartbeat).sensors.audio).toBe('available');
  });
  it('keeps off-camera speech independent from the visual result', () => {
    const sample = structuredClone(fixture);
    sample.vision.observation = 'not_detected';
    sample.vision.score = 0.1;
    sample.audio.observation = 'detected';
    sample.audio.score = 0.9;
    const result = deviceCheckSchema.parse(sample);
    expect(result.vision.observation).toBe('not_detected');
    expect(result.audio.observation).toBe('detected');
  });
  it('preserves unavailable input and null scores rather than displaying a negative', () => {
    const sample = {
      ...fixture,
      audio: {
        ...fixture.audio,
        capture_status: 'unavailable',
        observation: 'unable_to_assess',
        score: null,
        inference_ms: null,
        error_code: 'microphone_missing',
      },
    };
    expect(deviceCheckSchema.parse(sample).audio.score).toBeNull();
    expect(
      deviceCheckSchema.safeParse({ ...sample, audio: { ...sample.audio, score: 0 } }).success,
    ).toBe(false);
  });
  it('rejects invented observation states and wrong server provenance', () => {
    expect(checkRecordSchema.safeParse({ ...record(), data_source: 'simulation' }).success).toBe(
      false,
    );
    expect(
      deviceCheckSchema.safeParse({
        ...fixture,
        audio: { ...fixture.audio, observation: 'hallucination' },
      }).success,
    ).toBe(false);
  });
  it('rejects a failed capture masquerading as no detection', () => {
    expect(
      deviceCheckSchema.safeParse({
        ...fixture,
        audio: {
          ...fixture.audio,
          capture_status: 'failed',
          observation: 'not_detected',
          score: null,
          inference_ms: null,
        },
      }).success,
    ).toBe(false);
  });
  it('rejects usable input with a missing model score', () => {
    expect(
      deviceCheckSchema.safeParse({ ...fixture, audio: { ...fixture.audio, score: null } }).success,
    ).toBe(false);
  });
  it('deduplicates refreshed checks while retaining loaded older history', () => {
    const updated = { ...record(2), received_at: '2026-10-14T11:00:00Z' };
    expect(
      mergeRecords([record(3), updated], [record(2), record(1)]).map((item) => item.record_id),
    ).toEqual([3, 2, 1]);
    expect(mergeRecords([updated], [record(2)])[0].received_at).toBe(updated.received_at);
  });
  it('restarts the cursor when more than a page arrives between refreshes', () => {
    const result = reconcileHistory(
      { items: [record(50), record(49)], next_before_id: 49 },
      { items: [record(20), record(19)], next_before_id: 19 },
    );
    expect(result.items.map((item) => item.record_id)).toEqual([50, 49]);
    expect(result.next_before_id).toBe(49);
  });
  it('retains the oldest pagination cursor when refresh overlaps loaded records', () => {
    const result = reconcileHistory(
      { items: [record(3), record(2)], next_before_id: 2 },
      { items: [record(2), record(1)], next_before_id: null },
    );
    expect(result.items.map((item) => item.record_id)).toEqual([3, 2, 1]);
    expect(result.next_before_id).toBeNull();
  });
  it('ages cached online heartbeats to stale between server polls', () => {
    const device: DeviceStatus = {
      device_id: 'fixture-001',
      data_source: 'fixture',
      connection_status: 'online',
      last_seen_at: '2026-10-14T10:00:00Z',
      heartbeat: heartbeatSchema.parse(heartbeat),
    };
    expect(effectiveConnection(device, Date.parse(device.last_seen_at!) + 30000)).toBe('online');
    expect(effectiveConnection(device, Date.parse(device.last_seen_at!) + 30001)).toBe('stale');
    expect(effectiveConnection({ ...device, last_seen_at: null })).toBe('never_seen');
    expect(effectiveConnection(device, Date.parse(device.last_seen_at!) - 1)).toBe('stale');
  });
  it('provides Tamil text for every shared English interface key', () => {
    for (const key of Object.keys(english) as (keyof typeof english)[])
      expect(translate('ta', key)).toMatch(/[\u0B80-\u0BFF]/);
  });
});
describe('API boundary', () => {
  it('authenticates using server roles and attaches only the issued bearer token', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(login))
      .mockResolvedValueOnce(json({ items: [{ id: 'patient-a', name: 'Demo Patient A' }] }));
    const api = new ApiClient('http://localhost:8000/', fetcher);
    expect((await api.login(user.username, 'test-password')).role).toBe('clinician');
    await api.patients();
    expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({
      username: user.username,
      password: 'test-password',
    });
    expect(fetcher.mock.calls[1][1]!.headers).toMatchObject({
      Authorization: 'Bearer test-session',
    });
  });
  it('sends opaque patient identifiers and the older-page cursor safely', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json({ items: [], next_before_id: null }));
    await new ApiClient('http://localhost:8000', fetcher).history('patient/a', 41);
    expect(fetcher.mock.calls[0][0]).toBe(
      'http://localhost:8000/api/v1/patients/patient%2Fa/checks?limit=20&before_id=41',
    );
  });
  it('surfaces unauthorized responses for session expiry handling', async () => {
    const api = new ApiClient(
      'http://localhost:8000',
      vi.fn<typeof fetch>().mockResolvedValue(json({ detail: 'expired' }, 401)),
    );
    await expect(api.patients()).rejects.toMatchObject({ status: 401, kind: 'http' });
  });
  it('reports an outage without fabricating records', async () => {
    const api = new ApiClient(
      'http://localhost:8000',
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')),
    );
    await expect(api.history('patient-a')).rejects.toMatchObject({ kind: 'network' });
  });
  it('rejects an unsupported authenticated role before storing its token', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ ...login, user: { ...user, role: 'admin' } }))
      .mockResolvedValueOnce(json({ items: [] }));
    const api = new ApiClient('http://localhost:8000', fetcher);
    await expect(api.login('x', 'y')).rejects.toMatchObject({ kind: 'contract' });
    await api.patients();
    expect(fetcher.mock.calls[1][1]!.headers).not.toHaveProperty('Authorization');
  });
  it('rejects malformed JSON as a contract failure', async () => {
    const api = new ApiClient(
      'http://localhost:8000',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('not json')),
    );
    await expect(api.patients()).rejects.toMatchObject({ kind: 'contract' });
  });
  it('clears the local token immediately even when server logout fails', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(login))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(json({ items: [] }));
    const api = new ApiClient('http://localhost:8000', fetcher);
    await api.login('x', 'y');
    await expect(api.logout()).rejects.toMatchObject({ kind: 'network' });
    await api.patients();
    expect(fetcher.mock.calls[2][1]!.headers).not.toHaveProperty('Authorization');
  });
  it('rejects addresses that embed credentials or use non-HTTP protocols', () => {
    expect(() => new ApiClient('file:///private')).toThrow();
    expect(() => new ApiClient('https://user:password@example.com')).toThrow();
  });
});
