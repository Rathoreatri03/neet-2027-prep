# Admin guide (for the mentors)

Site: https://rathoreatri03.github.io/neet-2027-prep/. Sign in with the **admin** ID to get the admin pages.

Everything she sees comes from files you control:

| What | Where |
|---|---|
| Logins, nickname, daily tasks, goals, quotes, cheers, announcement, test rules, all home-screen wording | `config/app.json` (edit it in **Controls**) |
| DPPs | `data/dpps/<id>.json` (**Create** → **Upload**) |
| Tests / exams | `data/exams/<id>.json` (**Create** → **Upload**) |
| Syllabus (NCERT chapters and topics) | `data/syllabus.json` |

She can only change the theme, text size and animations, plus mark chapters or questions out of syllabus. She cannot change anything else.

## 1. One-time setup: GitHub token (lets the admin pages publish)
1. Go to GitHub → Settings → Developer settings → **Fine-grained tokens** → *Generate new token*.
2. Under Repository access, choose *Only select repositories* → `neet-2027-prep`.
3. Under Permissions, set **Contents → Read and write**. Generate the token and copy it.
4. In the app, open **Settings** (as admin) → paste it → **Save & test**.

The token stays only on that device. Do this once on each device you manage from.

## 2. Daily routine
1. **Create**: tick the chapters or topics (one topic, several chapters, or the whole syllabus). Pick DPP or Test and the number of questions.
   - **🤖 Copy AI prompt**: paste it into ChatGPT, Claude or Gemini. The prompt already contains the format, the rules, your topics and the list of questions you already have, so they are not repeated.
   - **🔀 Shuffle from my question bank**: builds a new DPP or test from questions already published. Good for revision tests and chapter, multi-chapter or full-syllabus mocks.
2. **Upload**: paste the AI's JSON (or choose the .json file). Check the preview and the answer key. Leave **"Also add to the daily task on <date>"** ticked → **Publish**. It goes live in about 1–2 minutes.
3. **Controls → Daily tasks**: change what she sees on any day, for example several DPPs, a test, or to-dos like "Read NCERT pages 10–20". Set per-day goals. The `default` day is used when a date has no plan. Save & publish.

You can make as many DPPs per topic as you like; just keep the id unique (for example `2026-12-16-phy-ch1-t1-b`).

## 2b. Assign a new exam (step by step, tested end to end)
1. **Create** → choose **🏆 Test / Exam**. Tick chapters: one chapter, several, or **☑ Whole syllabus**. You can tick single topics inside a chapter by opening it with ›.
2. Set **Questions** (e.g. 45 or 180), the **Date**, and **Opens at (IST)**. Optionally add a title and instructions.
3. Get the questions:
   - **🤖 Copy AI prompt** → paste it into the AI → copy its JSON → **Upload** → paste.
   - **🔀 Shuffle from my question bank** → goes straight to Upload, already filled in.
4. **Upload** checks everything and shows each question with its answer. Leave **"Also add to the daily task on <date>"** ticked → **Publish**.
5. She sees it in that day's task and under **Exams → Upcoming** with a countdown. It stays **locked** until the opening time, then unlocks on its own. When it's done, it is scored out of 4 × the number of questions (−1 per wrong answer, out-of-syllabus flags excluded) and appears on your Dashboard.

You don't need to ask her to reload. An open app picks up new tasks, DPPs and exams within about a minute, and immediately whenever she switches back to it.

## 3. Personal touches
In **Controls → Home screen**:
- **Announcement**, **quotes** and **cheering messages**. `{nick}` becomes her nickname (Radha) and `{name}` her full name (Dr. Sonali Gupta).
- **Daily goals**: study minutes and questions. These can be overridden per day in the task editor.
- **All wording** on her home screen (task badge, all-done message, no-task message).

In **Controls → Users**, **Edit** changes the display name, nickname and **default theme** (hers is `mint`; she can still pick another in Settings). **Reset password** changes a password and signs that person out everywhere. Her ID and password are managed only by you; she cannot change them.

**Fresh start** (students only) erases that person's attempts, Mistake Bank, streak, task ticks and study time on every device. After you **Save & publish**, it applies the next time the app opens, or within about a minute if it is already open. The Dashboard also ignores anything from before the reset. It cannot be undone.

**Test account:** the ID `test` (Test Student, nickname "Tester") is a separate student for trying things out. It sees the same daily tasks, DPPs and exams as she does, but its progress is stored apart from hers and never mixes with her data. Press **Fresh start** on it whenever you want to start your testing again. You can remove it with the bin icon when you no longer need it.

## 4. Test rules
In **Controls → Test rules**, set these separately for DPPs and for exams:
- screen-leave warnings
- forced fullscreen
- how many exits before the test is auto-submitted
- the focus camera (off, optional or required)

## 4b. What she sees
- **Today:** greeting with her nickname, your announcement, today's task (with goals) and a small progress card.
- **DPP:** search box, date chips (Today, Yesterday, recent days) plus a date picker, subject and status filters, grouped by day.
- **Exams:** Open / Upcoming (locked, with countdown and syllabus) / Done.
- **Syllabus:** every NCERT chapter and topic, PDFs, and "mark out of syllabus".
- **Mistakes:** everything she got wrong, to re-practise.
- **Settings:** theme, text size and animations only.

## 5. Monitoring (Dashboard)
The dashboard shows:
- study time (per day and in total) and time spent in tests
- scores, accuracy, streak and focus score
- screen exits, login history and today's task status
- weakest chapters, chapters she marked out of syllabus, and every attempt with full answers

Data can come from three places:
- **☁️ Cloud** (live, from anywhere): set up the sync below.
- **📄 Progress file**: she taps Settings → *Download my progress file* and sends it to you.
- **📱 This device**: only works if you use her phone.

## 6. Optional: live cloud sync (free, about 5 minutes)
1. Create a new Google Sheet, then go to **Extensions → Apps Script**. Delete the sample code and paste [`backend/apps-script.gs`](../backend/apps-script.gs).
2. In the app, go to **Controls → Cloud sync → Copy ADMIN_KEY_SHA256**. Paste the value into the script as `ADMIN_KEY_SHA256`. The admin password is the key, and only its hash goes into the script.
3. In Apps Script, go to **Deploy → New deployment → Web app**. Set *Execute as: Me* and *Who has access: Anyone*, then click Deploy and authorise.
4. Copy the `https://script.google.com/macros/s/…/exec` URL into **Controls → Cloud sync** → **Save & publish**.

After that her phone uploads every test, her study time and her logins automatically, and the Dashboard's ☁️ Cloud button shows them. If you change the admin password, update `ADMIN_KEY_SHA256`.

## 7. Passwords without the app
`node scripts/hash-password.mjs <id> <password> student "<Display Name>"` prints a user entry for `config/app.json`. Add `"nickname": "…"` to it if you want.

## 8. Honest limits
This is a free static website. The login keeps the app private in normal use, but the question files are public JSON in a public repo. Do not put anything secret in them.
