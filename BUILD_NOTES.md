# WearWith MVP — BUILD NOTES

Built 2026-12-06 (local only). HackTheFashion Global'26, Devpost deadline
2026-12-31 17:00 ET = 2027-01-01 06:00 Beijing. Public repo created
2026-12-07 (https://github.com/PLIOU240/wearwith); nothing submitted to Devpost yet.

## Run it

```sh
cd ~/workspace/devpost/hackthefashion/wearwith
npm start          # http://localhost:3100 (PORT env overrides)
npm test           # end-to-end test, uses exactly 1 Clothsy credit
```

## What works (verified end-to-end, 2026-12-06)

- **Server** (`server.js`, Node/Express): keys stay server-side. Reads
  `CLOTHSY_API_KEY` from `../.env` and `GEMINI_API_KEY` / `GEMINI_MODEL`
  from `../../twilio/calldesk/.env`. Keys are never logged or sent to the browser.
- **Uploads**: person photo (JPEG/PNG ≤ 4 MB), up to 8 closet staples with a
  scene tag (通勤/休闲/约会）, garment upload or server-side URL import.
  Images are held in memory only (gone on restart).
- **Matrix** (`POST /api/matrix`): 1 Clothsy try-on per request
  (`tryons.run`, own `idempotencyKey` per request, consent: true), then
  Gemini vision scoring (garment + staples as inline images, strict-JSON
  prompt). Returns: try-on result URL, compatibility score 0–100, CPW,
  per-look scores/notes, occasions unlocked, high-idle risk flag.
- **Verified test run** (`npm test`, try-on `1849b2ee-42db-4c10-8964-12e7dd657da5`,
  23.7 s): score **75/100**, CPW **¥3.32** (price ¥299, 45 wears/year × 2-year
  horizon), looks 85 / 80 / 40 (the red-dress pairing correctly scored low
  with a sensible "风格冲突" note). Result image eyeballed — jacket rendered
  cleanly on the model, pose/background preserved. Saved as `test-result.jpg`.
- **Frontend** (`public/`): 3-step flow (photo → closet → garment), matrix
  display with 3 look cards, comparison board for 2 garments (winner
  highlighted by score), "一键加载演示数据" seed button, live credit badge.
- **Error handling**: `PERSON_PHOTO_REJECTED` → 422 with plain-language
  guidance (no credit charged); `GARMENT_REJECTED` → 422; 402 on
  insufficient credits. Gemini failure degrades gracefully (score null +
  `scoring: "unavailable"`, try-on result still returned).
- **Credits**: 99 → **98** after the single test call (1 credit, as budgeted).

## Design decision worth knowing

The Clothsy API accepts **one garment per try-on call**, so a "3-look matrix"
cannot be 3 different rendered outfits from one candidate. The MVP runs
**one** try-on per matrix and reuses the result image across the 3 look
cards; the looks differ by the paired closet staple + scene + per-look
Gemini score/note. This is the honest, credit-frugal interpretation — and
it is what the demo video script should show (matrix = pairing intelligence,
not 3 renders). If the API later supports multi-garment input, wire it in
`server.js` `/api/matrix` (looks already have a per-staple slot).

## What's stubbed / needs real data

- **好友投票卡**: renders a poll card UI with a placeholder link
  (`/poll/...`); a real shareable vote page needs a deployed backend + a
  vote store. Do not demo it as working.
- **CPW horizon**: price / (wears-per-year × 2 years). The 2-year horizon is
  an assumption; Gemini's wears-per-year is a model estimate, not measured.
- **Closet auto-tagging**: staples get a scene tag from the user (or a
  round-robin default). No auto-detection of category/color/style yet —
  Gemini sees the images only at scoring time.
- **No persistence**: uploads + results live in server memory; restart wipes
  them. Result image URLs expire after 24 h (Clothsy-side).
- **No auth / rate limiting**: local demo only. Do not expose publicly as-is.
- **Garment URL import**: fetches any public image URL server-side (SSRF
  surface if ever deployed — restrict to an allowlist before any public use).

## Public repo (2026-12-07)

- Repo: https://github.com/PLIOU240/wearwith (public, MIT). README.md is
  Gemini's draft (from the shared doc), adapted with the real clone URL and
  a Screenshots section. LICENSE is standard MIT.
- **Demo photos** live in `demo/` (`shopper.jpg` — AI-generated model photo,
  safe to include — and `garment.jpg`). `/api/demo` reads `./demo/` first and
  falls back to `../` (local dev layout). `test-e2e.mjs` does the same.
  `shopper-original.jpg` is NOT in the repo.
- **Env loading**: `server.js` reads `./.env` first, then `../.env`, then
  `../../twilio/calldesk/.env`. Public-repo setup is `cp .env.example .env`.
  `.env` and `node_modules/` are gitignored; no keys are committed.
- **Screenshots**: `docs/screenshots/02-matrix-result.jpg` is the verified
  try-on result (`test-result.jpg`). Workflow / comparison-board / error
  screenshots will be added after the demo video is recorded.

## Exact next steps

1. **Demo video** (1–3 min, per CONCEPT.md script): run the app locally,
   use 演示数据， record the matrix + comparison board; voiceover per script.
2. ~~**README.md** for the future public repo~~ — done 2026-12-07 (Gemini's draft, adapted).
3. ~~**GitHub repo** (public, MIT licence)~~ — done 2026-12-07.
4. **Before submitting on Devpost**: fresh screenshots, YouTube demo video
   link, testing-access note (local run instructions), description from
   CONCEPT.md §4. Submission deadline 2026-12-31 17:00 ET.
5. Optional polish (only if time): persist uploads to disk, auto-tag staples
   (category/color via Gemini at upload), real poll backend, composite
   flat-lay garment images to render staple pairings in the try-on itself.
