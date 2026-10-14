import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { ApiClient } from '../src';

// Opt-in read-only checks use local seed-demo accounts. Credentials never enter test output.
describe.skipIf(!process.env.REFOCUS_LIVE_API_URL)('live FastAPI client compatibility', () => {
  it('reads assigned records for all four demo users and revokes their sessions', async () => {
    const credentials = JSON.parse(
      await readFile(new URL('../../../.local/demo-credentials.json', import.meta.url), 'utf8'),
    );
    for (const account of credentials.users) {
      const api = new ApiClient(process.env.REFOCUS_LIVE_API_URL!);
      const user = await api.login(account.username, account.password);
      try {
        expect(user.id).toBe(account.id);
        expect(user.role).toBe(account.role);
        expect((await api.me()).id).toBe(account.id);
        const patients = await api.patients();
        const expectedId = account.id === 'patient-b' ? 'patient-b' : 'patient-a';
        expect(patients.map((patient) => patient.id)).toEqual([expectedId]);
        const [history, devices] = await Promise.all([
          api.history(expectedId),
          api.devices(expectedId),
        ]);
        if (expectedId === 'patient-a') {
          expect(history.items.length).toBeGreaterThan(0);
          expect(devices[0].data_source).toBe('fixture');
        } else {
          expect(history.items).toEqual([]);
          expect(devices).toEqual([]);
        }
        const otherId = expectedId === 'patient-a' ? 'patient-b' : 'patient-a';
        await expect(api.history(otherId)).rejects.toMatchObject({ status: 404 });
      } finally {
        await api.logout();
      }
      await expect(api.me()).rejects.toMatchObject({ status: 401 });
    }
  }, 30_000);
});
