/* Real API writes go to the isolated QA API/database created by run-care-ui-qa.ps1. */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
assert.ok(
  process.env.REFOCUS_QA_API_URL && process.env.REFOCUS_QA_CREDENTIALS,
  'Use run-care-ui-qa.ps1',
);
const qa = process.env.REFOCUS_QA_API_URL;
assert.equal(new URL(qa).port, '8001', 'Never run mutation QA against the live demo API');
const credentials = JSON.parse(fs.readFileSync(process.env.REFOCUS_QA_CREDENTIALS, 'utf8'));
const output = path.resolve('.local/previews/web-ui');
fs.mkdirSync(output, { recursive: true });
const check = (name) => console.log(`PASS ${name}`);
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let failTreatment = false;
    let treatmentBodies = [];
    let conflictNext = false;
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith('/treatment') && request.method() === 'POST') {
        treatmentBodies.push(request.postDataJSON());
        if (conflictNext) {
          conflictNext = false;
          return route.fulfill({ status: 409, contentType: 'application/json', body: '{}' });
        }
        if (failTreatment) {
          failTreatment = false;
          // Commit, then lose the response. Retrying must reuse the same identity.
          await route.fetch({ url: qa + url.pathname + url.search });
          return route.abort('failed');
        }
      }
      const response = await route.fetch({ url: qa + url.pathname + url.search });
      return route.fulfill({ response });
    });
    const account = (role) => credentials.users.find((user) => user.role === role);
    async function login(role) {
      await page
        .getByRole('textbox', { name: 'Email address', exact: true })
        .fill(account(role).username);
      await page.getByLabel('Password', { exact: true }).fill(account(role).password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    }
    const tab = (name) => page.locator('.patient-tabs').getByRole('button', { name, exact: true });
    const editor = () => page.locator('.record-editor').first();
    async function reviewSave(reason, target = editor()) {
      await target.getByLabel('Reason for this change', { exact: true }).fill(reason);
      await target.getByRole('button', { name: 'Review changes', exact: true }).click();
      await target.getByRole('button', { name: 'Confirm and save', exact: true }).click();
    }
    await page.goto('http://127.0.0.1:5173/');
    await login('clinician');
    await page.getByRole('button', { name: 'Open patient workspace' }).first().click();
    await tab('Patient details').click();
    await editor().getByRole('button', { name: 'Edit record' }).click();
    await editor().getByLabel('Phone number', { exact: true }).fill('555-0100');
    await editor().getByRole('button', { name: 'Add contact' }).click();
    await editor().getByLabel('Contact name', { exact: true }).fill('QA Family');
    await editor().getByLabel('Relationship', { exact: true }).fill('Sibling');
    await editor().getByLabel('Phone number', { exact: true }).nth(1).fill('555-0101');
    await editor().getByLabel('Emergency contact', { exact: true }).check();
    await reviewSave('Contact details confirmed');
    await editor().getByText('QA Family', { exact: true }).waitFor();
    check('patient contact save and emergency detail display');
    await tab('Treatment').click();
    await editor().getByRole('button', { name: 'Edit record' }).click();
    await editor().getByLabel('Treatment plan', { exact: true }).fill('QA care plan');
    await tab('Check history').click();
    await page.waitForURL('**/patient-a/history');
    await tab('Treatment').click();
    await page.waitForURL('**/patient-a/treatment');
    assert.equal(
      await editor().getByLabel('Treatment plan', { exact: true }).inputValue(),
      'QA care plan',
    );
    await editor().getByRole('button', { name: 'Add medication' }).click();
    await editor().getByLabel('Medication name', { exact: true }).fill('QA recorded medication');
    await editor().getByLabel('Recorded dose', { exact: true }).fill('Recorded prescription');
    await editor().getByLabel('Prescription instructions', { exact: true }).fill('QA instructions');
    failTreatment = true;
    await reviewSave('Plan recorded after review');
    await editor().getByText('Delivery is unconfirmed.', { exact: false }).waitFor();
    assert.equal(await editor().getByLabel('Treatment plan', { exact: true }).isDisabled(), true);
    await editor().getByRole('button', { name: 'Retry this save', exact: true }).click();
    await editor().getByText('Changes saved.', { exact: true }).waitFor();
    assert.deepEqual(treatmentBodies[0], treatmentBodies[1]);
    await page.getByRole('button', { name: 'Version history', exact: true }).click();
    await page.locator('.version-history .care-row').first().waitFor();
    assert.equal(await page.locator('.version-history > .care-row').count(), 1);
    await page.screenshot({ path: path.join(output, 'treatment-records.png'), fullPage: true });
    check(
      'treatment drafts survive navigation; lost committed response retries without a duplicate version',
    );
    await editor().getByRole('button', { name: 'Edit record' }).click();
    await editor().getByLabel('Treatment plan', { exact: true }).fill('QA revised plan');
    conflictNext = true;
    await reviewSave('Review revised plan');
    await editor()
      .getByText('This record changed while you were editing.', { exact: false })
      .waitFor();
    await editor().getByRole('button', { name: 'Load latest record for review' }).click();
    await editor()
      .getByRole('button', { name: 'I reviewed the latest record — use my draft' })
      .click();
    await editor().getByRole('button', { name: 'Review changes', exact: true }).click();
    await editor().getByRole('button', { name: 'Confirm and save', exact: true }).click();
    await editor().getByText('Changes saved.', { exact: true }).waitFor();
    check('conflict requires explicit review before applying a retained draft');
    await tab('Observations').click();
    await page.getByRole('button', { name: 'Write observation', exact: true }).click();
    await editor().getByLabel('Observation', { exact: true }).fill('QA clinician observation');
    await tab('Treatment').click();
    await tab('Observations').click();
    assert.equal(
      await editor().getByLabel('Observation', { exact: true }).inputValue(),
      'QA clinician observation',
    );
    await reviewSave('Session observation recorded');
    await page.getByText('QA clinician observation', { exact: true }).waitFor();
    check('clinician observation creation and draft recovery');
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: 'Patients', exact: true })
      .click();
    await page
      .locator('.registration-form')
      .getByRole('button', { name: 'Add new patient', exact: true })
      .click();
    const registration = page.locator('.registration-form');
    await registration
      .getByLabel('Patient sign-in email', { exact: true })
      .fill('qa-new-patient@example.test');
    await registration
      .getByLabel('Patient password (at least 12 characters)', { exact: true })
      .fill('test-only-password');
    await registration.getByLabel('Full name', { exact: true }).fill('QA New Patient');
    await registration.getByRole('button', { name: 'Review changes', exact: true }).click();
    await registration.getByRole('button', { name: 'Confirm and save', exact: true }).click();
    await page
      .getByLabel('Select patient', { exact: true })
      .filter({ has: page.locator('option:checked', { hasText: 'QA New Patient' }) })
      .waitFor();
    check('new patient registration creates only an assignment to the authoring clinician');
    await page.locator('.account-link').click();
    await editor().getByRole('button', { name: 'Edit record' }).click();
    await editor().getByLabel('Full name', { exact: true }).fill('QA Updated Clinician');
    await editor().getByLabel('Timezone', { exact: true }).fill('Asia/Kolkata');
    await reviewSave('Profile preferences updated');
    await page
      .locator('.account-link')
      .getByText('QA Updated Clinician', { exact: false })
      .waitFor();
    check('profile persistence updates the sidebar identity');
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: 'Calendar', exact: true })
      .click();
    await page
      .getByLabel('Choose a patient for a new appointment', { exact: true })
      .selectOption('patient-a');
    await page.getByRole('button', { name: 'Create appointment', exact: true }).click();
    await editor().getByLabel('Session title', { exact: true }).fill('QA scheduled session');
    const times = await page.evaluate(() => {
      const start = new Date();
      start.setDate(start.getDate() + 1);
      start.setHours(10, 0, 0, 0);
      const local = (date) =>
        new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      return [local(start), local(new Date(start.getTime() + 3600000))];
    });
    await editor().getByLabel('Start time', { exact: true }).fill(times[0]);
    await editor().getByLabel('End time', { exact: true }).fill(times[1]);
    await reviewSave('Session scheduled');
    await page
      .locator('.calendar-event')
      .filter({ hasText: 'QA scheduled session' })
      .first()
      .waitFor();
    await page.screenshot({ path: path.join(output, 'appointments-month.png'), fullPage: true });
    await page
      .locator('.calendar-modes')
      .getByRole('button', { name: 'Week', exact: true })
      .click();
    assert.equal(await page.locator('.calendar-day').count(), 7);
    await page
      .locator('.calendar-modes')
      .getByRole('button', { name: 'Agenda', exact: true })
      .click();
    await page
      .locator('.calendar-event')
      .filter({ hasText: 'QA scheduled session' })
      .first()
      .click();
    await editor().getByRole('button', { name: 'Edit record', exact: true }).click();
    await editor().getByLabel('Session title', { exact: true }).fill('QA revised session');
    await reviewSave('Session details updated');
    await page.locator('.calendar-event').filter({ hasText: 'QA revised session' }).first().click();
    await page.getByRole('button', { name: 'Version history', exact: true }).click();
    await page.locator('.version-history > .care-row').nth(1).waitFor();
    assert.equal(await page.locator('.version-history > .care-row').count(), 2);
    check('real Month/Week/Agenda events, appointment update and retained versions');
    // Create a patient-authored urgent request only in the isolated QA service.
    const patientAccount = account('patient');
    const patientSession = await (
      await fetch(qa + '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: patientAccount.username,
          password: patientAccount.password,
        }),
      })
    ).json();
    const patientHeaders = {
      Authorization: 'Bearer ' + patientSession.access_token,
      'Content-Type': 'application/json',
    };
    assert.equal(
      (
        await fetch(qa + '/api/v1/patients/patient-a/support', {
          method: 'POST',
          headers: patientHeaders,
          body: JSON.stringify({
            request_id: 'qa-urgent',
            text: 'QA patient-marked request',
            request_type: 'special_request',
            urgent: true,
          }),
        })
      ).status,
      201,
    );
    await fetch(qa + '/api/v1/auth/logout', {
      method: 'POST',
      headers: patientHeaders,
      body: '{}',
    });
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: 'Notifications', exact: true })
      .click();
    await page.getByLabel('All sources', { exact: true }).selectOption('support');
    await page.locator('.inbox-message').first().waitFor();
    assert.equal(await page.locator('.inbox-message').count(), 1);
    await page.getByText('Urgent · marked by patient', { exact: true }).waitFor();
    await page.getByLabel('Select displayed messages', { exact: true }).check();
    await page.getByRole('button', { name: 'Mark read', exact: true }).click();
    await page.locator('.inbox-message.read').waitFor();
    await page.getByLabel('Select displayed messages', { exact: true }).check();
    await page.getByRole('button', { name: 'Mark important', exact: true }).click();
    await page.getByLabel('All messages', { exact: true }).selectOption('important');
    await page.locator('.inbox-message .importance-button[aria-pressed="true"]').waitFor();
    await page.screenshot({ path: path.join(output, 'notifications-inbox.png'), fullPage: true });
    await page.locator('.inbox-open').first().click();
    await page.waitForURL('**/patient-a/support');
    await page.getByText('QA patient-marked request', { exact: true }).waitFor();
    check(
      'inbox source filters, explicit urgency, bulk read/important, and patient-context deep link',
    );
    await tab('Patient details').click();
    const assignment = page.locator('.record-editor').nth(1);
    await assignment.getByRole('button', { name: 'Edit record', exact: true }).click();
    await assignment.getByLabel('Existing caregiver sign-in email', { exact: true }).fill('');
    await reviewSave('Caregiver access removed for QA', assignment);
    await assignment.getByText('Changes saved.', { exact: true }).waitFor();
    await assignment.getByRole('button', { name: 'Edit record', exact: true }).click();
    await assignment
      .getByLabel('Existing caregiver sign-in email', { exact: true })
      .fill(account('caregiver').username);
    await reviewSave('Caregiver access restored after review', assignment);
    await assignment.getByText('Changes saved.', { exact: true }).waitFor();
    check('caregiver assignment review, removal and restoration');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await login('caregiver');
    await tab('Treatment').click();
    await editor().getByText('QA revised plan', { exact: true }).waitFor();
    assert.equal(await editor().getByRole('button', { name: 'Edit record' }).count(), 0);
    await tab('Patient details').click();
    await editor().getByRole('button', { name: 'Edit record' }).click();
    assert.equal(
      await editor().getByLabel('Full name', { exact: true }).getAttribute('readonly'),
      '',
    );
    await editor().getByLabel('Phone number', { exact: true }).first().fill('555-0102');
    await reviewSave('Caregiver updated contact');
    await editor().getByText('555-0102', { exact: true }).waitFor();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByRole('button', { name: 'தமிழ்', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'patient-details-tamil.png'), fullPage: true });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    assert.deepEqual(errors, []);
    check(
      'caregiver read-only clinical records, permitted contacts, narrow Tamil layout, no browser exceptions',
    );
  } catch (failure) {
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        console.log('Failure URL:', page.url());
        await page
          .screenshot({ path: path.join(output, 'care-qa-failure.png'), fullPage: true })
          .catch(() => {});
      }
    throw failure;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
