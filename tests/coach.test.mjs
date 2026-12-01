// Unit tests for the Bullet and Interview Builder (coach/). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import * as c from '../coach/core.js';
import { flagOn, FLAG_DEFAULTS, isPreviewHost } from '../coach/flags.js';

const root = new URL('../', import.meta.url);
const read = p => readFile(new URL(p, root), 'utf8');

// ---------------------------------------------------------------- flag

test('coachBuilder defaults off and stays off in production', () => {
  assert.equal(FLAG_DEFAULTS.coachBuilder, false);
  assert.equal(flagOn('coachBuilder', { hostname: 'mpacarroll.github.io', search: '' }), false);
  assert.equal(flagOn('coachBuilder', { hostname: 'mpacarroll.github.io', search: '?flags=coachBuilder' }), false);
  assert.equal(flagOn('coachBuilder', {}), false);
});

test('previews turn coachBuilder on, and ?flags=-coachBuilder forces it off', () => {
  assert.equal(flagOn('coachBuilder', { hostname: 'localhost' }), true);
  assert.equal(flagOn('coachBuilder', { hostname: '127.0.0.1' }), true);
  assert.equal(flagOn('coachBuilder', { hostname: 'claude-bullet.ai-career-coach.pages.dev' }), true);
  assert.equal(flagOn('coachBuilder', { hostname: '127.0.0.1', search: '?flags=-coachBuilder' }), false);
  assert.equal(isPreviewHost('evil-pages.dev.example.com'), false);
  assert.equal(flagOn('noSuchFlag', { hostname: 'localhost' }), false);
});

// ---------------------------------------------------------------- page policy (no data sent anywhere)

function cspOf(html) {
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(m, 'coach/index.html has a CSP meta tag');
  return Object.fromEntries(m[1].split(';').map(s => s.trim()).filter(Boolean).map(d => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));
}

test('the page CSP blocks every outside connection', async () => {
  const csp = cspOf(await read('coach/index.html'));
  assert.deepEqual(csp['connect-src'], ["'none'"]);
  assert.deepEqual(csp['default-src'], ["'none'"]);
  assert.deepEqual(csp['script-src'], ["'self'"]);
  assert.deepEqual(csp['form-action'], ["'none'"]);
  for (const [k, v] of Object.entries(csp)) {
    for (const src of v) assert.ok(!/^https?:|^\*|unsafe-inline|unsafe-eval/.test(src), `${k} allows ${src}`);
  }
});

test('the page loads nothing from another origin and has no inline script', async () => {
  const html = await read('coach/index.html');
  assert.equal([...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/gi)].length, 0, 'no inline <script>');
  assert.doesNotMatch(html, /\sstyle="/i, 'no inline style attributes (style-src self)');
  for (const m of html.matchAll(/\b(?:src|href)="([^"]+)"/gi)) assert.doesNotMatch(m[1], /^(?:https?:)?\/\//, `external reference ${m[1]}`);
});

test('no coach script can open a connection', async () => {
  const files = (await readdir(new URL('coach/', root))).filter(f => f.endsWith('.js'));
  assert.ok(files.length >= 3);
  for (const f of files) {
    const src = await read(`coach/${f}`);
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|\.innerHTML\s*=/, f);
  }
});

