# Adding a daily DPP

## 1. Create the file

`data/dpps/<id>.json`. The id is lowercase letters, digits and dashes, and **must equal the file name**.
Suggested ids: `2026-12-16-phy-laws-of-motion`, `2026-12-17-bio-human-reproduction`.

```json
{
  "id": "2026-12-16-phy-laws-of-motion",
  "title": "Laws of Motion · Friction & Pulleys",
  "date": "2026-12-16",
  "subject": "Physics",
  "chapter": "Laws of Motion",
  "topic": "Friction · Connected bodies · Pseudo force",
  "durationMinutes": 15,
  "questions": [
    {
      "id": "q1",
      "subject": "Physics",
      "chapter": "Laws of Motion",
      "topic": "Static friction",
      "difficulty": "Easy",
      "question": "A block of mass $2\\,\\text{kg}$ rests on a rough floor ($\\mu_s = 0.4$, $g = 10\\,\\text{m s}^{-2}$). The minimum horizontal force needed to move it is:",
      "options": ["$4\\,\\text{N}$", "$8\\,\\text{N}$", "$20\\,\\text{N}$", "$0.8\\,\\text{N}$"],
      "correctIndex": 1,
      "explanation": "Limiting friction: $f = \\mu_s mg = 0.4 \\times 2 \\times 10 = 8\\,\\text{N}$.\nThe applied force must exceed this to start motion."
    }
  ]
}
```

| Field | Rules |
|---|---|
| `subject` (DPP) | `Physics`, `Chemistry`, `Biology` or `Mixed` |
| `subject` / `chapter` (question) | Chapter must match a name in `data/syllabus.json` (the validator warns if not) |
| `difficulty` | `Easy`, `Medium` or `Hard` |
| `options` | exactly 4, all different |
| `correctIndex` | 0–3 (0 = A). Spread answers across A–D. |
| `durationMinutes` | optional; default is 1.5 min per question (NEET pace is about 1 min) |

### Writing maths and chemistry

- Inline math: `$...$`. Display math: `$$...$$` on its own line, with no line breaks inside.
- In JSON every backslash is doubled: `\\frac{a}{b}`, `\\sqrt{3}`, `\\text{m s}^{-1}`.
- Chemical formulas use mhchem: `$\\ce{H2SO4}$`, `$\\ce{Fe^3+}$`, `$\\ce{A + B -> C}$`.
- Use `\n` for line breaks (step-by-step explanations, statement lists I/II/III).

## 2. Validate and build the index

```bash
node scripts/build-index.mjs
```

This fails with a clear message for broken JSON, a wrong option count, a bad `correctIndex`, unbalanced `$`, duplicate ids, and similar problems.

## 3. Publish

```bash
git add data && git commit -m "DPP: Laws of Motion (16 Dec)" && git push
```

GitHub Actions re-validates and deploys. The new DPP shows on her phone within about a minute (pull down to refresh).

## Content guidelines

- Follow the NMC NEET-UG syllabus (`data/syllabus.json`) and NCERT wording, especially for Biology.
- A good daily mix for 10–15 questions is roughly 30% Easy, 45% Medium, 25% Hard.
- Include NEET-style formats: assertion–reason, multi-statement ("how many are correct"), match-the-column, and graph or numerical reasoning.
- Explanations should show steps, name the concept, and point out the trap behind each tempting wrong option.
- Double-check every answer key. One wrong key does more harm than a missing question.

## Update (phase 2)
- The easiest way is **Admin → Create → Copy AI prompt → Upload → Publish**. No git needed.
- DPPs go in `data/dpps/`, exams in `data/exams/` (`"kind": "exam"`, `"availableFrom": "2026-12-20T09:00:00+05:30"`, optional `"instructions"`).
- The full schema and rules for AI generation are in `docs/AI_PROMPT.md`.
- Assign papers to days in `config/app.json → tasks` (or Admin → Controls → Daily tasks).
