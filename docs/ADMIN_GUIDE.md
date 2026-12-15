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

**Why it's needed:** the site is a free static website on GitHub Pages and has no server of its own. When you press Save & publish or Upload, the admin page writes the file (tasks, DPPs, users, greetings) straight into the repo, and GitHub needs your permission for that write. The token is that permission.

**Paste it once:** in **Settings → Save & test**. It is saved on that device and also kept in `config/app.json` as `users[admin].vault`, encrypted (AES-256-GCM, key from PBKDF2-SHA256 with 600k iterations) with your admin password. Every time you sign in as admin, on any phone or laptop, publishing unlocks by itself. The plain token is never in the repo, and students never need it. Because the vault is only as strong as the admin password, use a long admin password. To forget the token everywhere, clear the box and press Save. Changing the admin password in **Controls → Students** re-locks the vault with the new password.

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

## 3. Controls (tabs)
- **👥 Students:** tap a person to see everything about them:
  - name, nickname (`{nick}`), role and default theme,
  - the home-screen greeting (tick ready-made ones or add your own; several rotate daily, with a live preview),
  - whether they get every new paper automatically,
  - password, **Fresh start**, remove, and **View progress & live activity**.
  **+ Add user** creates a student or admin in one form.
- **💬 Messages:**
  - exam date, announcement and daily goals,
  - **Quotes** and **Cheering messages** as lists, 5 per page. Tap **+ {nick}** to insert the nickname; the 👀 line shows exactly how it reads for her,
  - all the other wording.
- **✅ Daily tasks:** add a day, then give it a title, a message, goals, papers and to-dos. A warning shows if a paper in the task isn't given to someone.
- **🛡️ Test rules** and **☁️ Cloud sync**.

Nothing goes live until you press **Save & publish**. The bar shows **● Unsaved changes** or **✓ All saved**. If the live settings changed meanwhile (an upload added a task, say), it asks before overwriting.

## 3b. Papers (who gets which DPP or exam)
**Admin → Papers** lists every DPP and exam, with search and filters. On each paper:
- **👥 Who gets it:** tick All students or specific people.
- **🙈 Hide / 👁 Show** it.
- **⋯ More:**
  - **Edit details** (title, date, minutes, opening time, instructions),
  - **Edit questions (JSON)** (opens it in Upload),
  - **Add to a day's task**,
  - **Delete**.
- **👁 Preview** opens it as she would see it.

The list shows 10 papers per page, sorted the way you pick (newest, oldest, title A–Z or subject). Use the side column to filter:
- by type, subject or hidden/visible,
- by day, with the 📅 calendar (days with papers are shaded and show a count; tap a day to see only its papers, tap again to clear).

Her DPPs and Exams pages use the same layout: a subject filter, a calendar, sorting and pages. The Dashboard and Controls → Students use a **student dropdown** to pick one person.

**New papers go to** sets who automatically gets every new paper. Untick someone to give them only what you assign. A student opening a link to a paper that isn't theirs sees "Not assigned to you".

## 3c. Out of syllabus (per question)
- **You:** Papers → ⋯ → **🚩 Out of syllabus questions**. Tick single questions, a whole chapter, or **Whole paper**, then **Done** and **Save & publish**.
  - Those questions still appear in the test, but they count for no one.
  - Marks are out of the questions that are left. For example, 2 of 15 marked means marks out of 52.
  - Tests already taken are re-marked automatically the next time her app loads. The Dashboard uses the new marks at once.
  - Marked questions leave her mistake bank.
- **Her flags come to you first.** She can flag a question during the test or later in Review. Her score does **not** change yet. See 3d.

## 3d. Review her flags
- **Dashboard → her name → 🚩 Flags to review** lists every question she flagged, with the question itself.
- **Approve:** the question leaves her marks and her score is re-counted. **Reject:** it keeps counting.
- Press **Save & publish**. She gets a notification with your decision.
- Her flags reach your own phone only with cloud sync (section 6) or her progress file.

## 3e. Exam rules and focus penalty (per paper)
In **Papers**, open a paper's menu and choose **🛡️ Exam rules**. Turn on **Focus tracker required** and she can't start that paper until the camera sees her face. You then set:
- **Speed-up while looking away:** the clock runs this much faster (for example 2×), with a warning on screen, until she looks back.
- **Allowed look-aways:** how many are forgiven before marks are cut.
- **Marks cut per look-away** after that.

How exams run:
- **Exams are time-bound.** If she starts late, the clock still ends with the exam window.
- **After the window closes** the same exam opens as 🔁 Practice, with full time, and is labelled that way everywhere.

