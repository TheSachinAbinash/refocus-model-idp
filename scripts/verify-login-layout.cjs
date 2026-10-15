/* Focused layout regression: no live credentials or patient data. Requires Playwright on NODE_PATH. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve('.local/previews/web-ui');
fs.mkdirSync(output, { recursive: true });
const viewports = [
  [1920, 1080],
  [1536, 864],
  [1440, 900],
  [1280, 720],
  [1024, 768],
  [768, 1024],
  [500, 850],
  [390, 844],
  [360, 800],
  [320, 640],
  [667, 375],
];
async function geometry(page) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    return {
      panel: box('.pastel-panel'),
      email: box('[name=email]'),
      password: box('[name=password]'),
      submit: box('.pastel-submit'),
      footer: box('.pastel-footer'),
      overflow: document.documentElement.scrollWidth > innerWidth,
      clippedText: [...document.querySelectorAll('.login-copy > span')].some(
        (node) => node.scrollHeight > node.getBoundingClientRect().height + 1,
      ),
    };
  });
}
function stable(before, after, size) {
  for (const selector of ['panel', 'email', 'password', 'submit', 'footer']) {
    for (const axis of ['x', 'y', 'width', 'height']) {
      assert.ok(
        Math.abs(before[selector][axis] - after[selector][axis]) < 1,
        `${size}: ${selector} ${axis} moved after switching language`,
      );
    }
  }
  assert.equal(before.overflow || after.overflow, false, `${size}: horizontal overflow`);
  assert.equal(before.clippedText || after.clippedText, false, `${size}: translated text clipped`);
}
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/auth/login', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    await page.goto(process.env.REFOCUS_WEB_URL || 'http://127.0.0.1:5173/');
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await page.getByRole('button', { name: 'EN', exact: true }).click();
      await page.evaluate(() => scrollTo(0, 0));
      const english = await geometry(page);
      await page.getByRole('button', { name: 'தமிழ்', exact: true }).click();
      await page.evaluate(() => scrollTo(0, 0));
      const tamil = await geometry(page);
      stable(english, tamil, `${width}×${height}`);
      assert.ok(
        english.email.height >= 52 && english.submit.height >= 52,
        'Controls should be comfortably sized',
      );
      if (width >= 1280)
        assert.ok(
          english.panel.width >= 560,
          'Desktop card must be at least twice the previous 280px width',
        );
      assert.ok(english.panel.width <= width - 32, 'Card must fit viewport gutters');
      if ([1920, 1536, 360].includes(width)) {
        await page.screenshot({ path: path.join(output, `login-${width}-ta.png`), fullPage: true });
        await page.getByRole('button', { name: 'EN', exact: true }).click();
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: path.join(output, `login-${width}-en.png`), fullPage: true });
      }
      console.log(
        `PASS ${width}×${height}: ${Math.round(english.panel.width)}×${Math.round(english.panel.height)} card; language switch keeps card and controls still`,
      );
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Email address', exact: true })
      .fill('layout-test@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill('test-only');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('alert').waitFor();
    await page.evaluate(() => scrollTo(0, 0));
    const errorEnglish = await geometry(page);
    await page.getByRole('button', { name: 'தமிழ்', exact: true }).click();
    await page.evaluate(() => scrollTo(0, 0));
    stable(errorEnglish, await geometry(page), 'Sign-in error');
    assert.deepEqual(errors, []);
    console.log('PASS translated sign-in error also keeps layout stable; no browser exceptions');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
