// Bullet and Interview Builder: interface only. Logic lives in core.js.
// Renders with DOM methods (textContent), never innerHTML, so typed text cannot become markup.
// No network: the page's CSP sets connect-src 'none', and this file never calls fetch.
import * as C from './core.js';
import { flagOn } from './flags.js';

const $ = id => document.getElementById(id);

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
}

function renderTemplates(boxId, name, templates, checkedId) {
  const box = $(boxId);
  box.replaceChildren(...templates.map(t => el('label', { class: 'tpl' },
    el('input', { type: 'radio', name, value: t.id, ...(t.id === checkedId ? { checked: '' } : {}) }),
    el('div', {}, el('b', { text: t.name }), el('span', { text: t.blurb })),
  )));
}

function picked(name) {
  const r = document.querySelector(`input[name="${name}"]:checked`);
  return r ? r.value : undefined;
}

function copyAndSave(text, filename) {
  const status = el('span', { class: 'status', role: 'status' });
  const copy = el('button', { type: 'button', class: 'copy', text: 'Copy the request', onclick: async () => {
    try { await navigator.clipboard.writeText(text); status.textContent = 'Copied.'; }
    catch { status.textContent = 'Copy was blocked. Select the text and copy it by hand.'; }
  } });
  const save = el('button', { type: 'button', class: 'btn ghost', text: 'Save as a text file', onclick: () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = el('a', { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'Saved to your downloads.';
  } });
  return el('div', { class: 'actions' }, copy, save, status);
}

function warningList(warnings) {
  if (!warnings.length) return null;
  return el('ul', {}, warnings.map(w => el('li', { class: 'warn', 'data-warning': w.id, text: w.message })));
}

function buildBullets() {
  const r = C.buildBulletPrompt({
    role: $('b-role').value, bullets: $('b-bullets').value, metrics: $('b-metrics').value,
    posting: $('b-posting').value, template: picked('b-tpl'), versions: $('b-versions').value, strip: $('b-strip').checked,
  });
  const out = $('b-out');
  if (!r.ok) { out.replaceChildren(el('h2', { text: 'One more thing' }), el('p', { text: r.reason })); return; }
  const kids = [el('h2', { text: 'Paste this into any AI' }), warningList(r.warnings), el('pre', { tabindex: '0', id: 'b-prompt', text: r.prompt }), copyAndSave(r.prompt, 'resume-bullet-request.txt')];
  const notes = r.lint.filter(l => l.findings.length);
  kids.push(el('h2', { text: 'Before you paste: notes on your bullets' }));
  if (!notes.length) kids.push(el('p', { text: 'No common problems found.' }));
  for (const l of notes) kids.push(el('p', {}, el('b', { text: l.bullet })), el('ul', { class: 'lint' }, l.findings.map(f => el('li', { 'data-lint': f.id, text: f.message }))));
  if (r.keywords.length) {
    kids.push(el('h2', { text: 'Keywords from the posting' }), el('p', { class: 'hint', text: 'Outlined in green: already in your bullets. Add the others only where they are true.' }));
    const have = new Set(r.coverage.present);
    kids.push(el('ul', { class: 'kw' }, r.keywords.map(k => el('li', { class: have.has(k.term) ? 'have' : '', text: have.has(k.term) ? `${k.term} (have)` : k.term }))));
  }
  out.replaceChildren(...kids.filter(Boolean));
}

function buildInterview() {
  const r = C.buildInterviewPack({
    role: $('i-role').value, company: $('i-company').value, level: $('i-level').value, posting: $('i-posting').value,
    strengths: $('i-strengths').value, stories: $('i-stories').value, template: picked('i-tpl'), strip: $('i-strip').checked,
  });
  const out = $('i-out');
  if (!r.ok) { out.replaceChildren(el('h2', { text: 'One more thing' }), el('p', { text: r.reason })); return; }
  const kids = [el('h2', { text: 'Paste this into any AI' }), warningList(r.warnings), el('pre', { tabindex: '0', id: 'i-prompt', text: r.prompt }), copyAndSave(r.prompt, 'interview-prep-request.txt')];
  kids.push(el('h2', { text: 'Likely questions' }));
  if (r.areas.length) kids.push(el('p', { class: 'hint', text: `The posting leans on: ${r.areas.join(', ')}.` }));
  for (const g of r.questions) kids.push(el('p', {}, el('b', { text: g.area })), el('ul', { class: 'questions' }, g.questions.map(q => el('li', { text: q }))));
  kids.push(el('h2', { text: 'STAR worksheet' }), el('p', { class: 'hint', text: 'Fill it in by hand or in a document. Answer with what you did, and end on a result.' }), el('pre', { tabindex: '0', id: 'i-worksheet', text: r.worksheet }), copyAndSave(r.worksheet, 'star-worksheet.txt'));
  out.replaceChildren(...kids.filter(Boolean));
}

function wireTabs() {
  const tabs = [...document.querySelectorAll('.tab')];
  const select = t => {
    tabs.forEach(x => { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; $(x.dataset.t).hidden = !on; });
    t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') select(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]);
    });
  });
}

function start() {
  if (!flagOn('coachBuilder', window.location)) return; // the off notice stays; nothing else renders
  $('off').hidden = true;
  $('app').hidden = false;
  renderTemplates('b-templates', 'b-tpl', C.BULLET_TEMPLATES, 'arh');
  renderTemplates('i-templates', 'i-tpl', C.INTERVIEW_TEMPLATES, 'mock');
  wireTabs();
  $('b-go').addEventListener('click', buildBullets);
  $('i-go').addEventListener('click', buildInterview);
}

start();
