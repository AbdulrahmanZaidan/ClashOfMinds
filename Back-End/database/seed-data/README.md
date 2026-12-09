# Seed data — categories & questions

Every `<slug>.json` file here is one category with at least 36 questions
(12 × 200, 12 × 400, 12 × 600). `_manifest.json` lists the sections and the
100 categories. `npm run seed` loads everything into MySQL (idempotent).

## File format

```json
{
  "slug": "world-capitals",
  "section": "geography",
  "name_ar": "عواصم العالم",
  "name_en": "World Capitals",
  "description_ar": "جملة قصيرة تصف الفئة",
  "description_en": "One short sentence describing the category",
  "image_wiki": "World map",
  "questions": [
    {
      "points": 200,
      "q_ar": "ما هي عاصمة اليابان؟",
      "q_en": "What is the capital of Japan?",
      "a_ar": "طوكيو",
      "a_en": "Tokyo",
      "q_img": "File:Flag of Japan.svg",
      "a_img": "Tokyo"
    }
  ]
}
```

`image`, `q_image` and `a_image` are **generated** by
`node database/tools/resolve-images.js <slug>` — never write them by hand.

## Difficulty

| Points | Level | Who should get it right |
|---|---|---|
| 200 | Easy | Most casual players / anyone who watched or follows the topic a little |
| 400 | Hard | Real fans / people with good knowledge of the topic |
| 600 | Very hard | Experts and hardcore fans — still a fair, verifiable fact |

## Question rules

- One clear, unambiguous, **verifiable** answer. No opinions, no "best", no trick wording.
- Short answers (ideally 1–4 words, a name / place / number / year) so a host can judge them out loud.
- No multiple choice, no "which of the following".
- Avoid facts that change over time ("current champion", "latest model", "who is the president now").
  If a fact depends on time, anchor it ("Who won the 2014 World Cup?").
- The question text must not contain or hint the answer.
- No duplicates inside a category (also no near-duplicates asking the same fact).
- Arabic: correct Modern Standard Arabic, common Arabic spelling of names (e.g. "ليونيل ميسي").
  English: natural and correct. Both must ask exactly the same thing and have the same answer.
- Questions within a tier should cover different sub-topics, not 12 variations of one idea.

## Image rules

- `q_img` (shown with the question) must show **what the question is about, never the answer**.
  Good: flag of Japan for "capital of Japan?", the Premier League logo, a stadium, the series' logo,
  a country's map. Bad: the answer's own article, or an article whose lead image shows the answer.
- `a_img` (shown with the answer) must **depict the answer** (the person, place, object, team…).
  For numeric/year answers use the related event or thing.
- Values are exact **English Wikipedia article titles** (`"Eiffel Tower"`), or a file title
  (`"File:Flag of Japan.svg"`, `"File:Japan (orthographic projection).svg"`), or `"@category"`
  for `q_img` only (reuses the category cover; use at most ~6 times per category).
- For "whose flag / which country's shape is this?" the flag/map **is** the puzzle, so it goes in
  `q_img`, and the answer image is something else that depicts the country (e.g. its capital, a
  landmark, or the orthographic map).
- `q_img` and `a_img` must be different pictures.

## Workflow

```bash
cd Back-End
node database/tools/resolve-images.js <slug>   # validate + resolve images, exit 1 on errors
node database/tools/resolve-images.js          # all files
npm run seed                                   # insert into the database
```

## Image sources

`q_img` / `a_img` may also be a direct image URL (`https://...`) or a path served by the front-end
(`/q/<slug>/<file>.jpg`, files in `Front-End/public/q/<slug>/`). These are used as-is.

## "ولا كلمة" (charades) categories

Files with `"type": "charades"` (section `wala`) are built by `database/charades/build.js` from
`database/charades/words.json`:

- the **word card** (answer image) is saved to `Front-End/public/wala/<slug>/<points>-<n>.jpg`;
- the **question card** is the instructions template with a QR code that opens the word card on the
  live site (`SITE_URL`, default `https://www.clashofminds.net`), saved as `q-<points>-<n>.jpg`.

Only one player of the team scans the QR code, sees the word and acts it out without speaking; the
in-game timer (30 / 45 / 60 s) starts with the "ابدأ" button. To add words: edit `words.json`, then
from `Back-End` run `npm i --no-save sharp qrcode jsqr && node database/charades/build.js`
(the script verifies that every QR code decodes to the right link) and `npm run seed -- --sync`.
The QR codes only work once the front-end with `public/wala` is deployed to `SITE_URL`.
