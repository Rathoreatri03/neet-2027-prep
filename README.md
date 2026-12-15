# NEET 2027 · Daily DPP

A mobile-first, static web app for daily NEET practice (Physics, Chemistry and Biology). It runs on GitHub Pages with no backend.

**Live:** https://rathoreatri03.github.io/neet-2027-prep/

## Features

| | |
|---|---|
| **Today's DPP** | Daily sheet, streak tracker, week strip, and a countdown to NEET 2027 |
| **Timed test** | Wall-clock countdown, **per-question stopwatch**, NTA-style palette, bookmarks, swipe and keyboard navigation |
| **Exam integrity** | Switching app or tab, locking the phone, leaving full screen or reloading counts as an *exit*. She is warned each time ("Only 2 attempts left"). In strict mode the 3rd exit auto-submits. The screen stays awake during tests. |
| **Focus tracker** | Optional on-device eye and face tracking (MediaPipe) gives an attention score per test and per question. Looking down at rough work is allowed. Video never leaves the phone. |
| **Results** | +4/−1 score, accuracy, avg time per question, Easy/Medium/Hard and subject breakdown, time-per-question bars, smart insights, a motivational message with the streak, and a full review with explanations |
| **Chapter Vault** | Filter by subject, chapter, topic and difficulty. Build a custom revision set. Syllabus coverage map (NMC chapters). |
| **Mistake Bank** | Wrong, skipped and bookmarked questions are collected automatically. Re-practise them; getting one right moves it to *Mastered*. |
| **PDF** | Blank A4 worksheet with answer key and solutions, or an annotated solution sheet after a test |
| **Backup** | Export and import all progress as JSON (Settings) |

## Adding a new DPP

See **[docs/ADDING_DPPS.md](docs/ADDING_DPPS.md)**. In short:

1. Add `data/dpps/<id>.json`.
2. Run `node scripts/build-index.mjs`. This validates every DPP and rebuilds `data/index.json`.
3. Commit and push. GitHub Actions validates again and deploys.

## Run locally

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

(The camera only works on `localhost` or HTTPS.)

## Project layout

```
index.html              app shell (CSP, pinned CDNs with SRI)
css/app.css             styles (Tailwind Play CDN + custom CSS)
js/main.js              hash router
js/engine.js            test session, timers, scoring
js/proctor.js           exit detection, full screen, wake lock
js/attention.js         MediaPipe focus tracker
js/pdf.js               html2pdf export
js/store.js             localStorage persistence, streaks, mistake bank, backup
js/views/*.js           screens
data/index.json         generated manifest (do not edit by hand)
data/dpps/*.json        one file per DPP
data/syllabus.json      NMC chapter list used for validation and coverage
scripts/build-index.mjs validator and index builder
```

## Security and privacy notes

- A strict Content-Security-Policy is set: no inline scripts, no `eval`, scripts only from self, jsDelivr and the Tailwind CDN. KaTeX and html2pdf are pinned with Subresource Integrity hashes. (The Tailwind Play CDN doesn't send CORS headers, so it can't use SRI; it's pinned to v3.4.16.)
- Question text is inserted with `textContent` and rendered by KaTeX with `trust: false`, so data can't inject HTML. Imported backups are schema-checked.
- All progress stays in the browser's `localStorage`. Nothing is sent anywhere.
- The anti-cheat measures are deterrents, not a lockdown browser. Answers ship with the static JSON, as any static site must.

## Phase 2: sign-in, admin and personalisation
- **Sign in:** IDs and passwords live in `config/app.json`, stored as PBKDF2 hashes only. The student sees only her own data. The admin sees the **Dashboard / Create / Upload / Controls** pages.
- **Everything is config-driven** (`config/app.json`): daily tasks per date, goals, quotes, cheering messages (`{nick}` / `{name}` placeholders), announcement, home-screen wording, test rules and users. Edit it in **Admin → Controls**.
- **Create:** tick chapters or topics (up to the whole syllabus), then **Copy AI prompt** (see `docs/AI_PROMPT.md`) or **Shuffle from my question bank** → **Upload** → Publish, optionally assigning it to a day's task.
- **Exams:** `data/exams/*.json` with `"kind": "exam"` and `availableFrom` (locked until then).
- **Monitoring:** optional free cloud sync via Google Apps Script (`backend/apps-script.gs`), or a progress file she sends you.
- **Out of syllabus:** she can flag a question in a test (it is excluded from the score: max = (n − flagged) × 4) or a whole chapter in the Syllabus.

See **docs/ADMIN_GUIDE.md** for the full admin workflow.
