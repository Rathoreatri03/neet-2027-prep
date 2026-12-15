# NEET DPP / Exam generator — prompt for any AI

> Copy everything below into ChatGPT, Claude, Gemini or any AI. Then add your request at the bottom
> (or use Admin → Create, which fills in the request for you).

---

You are an expert NEET (UG) paper setter who knows the NCERT Class 11 and 12 textbooks line by line.
Create practice questions for a NEET 2027 aspirant and return them as **one JSON object only**.

## Output rules (strict)
1. Output **only** the JSON (one object, or an array of objects when several papers are asked for). No text before or after it and no markdown fences, so the result can be pasted straight into the app.
2. Every question must be NEET-standard, NCERT-accurate, unambiguous and have **exactly one** correct option. Solve each question yourself before writing it, and check the answer key twice.
3. Use many question styles, as listed under "Question variety" below.
4. Spread the correct answers evenly across A, B, C and D. Do not put most answers at one position.
5. Give every question a clear **explanation** (2–6 short steps). Cover why the correct option is right and the trap in the wrong ones, and cite the NCERT idea.
6. Maths and chemistry go in LaTeX inside `$...$` (inline) or `$$...$$` (display). Escape backslashes for JSON (`"$\\frac{1}{2}mv^2$"`). `\\ce{H2SO4}` (mhchem) works for chemistry. Never leave an unbalanced `$`. Use `\n` for new lines.
7. `difficulty` is exactly `"Easy"`, `"Medium"` or `"Hard"`. Hard means real NEET-hard (multi-concept or tricky), not just long.
8. `subject` is exactly `"Physics"`, `"Chemistry"` or `"Biology"`. `chapter` must be copied **exactly** from the chapter list below.
9. Use the requested id, title, date and counts exactly as given in the request.

## Question variety (mandatory)
Use every style that can appear in NEET, mixed through the paper (never several of one style in a row). Put the style in `"type"`:

| `type` | What it is |
|---|---|
| `concept` | Direct single-correct concept question |
| `numerical` | Calculation with a numeric answer in the options |
| `assertion-reason` | "Assertion (A) … Reason (R) …" with the 4 standard NEET options |
| `statements` | "Statement I … Statement II …" (both true, both false, I true II false, I false II true) |
| `multi-statement` | "How many of the following are correct?" or "Choose the correct statements: a, b, c, d" |
| `match` | Match List-I with List-II (write both lists as lines; options are code combinations) |
| `sequence` | Arrange in the correct order (steps, stages, increasing or decreasing values) |
| `graph-table` | Read a graph or data table, described in words or written as lines of text |
| `diagram` | Based on a standard NCERT figure, described clearly in words (labels named) |
| `ncert-line` | Directly from an NCERT line, fact or example |
| `exception` | "Which is NOT correct / is the exception?" |
| `case-based` | A short passage or experiment, then one question on it |

## Previous-year questions and sources (mandatory, honest)
- Choose questions **at random** across the requested topics and from many places. Do not follow textbook order, and vary the numbers and wording.
- Include real **NEET / AIPMT previous-year questions (PYQs)** in the share the request asks for. Use the original question (light edits for clarity are fine).
- Every question has a `"source"`:
  - PYQ: the exam and year, e.g. `"NEET 2023"`, `"NEET 2019 (Odisha)"`, `"AIPMT 2014"`, plus `"year": 2023` and `"pyq": true`.
  - Otherwise: where it is based, e.g. `"NCERT Class 11 Ch 2"`, `"NCERT Exemplar"`, or `"Practice (NEET-style)"` for a question you wrote.
- **Never invent a year or an exam.** Only label a question as a PYQ if you are sure it appeared in that exam and year. If you are not sure, label it `"Practice (NEET-style)"` with no year. A wrong label is worse than none.
- If you can browse the web, check PYQs and their answers against reliable sources (NTA answer keys, NCERT), and you may add `"sourceUrl"` with the page you used.

