// End-to-end checks for the Bullet and Interview Builder (coach/) in Chromium.
// Run: npm run test:e2e   (needs Playwright with Chromium, and `npm install` for axe-core)
// Optional: SHOTS=dir node --test tests/e2e/coach.e2e.mjs   to save screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { start } from './serve.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require.resolve('playwright', { paths: [process.cwd(), '/usr/lib/node_modules', '/usr/local/lib/node_modules'] }))); }
let axeSource;
try { axeSource = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8'); }
catch { throw new Error('axe-core is missing. Run `npm install` before `npm run test:e2e`.'); }

const SHOTS = process.env.SHOTS;
let server, browser, origin, base;

test.before(async () => {
  server = await start(0);
  origin = `http://127.0.0.1:${server.address().port}`;
  base = `${origin}/coach/`;
  browser = await chromium.launch();
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
});
test.after(async () => { await browser.close(); server.close(); });

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => requests.push(r.url()));
  return { ctx, page, errors, requests };
}

const offOrigin = (urls) => urls.filter(u => !u.startsWith(origin + '/') && !u.startsWith('blob:') && !u.startsWith('data:'));

async function axe(page) {
  await page.addScriptTag({ content: axeSource }).catch(async () => {
    // The page CSP refuses injected inline scripts; evaluate the source instead.
    await page.evaluate(src => { (0, eval)(src); }, axeSource);
  });
  const r = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] }));
  return r.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
}

test('preview host shows the builder; the bullet rewriter builds a request on the device', async () => {
  const { ctx, page, errors, requests } = await newPage();
  await page.goto(base);
  await page.getByRole('heading', { name: 'Bullet and Interview Builder' }).waitFor();
  assert.equal(await page.locator('#off').isVisible(), false);
  await page.getByLabel(/Accomplished X, measured by Y/).check();
  await page.getByLabel('The role you are targeting').fill('Operations Manager');
  await page.getByLabel(/Bullets to improve/).fill('- Responsible for managing the schedule\n- Handled orders, email me at jo@example.com');
  await page.getByLabel(/Numbers and facts/).fill('team of 8');
  await page.getByLabel(/Job posting/).first().fill('Operations, scheduling, vendor management, vendor management, Excel.');
  await page.getByRole('button', { name: 'Build the request' }).click();
  const prompt = await page.locator('#b-prompt').innerText();
  assert.match(prompt, /Accomplished X, measured by Y, by doing Z/);
  assert.match(prompt, /Operations Manager/);
  assert.match(prompt, /\[email\]/);
  assert.doesNotMatch(prompt, /jo@example\.com/);
  assert.ok(await page.locator('[data-lint="weak-opener"]').count() >= 1);
  assert.match(await page.locator('.kw').innerText(), /vendor management/);

  await page.getByRole('button', { name: 'Copy the request' }).first().click();
  await page.getByText('Copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), prompt);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as a text file' }).first().click()]);
  assert.equal(dl.suggestedFilename(), 'resume-bullet-request.txt');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/coach-01-bullets.png`, fullPage: true });

  assert.deepEqual(errors, []);
  assert.deepEqual(offOrigin(requests), []);
  await ctx.close();
});

test('the interview prep builder picks questions from the posting', async () => {
  const { ctx, page, errors, requests } = await newPage();
  await page.goto(base);
  await page.getByRole('tab', { name: 'Interview prep' }).click();
  await page.getByLabel(/STAR story bank/).check();
  await page.getByLabel('The role you are interviewing for').fill('Data Analyst');
  await page.getByLabel(/^Company/).fill('Example Co');
  await page.locator('#i-posting').fill('Build SQL dashboards and KPI reporting. Present insights to stakeholders.');
  await page.getByLabel(/Story notes/).fill('Built a weekly report that the sales group used.');
  await page.getByRole('button', { name: 'Build the prep pack' }).click();
  const prompt = await page.locator('#i-prompt').innerText();
  assert.match(prompt, /STAR/);
  assert.match(prompt, /Data Analyst at Example Co/);
  assert.match(await page.locator('#i-out').innerText(), /The posting leans on: Data and judgment/);
  assert.match(await page.locator('#i-worksheet').innerText(), /Situation:/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/coach-02-interview.png`, fullPage: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(offOrigin(requests), []);
  await ctx.close();
});

test('the CSP blocks a connection to another origin and to its own', async () => {
  const { ctx, page, requests } = await newPage();
  const violations = [];
  await page.exposeFunction('reportViolation', d => violations.push(d));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => window.reportViolation(e.violatedDirective)));
  await page.goto(base);
  await page.getByRole('heading', { name: 'Bullet and Interview Builder' }).waitFor();
  const results = await page.evaluate(async () => {
    const tryFetch = async u => { try { await fetch(u); return 'sent'; } catch { return 'blocked'; } };
    const beacon = (() => { try { return navigator.sendBeacon('https://example.com/b', 'x') ? 'queued' : 'refused'; } catch { return 'blocked'; } })();
    return { external: await tryFetch('https://example.com/collect'), self: await tryFetch('/coach/core.js'), beacon };
  });
  assert.equal(results.external, 'blocked');
  assert.equal(results.self, 'blocked');
  await page.waitForTimeout(100);
  // sendBeacon reports "queued" even when the CSP then refuses it, so check what actually left the page.
  assert.deepEqual(offOrigin(requests), []);
  assert.ok(violations.includes('connect-src'), `violations seen: ${violations.join(', ')}`);
  await ctx.close();
});

test('forcing the flag off shows only the notice', async () => {
  const { ctx, page, errors } = await newPage();
  await page.goto(`${base}?flags=-coachBuilder`);
  await page.getByRole('heading', { name: 'Not open yet' }).waitFor();
  assert.equal(await page.locator('#app').isVisible(), false);
  assert.equal(await page.getByRole('button', { name: 'Build the request' }).isVisible(), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('axe finds no accessibility violations, light and dark', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { ctx, page } = await newPage({ colorScheme });
    await page.goto(base);
    await page.getByLabel(/Bullets to improve/).fill('Responsible for the schedule');
    await page.getByRole('button', { name: 'Build the request' }).click();
    assert.deepEqual(await axe(page), [], `bullets, ${colorScheme}`);
    await page.getByRole('tab', { name: 'Interview prep' }).click();
    await page.getByLabel('The role you are interviewing for').fill('Analyst');
    await page.getByRole('button', { name: 'Build the prep pack' }).click();
    assert.deepEqual(await axe(page), [], `interview, ${colorScheme}`);
    await page.goto(`${base}?flags=-coachBuilder`);
    assert.deepEqual(await axe(page), [], `off notice, ${colorScheme}`);
    await ctx.close();
  }
});

test('phone width has no sideways scroll', async () => {
  const { ctx, page } = await newPage({ viewport: { width: 375, height: 800 } });
  await page.goto(base);
  await page.getByLabel(/Bullets to improve/).fill('Responsible for the schedule');
  await page.getByRole('button', { name: 'Build the request' }).click();
  for (const tab of ['Resume bullets', 'Interview prep']) {
    await page.getByRole('tab', { name: tab }).click();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `${tab} overflows by ${over}px`);
  }
  await ctx.close();
});
