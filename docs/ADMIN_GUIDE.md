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

## 3. Personal touches
In **Controls → Home screen**:
- **Announcement**, **quotes** and **cheering messages**. `{nick}` becomes her nickname (Radha) and `{name}` her full name (Dr. Sonali Gupta).
- **Daily goals**: study minutes and questions. These can be overridden per day in the task editor.
- **All wording** on her home screen (task badge, all-done message, no-task message).

In **Controls → Users**, use **Edit** to change the display name or nickname, and **Reset password** to change her password. Her ID and password are managed only by you; she cannot change them.

## 4. Test rules
In **Controls → Test rules**, set these separately for DPPs and for exams:
- screen-leave warnings
- forced fullscreen
- how many exits before the test is auto-submitted
- the focus camera (off, optional or required)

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
