# Career Coach: "Job Coach"

Two free, private tools in your browser, part of Mick Cairn's free tools.

- **Quick Job Coach** (`tool/index.html`): improve a resume bullet, draft a cover-letter request, or build an interview prep pack. It builds a request you paste into any AI. Nothing is saved or sent.
- **Job Search Workspace** (`workspace/index.html`): a local-first workspace for a whole search. Keep an evidence library of what you have actually done, add target roles with their job descriptions, build tailored resume versions where every line cites your evidence, compare versions, draft a cover letter, track each application's stage, practice interview answers with a STAR checklist, record debriefs, draft follow-ups, and export an application packet. Saved only in this browser's storage; export and import a JSON copy any time.

**Live:** mpacarroll.github.io/ai-career-coach/

## The trace rule

Every resume line, cover-letter proof paragraph and practice answer cites evidence items. A line is flagged when it cites nothing, cites deleted evidence, or contains a number or credential word (certified, licensed, degree, MBA and similar) that does not appear in the evidence it cites.

A line is also flagged when it claims more scope than its evidence (the scope check):

- **Ownership and authorship ladders.** "Ran" < "led, managed, responsible for"; "built, designed, wrote" < "founded, established, pioneered". A claim needs an evidence word on the same ladder at the same rung or higher. "Helped lead" in the evidence counts as support, not leadership.
- **Reach and recognition words** ("company-wide", any "-wide", "global", "award-winning", "promoted", "senior" and similar) must appear in the cited evidence itself.

Each line also lists the words it adds beyond its cited evidence. That list is informational and never fails a line; it shows the person exactly what they added. Drafted lines and letters are assembled only from the user's own words. There is no model call, no scraping, and nothing is ever sent: follow-ups are drafts the user copies.

## Layout

```
index.html               landing page
tool/index.html          Quick Job Coach (self-contained, nothing stored)
workspace/index.html     Job Search Workspace page and styles
workspace/app.js         workspace interface (rendering and events)
workspace/core.js        workspace logic: pure functions, no DOM, no network
workspace/demo.js        synthetic demo candidate (all names and numbers invented)
coach/                   Bullet and Interview Builder (behind the coachBuilder flag, off in production)
coach/core.js            templates and prompt assembly: pure functions, no DOM, no network
coach/flags.js           feature flags: off in production, on for previews
tests/coach.test.mjs     unit tests for coach/ plus static checks on its CSP
tests/core.test.mjs      unit tests for core.js
tests/e2e/               Playwright journey tests (workspace, coach) and a tiny static server
```

No build step and no dependencies. `package.json` only names the commands.

## Bullet and Interview Builder (preview only)

`coach/index.html` rewrites resume bullets with six templates (action-result-how, X-Y-Z, challenge-action-result, leadership and scope, career changer, match the job posting) and builds an interview prep pack with five (mock interview, STAR story bank, tell me about yourself, weakness or gap, questions to ask them). It lints each bullet on the device, pulls keywords from a pasted posting, picks likely questions from the posting, writes a STAR worksheet, and can strip emails, phone numbers and links before anything is copied. Its Content-Security-Policy sets `connect-src 'none'`, so the page cannot send anything anywhere.

It sits behind the `coachBuilder` flag in `coach/flags.js`. The flag is off in production (the page shows a "Not open yet" notice and is `noindex`, out of the sitemap and unlinked) and on for previews: `localhost`, `127.0.0.1` and `*.pages.dev`. Production cannot turn it on from the URL; any host can force it off with `?flags=-coachBuilder`. To open it, set the default to `true` and link it from `tool/` and the landing page.

## Try it locally

```
node tests/e2e/serve.mjs 8787
# open http://localhost:8787/workspace/
```

The first visit opens on a made-up candidate, Jordan Reyes, partway through a search: a role at Interviewing with two resume versions (v1 has two flagged overreaches, one on numbers and credentials and one on scope; v2 is clean), a cover letter, a practiced answer, a debrief and a thank-you draft. "Clear the demo and start fresh" gives an empty workspace.

## Tests

```
npm test            # unit tests (node --test), no install needed
npm install         # once: axe-core, the only dev dependency, for the accessibility check
npm run test:e2e    # Playwright end-to-end tests; needs Playwright with Chromium
```

A coaching aid, not a guarantee of employment. No finance advice. Not affiliated with any employer.

## License
MIT, see [LICENSE](LICENSE).