## 3f. Messages, feedback and missed days
- **Message:** Controls → Students → her name → 💬. **Feedback on one test:** Dashboard → open the attempt → ✍️.
- She gets these in her 🔔 list, along with new DPPs and exams, plan changes, changes to her details, and your flag decisions.
- **Missed day:** a day with a task but no DPP turns red 😠 on her Home, with one of your missed-day messages until she does today's DPP. Edit the shared list in Controls → Messages, or write some just for her in Controls → Students.
- Phone pop-ups work while the app is open or in a background tab, not when it is fully closed.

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

## 6. Cloud sync: see her progress live (free, about 5 minutes, once)
**Why:** her answers are saved instantly on HER phone (the app works offline). Without sync, your Dashboard on your own phone has nothing to show. It still lists her and explains this.

**Setup** is guided in **Controls → ☁️ Cloud sync**:
1. **Copy the script**. Your admin key is already filled in; only a one-way hash of the password goes into it.
2. Open a new Google Sheet in your own Google account, then go to **Extensions → Apps Script**. Delete what is there, paste, and Save.
3. Go to **Deploy → New deployment → Web app**. Set *Execute as: Me* and *Who has access: Anyone*, then click Deploy and Allow. Copy the Web app URL into the box.
4. Press **Test connection**. You should see "Connected ✓".
5. Press **Save & publish**.

**How data then moves:**

| What | Where it is saved | How fast |
|---|---|---|
| Her answers, results, mistakes, streak | Her phone first (instant, works offline) | — |
| Each finished test, task tick, sign-in | The `events` tab of your Google Sheet (one row per event, as JSON) | about 1 second; it retries automatically if she was offline |
| Study time | Same sheet, latest total per day | every few seconds |
| Your Dashboard | Reads the sheet | refreshes itself every 15 seconds while open (● live) |
| Tasks, DPPs, users, greetings (`config/app.json`) | Your GitHub repo | on her phone within about 1–2 minutes of Save & publish |

The first time sync is on, her phone also uploads everything she did before, so nothing is lost. Her data goes only to your Google Sheet: nothing public, no third party. If you change the admin password, repeat steps 1–3 using **Manage deployments → Edit → New version**.

## 7. Passwords without the app
`node scripts/hash-password.mjs <id> <password> student "<Display Name>"` prints a user entry for `config/app.json`. Add `"nickname": "…"` to it if you want.

## 8. Honest limits
This is a free static website. The login keeps the app private in normal use, but the question files are public JSON in a public repo. Do not put anything secret in them.

## Dashboard, study log and study alarms

- **Dashboard** is per student, in tabs: **Overview** (today's task, what she studied today, score trend, time in app, subject accuracy), **Weak spots** (weakest topics/chapters and every question she got wrong, with her answer and the correct one), **Tests**, **Study log**, **Activity**. The 📝 buttons open Create with those topics already ticked.
- **Study log**: she ticks topics on Today (📖 Today's study → + Add topic, or her own custom topic) or ✓ in the Syllabus, then taps Submit. It shows under Study log; tap 📝 Make DPP to make a paper on it. In Controls → Daily tasks you can also add a "📖 Study topic" item.
- **Out of syllabus per topic**: in the Syllabus chapter page she can 🚩 one topic, not only the whole chapter.
- **Study alarms** (Controls → Students → pick her → ⏰ Study alarms): pick a ready-made line or write your own, then **🔔 Ring now** or **+ Daily alarm** (time + days). Save & publish. Her phone rings (sound, vibration, big pop-up with "I'm studying now" / "Snooze 10 min") while the app is open or in the background; if the app was closed, it rings when she opens it (up to 1 hour late). Ring now reaches her within about 2–3 minutes of publishing. Never during a test.

## Alarms when her app is closed (phone push)

The Google script now also sends push notifications. After updating it (Controls → Cloud sync → copy script → paste over the old one → Deploy → Manage deployments → ✏️ → Version: **New version** → Deploy, and **Allow** the new permissions), her phone gets study alarms, "Ring now" and your messages even when the app is closed.
- On her phone: open the site in **Chrome** (Vivo/other browsers may not support push), ⋮ → **Add to Home screen**, sign in, and tap **🔔 Allow notifications** on the Today page. She gets a "✅ Alarms are on" notification.
- The script checks every minute (it sets up its own timer). Daily alarms ring at the time you set (her time zone); Ring now and messages arrive about 1–2 minutes after you publish.

## Publishing is live in seconds

Her app reads papers and settings straight from the GitHub repo, so a new or edited paper, a task or a message shows within seconds of publishing (no more waiting for the site to rebuild). If GitHub is unreachable it falls back to the site copy.
When you upload a JSON, tap **✏️ Edit details** to change title, DPP/Exam, date, minutes, opening time, focus camera (Test rules / Required / Off) and ID before publishing.
