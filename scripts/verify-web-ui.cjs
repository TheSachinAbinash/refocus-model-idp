/* Browser acceptance checks. Requires Playwright on NODE_PATH and local web/API servers.
 * Live checks are read-only; acknowledgement and multi-patient tests use intercepted fixtures.
 * No credentials or session tokens are printed. Screenshots stay in ignored .local/previews.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.REFOCUS_WEB_URL || 'http://127.0.0.1:5173';
const output = path.resolve('.local/previews/web-ui');
fs.mkdirSync(output, { recursive: true });
const errors = [];
const check = (name) => console.log(`PASS ${name}`);
async function noOverflow(page) {
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    'Page must not overflow horizontally',
  );
}
async function login(page, account) {
  await page.getByRole('textbox', { name: 'Email address', exact: true }).fill(account.username);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}
async function fixturePage(browser, role = 'clinician', failInitialActivity = false) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  let failActivity = failInitialActivity;
  let acked = false;
  let patientReads = 0;
  const today = new Date().toISOString().slice(0, 10);
  const modality = {
    capture_status: 'ok',
    observation: 'uncertain',
    score: 0.5,
    quality_flags: [],
    model_version: 'test',
    preprocessing_version: 'test',
    window_start_uptime_ms: 10,
    window_end_uptime_ms: 20,
    inference_ms: 2,
    error_code: null,
  };
  const records = (id) =>
    Array.from({ length: id === 'patient-a' ? 45 : 3 }, (_, index) => ({
      record_id: (id === 'patient-a' ? 45 : 3) - index,
      patient_id: id,
      received_at: `${today}T01:00:00Z`,
      data_source: id === 'patient-a' ? 'fixture' : 'hardware',
      check: {
        schema_version: 1,
        device_id: `test-${id}`,
        boot_id: 'test-boot',
        check_id: `test-${index}`,
        command_id: null,
        origin: 'button',
        firmware_version: 'test',
        policy_version: 'test',
        clock_status: 'unsynced',
        captured_at_utc: null,
        started_uptime_ms: 10,
        completed_uptime_ms: 20,
        total_latency_ms: 10,
        vision: modality,
        audio: {
          ...modality,
          capture_status: 'unavailable',
          observation: 'unable_to_assess',
          score: null,
          inference_ms: null,
        },
      },
    }));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.replace('/api/v1', '');
    const user = {
      id: `${role}-test`,
      username: `${role}@test.invalid`,
      name: role === 'caregiver' ? 'Test Caregiver' : 'Test Clinician',
      role,
    };
    const fulfill = (json, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) });
    if (endpoint === '/auth/login')
      return fulfill({
        user,
        access_token: 'test-only-token',
        token_type: 'bearer',
        expires_in: 3600,
      });
    if (endpoint === '/auth/logout') return route.fulfill({ status: 204 });
    if (endpoint === '/patients') {
      patientReads++;
      return fulfill({
        items:
          role === 'caregiver'
            ? [{ id: 'patient-a', name: 'Test Patient A' }]
            : [
                { id: 'patient-a', name: 'Test Patient A' },
                { id: 'patient-b', name: 'Test Patient B' },
              ],
      });
    }
    const match = /^\/patients\/([^/]+)\/(.*)$/.exec(endpoint);
    if (!match) return fulfill({}, 404);
    const [, id, resource] = match;
    if (resource === 'devices') return fulfill({ items: [] });
    if (resource === 'commands') return fulfill({ items: [] });
    if (resource === 'notes') return fulfill({ items: [], next_before_id: null });
    const support = {
      id: 1,
      patient_id: id,
      request_id: 'test-support',
      record_type: 'support_request',
      text: 'Test-only support request',
      check_record_id: null,
      created_at: `${today}T01:00:00Z`,
      status: acked ? 'acknowledged' : 'open',
      acknowledged_at: acked ? `${today}T02:00:00Z` : null,
      acknowledged_by: acked ? 'caregiver-test' : null,
    };
    if (resource === 'support') return fulfill({ items: [support], next_before_id: null });
    if (resource === 'support/1/ack') {
      acked = true;
      return fulfill({
        ...support,
        status: 'acknowledged',
        acknowledged_at: `${today}T02:00:00Z`,
        acknowledged_by: 'caregiver-test',
      });
    }
    let filtered = records(id);
    if (url.searchParams.has('source'))
      filtered = filtered.filter((record) => record.data_source === url.searchParams.get('source'));
    if (resource === 'report')
      return fulfill({
        total: filtered.length,
        vision: { uncertain: filtered.length },
        audio: { unable_to_assess: filtered.length },
        sources: {
          fixture: id === 'patient-a' ? filtered.length : 0,
          hardware: id === 'patient-b' ? filtered.length : 0,
        },
        time_basis: 'server_received',
      });
    if (resource === 'checks') {
      if (failActivity && url.searchParams.has('from_utc')) return route.abort('failed');
      const before = Number(url.searchParams.get('before_id') || Infinity);
      filtered = filtered.filter((record) => record.record_id < before);
      const items = filtered.slice(0, 20);
      return fulfill({
        items,
        next_before_id: filtered.length > 20 ? items.at(-1).record_id : null,
      });
    }
    return fulfill({}, 404);
  });
  await page.goto(base);
  await login(page, { username: 'test@test.invalid', password: 'fixture-only' });
  return {
    page,
    context,
    fail: () => {
      failActivity = true;
    },
    reads: () => patientReads,
  };
}
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const credentials = JSON.parse(fs.readFileSync('.local/demo-credentials.json', 'utf8'));
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', (error) => errors.push(error.message));
    const external = [];
    page.on('request', (request) => {
      if (!['127.0.0.1', 'localhost'].includes(new URL(request.url()).hostname))
        external.push(request.url());
    });
    await page.goto(base);
    await page.getByRole('heading', { name: 'Welcome to your workspace.' }).waitFor();
    await page.getByLabel('Password', { exact: true }).fill('visibility-test');
    await page.getByRole('button', { name: 'Show password' }).click();
    assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await page.getByLabel('Password', { exact: true }).fill('');
    await shot(page, 'login-desktop');
    await noOverflow(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await shot(page, 'login-narrow');
    await noOverflow(page);
    await page.getByRole('button', { name: 'தமிழ்', exact: true }).click();
    await shot(page, 'login-tamil');
    await noOverflow(page);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await login(
      page,
      credentials.users.find((account) => account.role === 'clinician'),
    );
    await page.getByRole('button', { name: 'Open patient workspace' }).first().waitFor();
    await shot(page, 'patients-desktop');
    await page.getByRole('button', { name: 'Open patient workspace' }).first().click();
    await page.locator('.activity-panel').waitFor();
    await page.locator('.activity-panel[aria-busy="false"]').waitFor();
    assert.equal(await page.locator('.activity-panel .notice').count(), 0);
    await shot(page, 'overview-desktop');
    await page
      .locator('.patient-tabs')
      .getByRole('button', { name: 'Check history', exact: true })
      .click();
    if (await page.getByRole('button', { name: /View details #/ }).count()) {
      await page
        .getByRole('button', { name: /View details #/ })
        .first()
        .click();
      await page.getByRole('dialog').waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    }
    await page
      .locator('.patient-tabs')
      .getByRole('button', { name: 'Reports', exact: true })
      .click();
    await page.getByRole('button', { name: 'Download CSV', exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('.report-total button')?.disabled);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
    assert.ok((await download).suggestedFilename().endsWith('.csv'));
    await page
      .locator('.patient-tabs')
      .getByRole('button', { name: 'Support & requests', exact: true })
      .click();
    await page.getByRole('heading', { name: 'Support requests', exact: true }).waitFor();
    await shot(page, 'support-desktop');
    await page.locator('.account-link').click();
    await page.getByRole('heading', { name: 'Profile & settings', exact: true }).waitFor();
    await shot(page, 'profile-desktop');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    let patientReads = 0;
    page.on('request', (request) => {
      if (/\/api\/v1\/patients(?:\?|$)/.test(request.url())) patientReads++;
    });
    await login(
      page,
      credentials.users.find((account) => account.role === 'patient'),
    );
    await page
      .getByRole('alert')
      .filter({ hasText: 'This workspace is for clinicians and caregivers.' })
      .waitFor();
    assert.equal(patientReads, 0);
    await login(
      page,
      credentials.users.find((account) => account.role === 'caregiver'),
    );
    await page.locator('.patient-context').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Open patient workspace' }).count(), 0);
    assert.equal(
      await page
        .locator('.patient-tabs')
        .getByRole('button', { name: 'Reports', exact: true })
        .count(),
      0,
    );
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    assert.equal(external.length, 0, 'Fonts and art must be served locally');
    check(
      'live backend: clinician reads, check details, report CSV, profile, caregiver landing, patient web gate',
    );
    await page.close();

    const fixture = await fixturePage(browser);
    const test = fixture.page;
    await test.getByRole('button', { name: 'Open patient workspace' }).first().click();
    await test.locator('.activity-panel[aria-busy="false"]').waitFor();
    assert.match(await test.locator('.activity-legend strong').innerText(), /45 checks/);
    assert.equal(await test.locator('.history-panel tbody tr').count(), 3);
    assert.equal(await test.locator('.heatmap button[data-level="4"]').count(), 1);
    await test.locator('.heatmap button[data-level="4"]').click();
    assert.match(await test.locator('.activity-selection').innerText(), /Fixture: 45.*Hardware: 0/);
    check('isolated fixture: complete activity pagination');
    fixture.fail();
    await test.getByRole('button', { name: 'Refresh activity' }).click();
    await test
      .getByRole('alert')
      .filter({ hasText: 'Previously loaded counts are shown' })
      .waitFor();
    assert.match(await test.locator('.activity-legend strong').innerText(), /45 checks/);
    await test
      .locator('.patient-tabs')
      .getByRole('button', { name: 'Check history', exact: true })
      .click();
    await test.getByLabel('Filter source', { exact: true }).selectOption('hardware');
    await test.getByLabel('Select patient', { exact: true }).selectOption('patient-b');
    await test.waitForURL('**/#/patients/patient-b/history');
    await test.locator('.history-panel tbody tr').first().waitFor();
    assert.equal(await test.getByLabel('Filter source', { exact: true }).inputValue(), 'hardware');
    assert.equal(await test.locator('.history-panel tbody tr').count(), 3);
    assert.doesNotMatch(await test.locator('.history-panel').innerText(), /test-patient-a/);
    check('isolated fixture: history context and filters switch together');
    await test
      .locator('.patient-tabs')
      .getByRole('button', { name: 'Reports', exact: true })
      .click();
    await test.getByLabel('Source', { exact: true }).selectOption('fixture');
    await test.getByRole('button', { name: 'Apply filters' }).click();
    await test.getByLabel('Select patient', { exact: true }).selectOption('patient-a');
    await test.waitForURL('**/#/patients/patient-a/reports');
    assert.equal(await test.getByLabel('Source', { exact: true }).inputValue(), 'fixture');
    check('isolated fixture: report context and filters switch together');
    await test.goBack();
    await test.waitForURL('**/#/patients/patient-b/reports');
    await test.evaluate(() => {
      location.hash = '/patients/unassigned/history';
    });
    await test.getByRole('alert').filter({ hasText: 'This patient is not assigned' }).waitFor();
    assert.equal(await test.locator('.patient-context').count(), 0);
    await test.evaluate(() => {
      location.hash = '/patients/patient-b/overview';
    });
    await test.locator('.activity-panel[aria-busy="false"]').waitFor();
    await test.setViewportSize({ width: 360, height: 800 });
    await noOverflow(test);
    await shot(test, 'overview-narrow');
    await test.getByRole('button', { name: 'தமிழ்', exact: true }).click();
    await noOverflow(test);
    await shot(test, 'overview-tamil');
    await test.locator('.menu-button').click();
    await test.locator('.sidebar').waitFor({ state: 'visible' });
    await test.keyboard.press('Escape');
    await test.locator('.sidebar').waitFor({ state: 'hidden' });
    await test.setViewportSize({ width: 320, height: 800 });
    await noOverflow(test);
    check(
      'isolated fixtures: 45-record aggregation, stale counts, patient/tab/filter switching, browser Back, unauthorized route, 320/360px and Tamil',
    );
    await fixture.context.close();

    const caregiver = await fixturePage(browser, 'caregiver');
    await caregiver.page.locator('.patient-context').waitFor();
    await caregiver.page
      .locator('.patient-tabs')
      .getByRole('button', { name: 'Support & requests', exact: true })
      .click();
    await caregiver.page.getByRole('button', { name: 'Acknowledge request', exact: true }).click();
    await caregiver.page.getByText('Acknowledged at:', { exact: false }).waitFor();
    assert.equal(
      await caregiver.page
        .getByRole('button', { name: 'Acknowledge request', exact: true })
        .count(),
      0,
    );
    assert.match(await caregiver.page.locator('.care-record').innerText(), /caregiver-test/);
    check('isolated fixture: explicit caregiver acknowledgement records actor and timestamp');
    await caregiver.context.close();
    const unavailable = await fixturePage(browser, 'clinician', true);
    await unavailable.page.getByRole('button', { name: 'Open patient workspace' }).first().click();
    await unavailable.page
      .getByRole('alert')
      .filter({ hasText: 'Counts are unavailable' })
      .waitFor();
    assert.match(await unavailable.page.locator('.activity-legend strong').innerText(), /—/);
    assert.equal(await unavailable.page.locator('.heatmap button:not(:disabled)').count(), 0);
    check(
      'isolated fixture: failed initial activity fetch shows unavailable counts, never false zero',
    );
    await unavailable.context.close();
    assert.deepEqual(errors, []);
    console.log('All browser checks passed. Screenshots: .local/previews/web-ui');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