test('the off page is not in the sitemap or linked from the landing page', async () => {
  assert.doesNotMatch(await read('sitemap.xml'), /\/coach\//);
  assert.doesNotMatch(await read('index.html'), /href="(?:\.\/|\.\.\/)?coach\//);
  assert.doesNotMatch(await read('tool/index.html'), /href="(?:\.\/|\.\.\/)?coach\//);
});

// ---------------------------------------------------------------- personal details

test('findPersonalInfo and redact catch email, phone and links', () => {
  const s = 'Jo Doe, jo.doe@example.com, (555) 123-4567, linkedin.com is fine but https://example.com/jo is a link, www.jo.dev too';
  const kinds = c.findPersonalInfo(s).map(p => p.kind).sort();
  assert.deepEqual(kinds, ['email', 'link', 'link', 'phone']);
  const r = c.redact(s);
  assert.doesNotMatch(r, /jo\.doe@|555|https:|www\./);
  assert.match(r, /\[email\].*\[phone\].*\[link\]/);
  assert.equal(c.findPersonalInfo('Cut errors 30% for a team of 8 in 2024').length, 0);
});

// ---------------------------------------------------------------- bullets

test('splitBullets drops list marks and blanks', () => {
  assert.deepEqual(c.splitBullets('- one\n\n* two\n• three\n4. four\n  five  '), ['one', 'two', 'three', 'four', 'five']);
  assert.deepEqual(c.splitBullets(''), []);
});

test('lintBullet flags the common weak patterns', () => {
  const ids = b => c.lintBullet(b).map(f => f.id).sort();
  assert.deepEqual(ids('Responsible for various reports that were completed by me'), ['filler', 'first-person', 'no-number', 'passive', 'weak-opener']);
  assert.deepEqual(ids('Cut order errors 30% for a team of 8 by redesigning the intake form'), []);
  assert.ok(ids(Array(40).fill('word').join(' ') + ' 5').includes('too-long'));
  assert.deepEqual(c.lintBullet(''), []);
});

test('extractKeywords ranks repeated terms and keeps phrases that repeat', () => {
  const jd = 'Customer success manager. Own customer onboarding and renewals. Customer onboarding is key. Use Salesforce daily; Salesforce reporting. We are an equal opportunity employer.';
  const terms = c.extractKeywords(jd).map(k => k.term);
  assert.equal(terms[0], 'customer');
  assert.ok(terms.includes('customer onboarding'));
  assert.ok(terms.includes('salesforce'));
  assert.ok(!terms.includes('onboarding'), 'a word steps aside for its repeated phrase');
  assert.ok(!terms.some(t => /equal|employer|opportunity/.test(t)));
  assert.deepEqual(c.extractKeywords(''), []);
});

test('keywordCoverage matches whole terms only', () => {
  const cov = c.keywordCoverage('Led customer onboarding for SQL users', ['customer onboarding', 'sql', 'excel', 'boarding']);
  assert.deepEqual(cov.present, ['customer onboarding', 'sql']);
  assert.deepEqual(cov.missing, ['excel', 'boarding']);
});

test('buildBulletPrompt carries the template, the honesty rule and the facts', () => {
  const r = c.buildBulletPrompt({ role: 'Operations Manager', bullets: '- Responsible for the schedule\n- Handled orders', metrics: 'team of 8', template: 'xyz', versions: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.template, 'xyz');
  assert.match(r.prompt, /Accomplished X, measured by Y, by doing Z/);
  assert.match(r.prompt, /Operations Manager/);
  assert.match(r.prompt, /1\. "Responsible for the schedule"\n2\. "Handled orders"/);
  assert.match(r.prompt, /team of 8/);
  assert.ok(r.prompt.includes(c.HONESTY_RULE));
  assert.match(r.prompt, /give 2 versions/);
  assert.equal(r.lint.length, 2);
  assert.doesNotMatch(r.prompt, /\u2014|!/, 'no em dashes or exclamation points');
});

test('every bullet template produces a distinct prompt', () => {
  const prompts = c.BULLET_TEMPLATES.map(t => c.buildBulletPrompt({ bullets: 'Ran the help desk', template: t.id }).prompt);
  assert.equal(new Set(prompts).size, c.BULLET_TEMPLATES.length);
  assert.equal(c.bulletTemplate('nope').id, 'arh');
});

test('posting template lists keywords missing from the bullets', () => {
  const r = c.buildBulletPrompt({ bullets: 'Ran customer onboarding', posting: 'Customer onboarding, Salesforce, Salesforce reporting, customer onboarding.', template: 'posting' });
  assert.ok(r.coverage.present.includes('customer onboarding'));
  assert.ok(r.coverage.missing.includes('salesforce'));
  assert.match(r.prompt, /Not in my bullets yet: .*salesforce/);
  const none = c.buildBulletPrompt({ bullets: 'Ran onboarding', template: 'posting' });
  assert.match(none.prompt, /No job posting was given/);
});

test('buildBulletPrompt needs a bullet and strips contact details when asked', () => {
  assert.equal(c.buildBulletPrompt({ bullets: '  ' }).ok, false);
  const raw = c.buildBulletPrompt({ bullets: 'Ran support, reach me at jo@example.com' });
  assert.match(raw.prompt, /jo@example\.com/);
  assert.equal(raw.warnings[0].id, 'personal');
  const stripped = c.buildBulletPrompt({ bullets: 'Ran support, reach me at jo@example.com', strip: true });
  assert.doesNotMatch(stripped.prompt, /jo@example\.com/);
  assert.match(stripped.prompt, /\[email\]/);
  assert.ok(!stripped.warnings.some(w => w.id === 'personal'));
});

test('a very long request warns', () => {
  const r = c.buildInterviewPack({ role: 'Analyst', posting: 'support '.repeat(3000) });
  assert.ok(r.warnings.some(w => w.id === 'long'));
});

// ---------------------------------------------------------------- interview

test('detectCompetencies reads the posting', () => {
  const ids = c.detectCompetencies('Lead a team of analysts. Build SQL dashboards and KPI reporting for stakeholders.').map(x => x.id);
  assert.equal(ids[0], 'data');
  assert.ok(ids.includes('leadership'));
  assert.ok(ids.includes('stakeholders'));
  assert.deepEqual(c.detectCompetencies(''), []);
});

test('questionBank starts with the core questions and falls back without a posting', () => {
  const qb = c.questionBank('');
  assert.equal(qb[0].area, 'Core');
  assert.deepEqual(qb.slice(1).map(g => g.area), ['Working with others', 'Getting things done', 'Fixing and improving']);
  const sales = c.questionBank('Hit quota and grow revenue in the sales pipeline.');
  assert.equal(sales[1].area, 'Sales and growth');
});

test('starWorksheet numbers each question with all four STAR parts', () => {
  const w = c.starWorksheet([{ area: 'x', questions: ['Q one?', 'Q two?'] }]);
  assert.match(w, /^1\. Q one\?/);
  assert.match(w, /2\. Q two\?/);
  assert.equal((w.match(/Situation:/g) || []).length, 2);
  assert.match(w, /Result \(with a number\)/);
});

test('buildInterviewPack builds each template with the role and the honesty rule', () => {
  assert.equal(c.buildInterviewPack({}).ok, false);
  for (const t of c.INTERVIEW_TEMPLATES) {
    const r = c.buildInterviewPack({ role: 'Customer Success Manager', company: 'Example Co', posting: 'Customers and clients; renewals.', template: t.id });
    assert.equal(r.ok, true);
    assert.equal(r.template, t.id);
    assert.match(r.prompt, /Customer Success Manager at Example Co/);
    assert.ok(r.prompt.includes(c.HONESTY_RULE));
    assert.doesNotMatch(r.prompt, /\u2014|!/);
  }
  const mock = c.buildInterviewPack({ role: 'Analyst', template: 'mock' });
  assert.match(mock.prompt, /one question at a time/);
  assert.match(mock.prompt, /Questions:\n1\. Tell me about yourself\./);
  const intro = c.buildInterviewPack({ role: 'Analyst', template: 'intro' });
  assert.doesNotMatch(intro.prompt, /Questions:/);
});

test('buildInterviewPack strips contact details from story notes', () => {
  const r = c.buildInterviewPack({ role: 'Analyst', stories: 'Call me on 555-123-4567', strip: true });
  assert.doesNotMatch(r.prompt, /555-123-4567/);
  assert.match(r.prompt, /\[phone\]/);
});
