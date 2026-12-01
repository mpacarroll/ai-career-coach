// Resume bullet rewriter and interview prep builder: core logic.
// Pure functions. No DOM, no network, no storage, no model calls. Runs unchanged in the
// browser (ES module) and in Node (node --test).
//
// The tool builds a request the person pastes into an AI they already use. Every request
// carries the same honesty rule as the workspace: use only the facts given, and write a
// placeholder instead of guessing a number. Personal details (email, phone, links) are
// found on the device and can be stripped before anything is copied.

export const MAX_PROMPT_CHARS = 12000;

export const HONESTY_RULE = 'Use only the facts I give you. Do not invent employers, titles, numbers, tools, credentials or results. Where a number would help and I have not given one, write a placeholder such as [X%] or [N people] and tell me what to measure.';

// ---------------------------------------------------------------- text helpers

export function clean(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n').trim();
}

// One bullet per line; leading list marks are dropped, blank lines skipped.
export function splitBullets(text) {
  return clean(text)
    .split('\n')
    .map(l => l.replace(/^\s*(?:[-*•▪●>]+|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

function words(s) {
  return clean(s).split(/\s+/).filter(Boolean);
}

// ---------------------------------------------------------------- personal details

const PERSONAL_PATTERNS = [
  { kind: 'email', label: 'email address', token: '[email]', re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { kind: 'link', label: 'link', token: '[link]', re: /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi },
  { kind: 'phone', label: 'phone number', token: '[phone]', re: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g },
];

export function findPersonalInfo(text) {
  const s = String(text ?? '');
  const found = [];
  for (const p of PERSONAL_PATTERNS) {
    for (const m of s.matchAll(p.re)) found.push({ kind: p.kind, label: p.label, match: m[0] });
  }
  return found;
}

export function redact(text) {
  let s = String(text ?? '');
  for (const p of PERSONAL_PATTERNS) s = s.replace(p.re, p.token);
  return s;
}

// ---------------------------------------------------------------- bullet lint

const WEAK_OPENERS = [
  'responsible for', 'helped with', 'helped to', 'assisted with', 'assisted in', 'worked on',
  'duties included', 'tasked with', 'in charge of', 'involved in', 'participated in', 'was part of',
];
const FILLER = ['various', 'several', 'successfully', 'effectively', 'team player', 'hard-working', 'hardworking', 'detail-oriented', 'go-getter', 'synergy', 'results-driven'];
const PASSIVE = /\b(?:was|were|been|being|is|are)\s+\w+ed\b/i;
const FIRST_PERSON = /\b(?:I|me|my|we|our)\b/;
export const BULLET_MAX_WORDS = 30;

// Each finding is { id, message }. Findings are advice; none of them blocks a prompt.
export function lintBullet(bullet) {
  const b = clean(bullet);
  const lower = b.toLowerCase();
  const out = [];
  if (!b) return out;
  const opener = WEAK_OPENERS.find(w => lower.startsWith(w));
  if (opener) out.push({ id: 'weak-opener', message: `Starts with "${opener}". Lead with what you did, in a strong past-tense verb.` });
  if (!/\d/.test(b)) out.push({ id: 'no-number', message: 'No number yet. A count, percentage, time or money figure makes it land. Rough is fine.' });
  if (PASSIVE.test(b)) out.push({ id: 'passive', message: 'Reads as passive ("was ...ed"). Say who did it: you.' });
  if (FIRST_PERSON.test(b)) out.push({ id: 'first-person', message: 'Resume bullets usually drop "I", "my" and "we".' });
  const filler = FILLER.filter(f => new RegExp(`\\b${f.replace(/-/g, '[- ]?')}\\b`, 'i').test(b));
  if (filler.length) out.push({ id: 'filler', message: `Filler words: ${filler.join(', ')}. Replace them with a specific detail.` });
  const n = words(b).length;
  if (n > BULLET_MAX_WORDS) out.push({ id: 'too-long', message: `${n} words. Aim for ${BULLET_MAX_WORDS} or fewer so it fits on one or two lines.` });
  return out;
}

// ---------------------------------------------------------------- job posting keywords

const STOP = new Set(('a an and are as at be been but by can for from has have in into is it its of on or our that the their them they this to was we were will with you your who what when where which while about across all also any able ability both each etc etc. more most must other over per plus such than then there these those through under up very within without work working job role team teams candidate candidates company including include includes new using use strong excellent experience years year day days well looking help make based ideal preferred required requirements responsibilities qualifications skills skill knowledge position opportunity join us apply benefits salary equal employer'.split(/\s+/)));

// Ranked terms from a job posting: single words and two-word phrases that repeat or matter.
export function extractKeywords(jd, { limit = 12 } = {}) {
  const tokens = clean(jd).toLowerCase().replace(/[^a-z0-9+#./\s-]/g, ' ').split(/\s+/)
    .map(t => t.replace(/^[-./]+|[-./]+$/g, ''))
    .filter(Boolean);
  const counts = new Map();
  const bump = (t, w) => counts.set(t, (counts.get(t) || 0) + w);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t)) bump(t, 1);
    const n = tokens[i + 1];
    if (n && !STOP.has(t) && !STOP.has(n) && t.length > 2 && n.length > 2 && !/^\d+$/.test(t) && !/^\d+$/.test(n)) bump(`${t} ${n}`, 1);
  }
  // A phrase only earns its place when it repeats; then its words step aside for it.
  const ranked = [...counts.entries()]
    .filter(([t, c]) => !t.includes(' ') || c >= 2)
    .sort((a, b) => b[1] - a[1] || (b[0].includes(' ') ? 1 : 0) - (a[0].includes(' ') ? 1 : 0) || a[0].localeCompare(b[0]));
  const picked = [];
  for (const [term, count] of ranked) {
    if (picked.length >= limit) break;
    if (!term.includes(' ') && picked.some(p => p.term.includes(' ') && p.term.split(' ').includes(term) && p.count >= count)) continue;
    picked.push({ term, count });
  }
  return picked;
}

export function keywordCoverage(text, keywords) {
  const hay = ` ${clean(text).toLowerCase().replace(/[^a-z0-9+#./\s-]/g, ' ').replace(/\s+/g, ' ')} `;
  const present = [], missing = [];
  for (const k of keywords) {
    const term = typeof k === 'string' ? k : k.term;
    (hay.includes(` ${term.toLowerCase()} `) ? present : missing).push(term);
  }
  return { present, missing };
}

// ---------------------------------------------------------------- bullet templates

export const BULLET_TEMPLATES = [
  {
    id: 'arh',
    name: 'Action, result, how',
    blurb: 'The all-round default: a strong verb, the outcome with a number, then the method.',
    steps: ['Start with a strong past-tense action verb.', 'Lead with the result, with a number if one is given.', 'End with how: the method, tool or scope.'],
  },
  {
    id: 'xyz',
    name: 'Accomplished X, measured by Y, by doing Z',
    blurb: 'A measurement-first format many large employers recommend.',
    steps: ['State what was accomplished (X).', 'Say how it was measured (Y), with the number given or a placeholder.', 'Say what was done to get there (Z).'],
  },
  {
    id: 'car',
    name: 'Challenge, action, result',
    blurb: 'For a fix or a turnaround: name the problem first so the result means something.',
    steps: ['Open with the challenge or problem in a few words.', 'Say the action taken, with a strong verb.', 'Close on the result, with a number if one is given.'],
  },
  {
    id: 'scope',
    name: 'Leadership and scope',
    blurb: 'For lead, manager and senior roles: who, how many, and how much it covered.',
    steps: ['Make the scope clear: people, budget, accounts, sites or users, only as given.', 'Say what the person decided or owned, not just what the team did.', 'Do not raise the level of the claim: "helped lead" stays "helped lead", and "ran" does not become "founded".'],
  },
  {
    id: 'switcher',
    name: 'Career changer: translate it',
    blurb: 'Moving fields: put the same fact in the target field\'s language.',
    steps: ['Keep the fact the same; change only the vocabulary to the target field\'s.', 'Swap insider terms from the old field for plain words a hiring manager in the new field uses.', 'Show the transferable skill in the first five words.'],
  },
  {
    id: 'posting',
    name: 'Match the job posting',
    blurb: 'Uses the posting\'s own words where they are true of the bullet.',
    needsPosting: true,
    steps: ['Use the posting\'s keywords only where the bullet supports them.', 'Never add a keyword the facts do not back up; list those separately as gaps.', 'Keep each version readable to a person first and a keyword filter second.'],
  },
];

export function bulletTemplate(id) {
  return BULLET_TEMPLATES.find(t => t.id === id) || BULLET_TEMPLATES[0];
}

// ---------------------------------------------------------------- prompt assembly helpers

function finish(prompt, sources, { strip }) {
  const personal = findPersonalInfo(sources.join('\n'));
  const text = strip ? redact(prompt) : prompt;
  const warnings = [];
  if (personal.length && !strip) {
    const kinds = [...new Set(personal.map(p => p.label))];
    warnings.push({ id: 'personal', message: `Your text includes ${kinds.join(' and ')}. Turn on "Remove contact details" before you paste it anywhere.` });
  }
  if (text.length > MAX_PROMPT_CHARS) {
    warnings.push({ id: 'long', message: `The request is ${text.length.toLocaleString('en-US')} characters. Some AI chats cut off long messages; shorten the job posting if the answer seems to miss parts.` });
  }
  return { prompt: text, warnings, personal };
}

// ---------------------------------------------------------------- bullet rewriter

// input: { role, bullets, metrics, posting, template, versions, strip }
export function buildBulletPrompt(input = {}) {
  const bullets = splitBullets(input.bullets);
  const role = clean(input.role) || 'the role I am targeting';
  const metrics = clean(input.metrics);
  const posting = clean(input.posting);
  const t = bulletTemplate(input.template);
  const versions = Math.min(5, Math.max(1, Number(input.versions) || 3));
  if (!bullets.length) return { ok: false, reason: 'Add at least one bullet to improve.', prompt: '', warnings: [], lint: [], keywords: [], coverage: null, personal: [] };

  const keywords = posting ? extractKeywords(posting) : [];
  const coverage = keywords.length ? keywordCoverage(bullets.join('\n'), keywords) : null;
  const lint = bullets.map(b => ({ bullet: b, findings: lintBullet(b) }));

  const lines = [];
  lines.push(`You are an expert resume writer. Rewrite the resume bullet${bullets.length > 1 ? 's' : ''} below for a resume aimed at: ${role}.`);
  lines.push('');
  lines.push(`Format: ${t.name}.`);
  t.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  lines.push('');
  lines.push('Rules:');
  lines.push(`- ${HONESTY_RULE}`);
  lines.push('- Keep each version to one line, under 30 words. American English.');
  lines.push('- No filler ("responsible for", "helped with", "various", "successfully").');
  lines.push('');
  lines.push(bullets.length > 1 ? 'Bullets:' : 'Bullet:');
  bullets.forEach((b, i) => lines.push(`${bullets.length > 1 ? `${i + 1}. ` : ''}"${b}"`));
  lines.push('');
  lines.push(`Numbers and facts I can stand behind: ${metrics || '(none given; use placeholders)'}`);
  if (t.needsPosting || keywords.length) {
    lines.push('');
    if (keywords.length) {
      lines.push(`Keywords from the job posting: ${keywords.map(k => k.term).join(', ')}.`);
      if (coverage && coverage.missing.length) lines.push(`Not in my bullets yet: ${coverage.missing.join(', ')}. Use one only if my facts support it; otherwise list it under "Gaps".`);
    } else {
      lines.push('No job posting was given, so match the usual language of the target role instead.');
    }
  }
  lines.push('');
  lines.push(`For each bullet, give ${versions} version${versions > 1 ? 's' : ''}, strongest first. After each, say in one line which number or detail would make it hit harder. Then list "Gaps": anything the role asks for that my facts do not show.`);

  const sources = [input.role, input.bullets, input.metrics, input.posting].map(clean);
  const done = finish(lines.join('\n'), sources, { strip: !!input.strip });
  return { ok: true, template: t.id, bullets, lint, keywords, coverage, ...done };
}

// ---------------------------------------------------------------- interview prep

export const COMPETENCIES = [
  { id: 'leadership', label: 'Leadership', cues: ['lead', 'leads', 'leading', 'manage', 'manager', 'mentor', 'coach', 'supervise', 'direct reports', 'people management'],
    questions: ['Tell me about a time you led a group through a hard change.', 'Describe a time you had to give someone difficult feedback.', 'Tell me about a person you helped grow. What did you do?'] },
  { id: 'stakeholders', label: 'Working with others', cues: ['stakeholder', 'stakeholders', 'cross-functional', 'collaborate', 'collaboration', 'partner', 'partners', 'communicate', 'communication'],
    questions: ['Tell me about a time you had to win over someone who disagreed with you.', 'Describe a project where you worked across several groups. How did you keep everyone aligned?', 'Tell me about a time you explained something complex to a non-expert.'] },
  { id: 'customers', label: 'Customers', cues: ['customer', 'customers', 'client', 'clients', 'patient', 'patients', 'guest', 'guests', 'user', 'users', 'service'],
    questions: ['Tell me about a time you turned around an unhappy customer.', 'Describe a time you said no to a customer. How did you handle it?', 'Tell me about a time you found out what a customer really needed.'] },
  { id: 'data', label: 'Data and judgment', cues: ['data', 'analytics', 'analysis', 'metrics', 'reporting', 'excel', 'sql', 'dashboard', 'kpi', 'kpis', 'insights'],
    questions: ['Tell me about a decision you made with data. What did the numbers show?', 'Describe a time the data was incomplete and you still had to decide.', 'Tell me about a metric you moved. How did you know it was you?'] },
  { id: 'delivery', label: 'Getting things done', cues: ['deadline', 'deadlines', 'deliver', 'delivery', 'project', 'projects', 'prioritize', 'priorities', 'fast-paced', 'organized', 'execution'],
    questions: ['Tell me about a time you had more work than time. What did you drop?', 'Describe a project that slipped. What did you do?', 'Tell me about something you delivered that you are proud of.'] },
  { id: 'improvement', label: 'Fixing and improving', cues: ['improve', 'improvement', 'process', 'processes', 'efficiency', 'streamline', 'optimize', 'automation', 'quality'],
    questions: ['Tell me about a process you made better. What changed, by how much?', 'Describe a mistake you made and what you changed afterward.', 'Tell me about a time you noticed a problem nobody had asked you to fix.'] },
  { id: 'growth', label: 'Sales and growth', cues: ['sales', 'revenue', 'quota', 'pipeline', 'growth', 'marketing', 'campaign', 'campaigns', 'leads', 'conversion'],
    questions: ['Tell me about a deal or campaign you are proud of.', 'Describe a time you missed a target. What did you learn?', 'Tell me about a time you found a new source of business.'] },
  { id: 'technical', label: 'Technical depth', cues: ['engineer', 'engineering', 'software', 'technical', 'systems', 'architecture', 'code', 'python', 'javascript', 'cloud', 'security'],
    questions: ['Walk me through a technical problem you solved end to end.', 'Tell me about a trade-off you made between speed and quality.', 'Describe a time you had to learn a new tool quickly.'] },
];

export const CORE_QUESTIONS = [
  'Tell me about yourself.',
  'Why do you want this role?',
  'What is a weakness you are working on?',
  'Where do you want to be in a few years?',
];

export function detectCompetencies(text) {
  const hay = ` ${clean(text).toLowerCase().replace(/[^a-z0-9-\s]/g, ' ').replace(/\s+/g, ' ')} `;
  return COMPETENCIES
    .map(c => ({ c, hits: c.cues.filter(q => hay.includes(` ${q} `)).length }))
    .filter(x => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || COMPETENCIES.indexOf(a.c) - COMPETENCIES.indexOf(b.c))
    .map(x => x.c);
}

// A local question list: the core four, then up to `perArea` per detected area.
// With no posting, a balanced default of three areas.
export function questionBank(posting, { areas = 3, perArea = 2 } = {}) {
  let picked = detectCompetencies(posting).slice(0, areas);
  if (!picked.length) picked = ['stakeholders', 'delivery', 'improvement'].map(id => COMPETENCIES.find(c => c.id === id));
  return [
    { area: 'Core', questions: CORE_QUESTIONS.slice() },
    ...picked.map(c => ({ area: c.label, questions: c.questions.slice(0, perArea) })),
  ];
}

export function starWorksheet(questions) {
  const qs = questions.flatMap(g => g.questions || [g]).filter(q => typeof q === 'string');
  return qs.map((q, i) => [
    `${i + 1}. ${q}`,
    '   Situation: ',
    '   Task: ',
    '   Action (what I did, not "we"): ',
    '   Result (with a number): ',
    '   Evidence I can point to: ',
  ].join('\n')).join('\n\n');
}

export const INTERVIEW_TEMPLATES = [
  {
    id: 'mock',
    name: 'Mock interview, one question at a time',
    blurb: 'The AI plays the hiring manager, waits for each answer and coaches it.',
    ask: [
      'Act as the hiring manager for this role.',
      'Ask me one question at a time and wait for my answer before the next one.',
      'After each answer, score it 1 to 5 for clarity, specifics and result, and say the one change that would raise it most.',
      'Use the question list below first, then follow up the way a real interviewer would.',
    ],
  },
  {
    id: 'star',
    name: 'STAR story bank',
    blurb: 'Turns your notes into Situation, Task, Action, Result outlines you can practice.',
    ask: [
      'Help me build a bank of interview stories using STAR (Situation, Task, Action, Result).',
      'For each question below, pick the best match from my story notes and outline it in STAR, two lines per part at most.',
      'Where my notes do not cover a question, say so and ask me one question that would help me find a story.',
    ],
  },
  {
    id: 'intro',
    name: 'Tell me about yourself',
    blurb: 'A 60 to 90 second answer: present, past, why this role.',
    ask: [
      'Write three versions of my answer to "Tell me about yourself" for this role, each 60 to 90 seconds spoken.',
      'Structure: where I am now, the past experience that leads here, and why this role next.',
      'Then give me a 20-second version for a phone screen.',
    ],
  },
  {
    id: 'gap',
    name: 'Weakness, gap or career change',
    blurb: 'Honest, short answers to the question you are dreading.',
    ask: [
      'Help me answer the hard question for this role: a weakness, a gap in my history, or why I am changing fields.',
      'Give me two short, honest answers (under 45 seconds each) that name the issue plainly, say what I did about it, and turn back to the role.',
      'Then list the follow-up questions an interviewer is likely to ask and a one-line answer to each.',
    ],
  },
  {
    id: 'theirs',
    name: 'Questions to ask them',
    blurb: 'Sharp questions for the end of the interview, matched to the posting.',
    ask: [
      'Give me eight questions to ask at the end of an interview for this role, grouped by who I am talking to: recruiter, hiring manager, team member.',
      'Each question should show I read the posting and help me decide if the job is right for me.',
      'Mark the two I should ask if there is time for only two.',
    ],
  },
];

export function interviewTemplate(id) {
  return INTERVIEW_TEMPLATES.find(t => t.id === id) || INTERVIEW_TEMPLATES[0];
}

// input: { role, company, level, posting, strengths, stories, template, strip }
export function buildInterviewPack(input = {}) {
  const role = clean(input.role);
  if (!role) return { ok: false, reason: 'Add the role you are interviewing for.', prompt: '', warnings: [], questions: [], worksheet: '', areas: [], personal: [] };
  const company = clean(input.company);
  const level = clean(input.level);
  const posting = clean(input.posting);
  const strengths = clean(input.strengths);
  const stories = clean(input.stories);
  const t = interviewTemplate(input.template);
  const questions = questionBank(posting);
  const areas = detectCompetencies(posting).map(c => c.label);

  const lines = [];
  lines.push(...t.ask);
  lines.push('');
  lines.push(`Role: ${role}${company ? ` at ${company}` : ''}${level ? ` (${level})` : ''}.`);
  if (strengths) lines.push(`Strengths I want to land: ${strengths}`);
  if (stories) {
    lines.push('');
    lines.push('My story notes (my own words; do not add facts to them):');
    lines.push(stories);
  }
  if (posting) {
    lines.push('');
    lines.push('Job posting:');
    lines.push(posting);
  }
  if (t.id === 'mock' || t.id === 'star') {
    lines.push('');
    lines.push('Questions:');
    questions.flatMap(g => g.questions).forEach((q, i) => lines.push(`${i + 1}. ${q}`));
  }
  lines.push('');
  lines.push(`Rules: ${HONESTY_RULE} Keep the language plain and American English.`);

  const sources = [input.role, input.company, input.level, input.posting, input.strengths, input.stories].map(clean);
  const done = finish(lines.join('\n'), sources, { strip: !!input.strip });
  return { ok: true, template: t.id, questions, areas, worksheet: starWorksheet(questions), ...done };
}