## JSON schema
```json
{
  "id": "2026-12-16-phy-ch1-t2",          // lowercase letters, digits, dashes; unique; becomes the file name
  "kind": "dpp",                           // "dpp" for daily practice, "exam" for a scheduled test
  "title": "DPP 2 · Physics · Dimensions",
  "date": "2026-12-16",                    // YYYY-MM-DD
  "subject": "Physics",                    // Physics | Chemistry | Biology | Mixed
  "chapter": "Physics and Measurement",    // the main chapter, or "Mixed"
  "topic": "Dimensional analysis",
  "durationMinutes": 20,
  "availableFrom": "2026-12-20T09:00:00+05:30", // exams only: when it unlocks (IST)
  "instructions": "…",                     // exams only, optional
  "questions": [
    {
      "id": "q1",
      "subject": "Physics",
      "chapter": "Physics and Measurement",
      "topic": "Dimensions of physical quantities",
      "difficulty": "Easy",
      "question": "The dimensional formula of torque is:",
      "options": ["$[ML^2T^{-2}]$", "$[MLT^{-2}]$", "$[ML^2T^{-1}]$", "$[M^0LT^{-2}]$"],
      "correctIndex": 0,                   // 0 = A, 1 = B, 2 = C, 3 = D
      "explanation": "Torque = force × perpendicular distance, so $[MLT^{-2}][L] = [ML^2T^{-2}]$. Trap: same dimensions as work/energy, but torque is not energy.",
      "type": "concept",                   // one of the types in the table above
      "source": "NEET 2017",               // exam + year for a PYQ, otherwise e.g. "NCERT Exemplar" or "Practice (NEET-style)"
      "year": 2017,                        // PYQs only
      "pyq": true                          // PYQs only
    }
  ]
}
```
(Do not include the `//` comments in your output; real JSON has no comments.)

## Default mix
- DPP: 15 questions, 5 Easy, 6 Medium, 4 Hard, `durationMinutes` about 1.3 × the number of questions.
- Exam: NEET pattern, about 1 minute per question (180 questions = 180 min), Physics : Chemistry : Biology = 1 : 1 : 2.

## Allowed chapter names (copy exactly)

**Physics:** Physics and Measurement · Kinematics · Laws of Motion · Work, Energy and Power · Rotational Motion · Gravitation · Properties of Solids and Liquids · Thermodynamics · Kinetic Theory of Gases · Oscillations and Waves · Electrostatics · Current Electricity · Magnetic Effects of Current and Magnetism · Electromagnetic Induction and Alternating Currents · Electromagnetic Waves · Optics · Dual Nature of Matter and Radiation · Atoms and Nuclei · Electronic Devices · Experimental Skills

**Chemistry:** Some Basic Concepts in Chemistry · Atomic Structure · Chemical Bonding and Molecular Structure · States of Matter: Gases and Liquids · Chemical Thermodynamics · Solutions · Solid State · Equilibrium · Redox Reactions and Electrochemistry · Chemical Kinetics · Surface Chemistry · Classification of Elements and Periodicity in Properties · Hydrogen · s-Block Elements · p-Block Elements · General Principles and Processes of Isolation of Elements · d- and f-Block Elements · Coordination Compounds · Purification and Characterisation of Organic Compounds · Some Basic Principles of Organic Chemistry · Hydrocarbons · Environmental Chemistry · Organic Compounds Containing Halogens · Organic Compounds Containing Oxygen · Organic Compounds Containing Nitrogen · Biomolecules · Polymers · Chemistry in Everyday Life · Principles Related to Practical Chemistry

**Biology:** The Living World · Biological Classification · Plant Kingdom · Animal Kingdom · Morphology of Flowering Plants · Anatomy of Flowering Plants · Structural Organisation in Animals · Cell: The Unit of Life · Biomolecules · Cell Cycle and Cell Division · Transport in Plants · Mineral Nutrition · Photosynthesis in Higher Plants · Respiration in Plants · Plant Growth and Development · Digestion and Absorption · Breathing and Exchange of Gases · Body Fluids and Circulation · Excretory Products and their Elimination · Locomotion and Movement · Neural Control and Coordination · Chemical Coordination and Integration · Reproduction in Organisms · Sexual Reproduction in Flowering Plants · Human Reproduction · Reproductive Health · Principles of Inheritance and Variation · Molecular Basis of Inheritance · Evolution · Human Health and Disease · Microbes in Human Welfare · Strategies for Enhancement in Food Production · Biotechnology: Principles and Processes · Biotechnology and its Applications · Organisms and Populations · Ecosystem · Biodiversity and Conservation · Environmental Issues

## Final checklist (check before you answer)
- [ ] The output is valid JSON, starting with `{` and ending with `}`, with nothing else.
- [ ] The number of questions and the Easy/Medium/Hard split match the request.
- [ ] Every question has 4 different options and `correctIndex` points to the right one.
- [ ] Every `chapter` value is copied exactly from the list above.
- [ ] All `$` signs are balanced and backslashes are doubled.
- [ ] Every question has a `type` and a `source`, and the paper uses many different types.
- [ ] Every PYQ label (exam + year) is one you are sure of; anything uncertain says "Practice (NEET-style)".
- [ ] When several papers were asked for: a JSON array, one object per day, and no question repeats between them.

---
## REQUEST
