# WearWith

A closet-aware virtual try-on & purchase decision copilot built for HackTheFashion Global'26.

Most virtual try-on apps stop at showing how a single garment looks on you. WearWith goes a step further: it pairs a single, credit-efficient Clothsy API try-on with Gemini 2.0 Flash visual pairing intelligence to answer the question that actually drives returns — "Does this item work with the clothes I already own?"

## Why WearWith?

- **Solves the "Orphan Garment" Problem:** Many online fashion returns happen not because of sizing, but because a piece clashes with the buyer's existing wardrobe.
- **Decision Metrics, Not Just a Filter:** Computes a 0–100 Closet Compatibility Score, per-outfit critiques across occasions (Work / Casual / Date), unlocked occasions count, high-idle-risk flags, and an estimated Cost-Per-Wear (CPW).
- **Credit-Efficient by Design:** Runs 1 Clothsy try-on per candidate item (with `idempotencyKey` and `consent: true`) and pairs that on-body preview with multi-outfit Gemini scoring — avoiding unnecessary API burn while delivering multi-look styling insights.

## Features Implemented

- **3-Step Guided Workflow:** Upload a full-body photo (JPEG/PNG ≤ 4MB) → add up to 8 closet staples with occasion tags → upload or import a candidate item via image URL (`POST /api/import-url`).
- **One-Click Demo Mode (`POST /api/demo`):** Preloads sample person, closet, and candidate data for instant evaluation.
- **Try-On & Pairing Matrix (`POST /api/matrix`):** Combines Clothsy virtual try-on (clothsy-ai v0.1.1) with structured JSON scoring from Gemini 2.0 Flash.
- **Side-by-Side Comparison Board:** Compares two candidate items and highlights the higher-compatibility winner.
- **Live Credit Counter & Resilient Error Handling:** Displays real-time Clothsy credits (`GET /api/credits`); handles `PERSON_PHOTO_REJECTED` / `GARMENT_REJECTED` (422, zero credits deducted) and insufficient credits (402); gracefully degrades (`scoring: "unavailable"`) if Gemini scoring fails so try-on results still render.

## Verified End-to-End Test Result

In our `npm test` benchmark (try-on ID `1849b2ee`, 23.7s end-to-end) evaluating a ¥299 brown bomber jacket against a 3-piece wardrobe:

- **Clothsy Render:** Clean garment transfer preserving subject pose and background.
- **Closet Compatibility Score:** 75 / 100
- **Estimated CPW:** ¥3.32 (¥299 ÷ 45 estimated wears/year ÷ 2-year assumed lifespan)
- **Per-Outfit Scores:** 85 / 80 / 40 (correctly flagging a style clash with a red dress).

## Screenshots

Clothsy try-on result from the verified end-to-end test (brown bomber jacket, 75/100 compatibility):

![WearWith try-on matrix result — brown bomber jacket, 75/100 compatibility score, CPW ¥3.32](docs/screenshots/02-matrix-result.jpg)

More screenshots (3-step workflow, comparison board, 422 error handling) will be added after the demo video is recorded.

## Tech Stack

- **Backend:** Node.js (ESM), Express 5.1.0 (`server.js`), Multer 2.0.2
- **Frontend:** Zero-framework Vanilla HTML/CSS/JS (`public/`) with a minimalist monochrome UI
- **Virtual Try-On:** clothsy-ai SDK 0.1.1 (`tryons.run`)
- **Visual Scoring:** Gemini API REST (gemini-2.0-flash, configurable via `GEMINI_MODEL`)

## API Endpoints

- `GET /api/health` — Server health check
- `GET /api/credits` — Live remaining Clothsy credits
- `GET /api/image/:id` — Serve in-memory uploaded images
- `POST /api/upload` — Upload person photo, closet staples, or candidate garment
- `POST /api/import-url` — Fetch a public candidate garment image URL server-side
- `POST /api/demo` — Load built-in demo dataset
- `POST /api/matrix` — Run Clothsy try-on + Gemini compatibility matrix

## Quick Start

### 1. Clone & Install

```sh
git clone https://github.com/PLIOU240/wearwith.git
cd wearwith
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your server-side keys (keys are never exposed to the client):

```sh
cp .env.example .env
```

Required variables:

- `CLOTHSY_API_KEY` — Your Clothsy API key
- `GEMINI_API_KEY` — Your Google Gemini API key
- `GEMINI_MODEL` — Optional (defaults to gemini-2.0-flash)
- `PORT` — Optional (defaults to 3100)

> Note for local development: if running inside a monorepo where `.env` files live in parent directories, `server.js` reads `./.env` first and falls back to `../.env` and `../../twilio/calldesk/.env`.

### 3. Run Locally

```sh
npm start
```

Open http://localhost:3100 in your browser.

## Known Limitations & Honest Trade-offs

This is a local hackathon prototype built with explicit engineering boundaries:

- **1 Try-On + 3 Pairing Cards:** Because Clothsy accepts one garment per call, `POST /api/matrix` runs one try-on render and reuses that image across the 3 occasion pairing cards while Gemini scores each outfit combination individually.
- **In-Memory Storage Only:** Uploaded images and results live in server RAM and clear on restart; Clothsy result URLs expire after 24 hours.
- **Manual Occasion Tagging:** Closet items are tagged by the user (Work/Casual/Date); Gemini analyzes item visuals at scoring time.
- **Estimated CPW:** Calculated as price / (estimated_wears_per_year × 2 years), where wear frequency is model-estimated and 2 years is a baseline assumption.
- **UI-Only Poll Card:** The shareable friend poll UI uses a placeholder link (`/poll/...`) with no backend yet.
- **Local Demo Scope:** No user authentication, rate limiting, or URL-import SSRF allowlist yet — intended for local demo use only.

## Roadmap

- Persistent storage (SQLite / object storage) for closets and try-on history
- Automatic garment attribute tagging (category, color, silhouette) on upload
- Live backend for shareable friend polls
- Multi-garment outfit compositing
- Production hardening (auth, rate limiting, SSRF domain allowlist for URL import)

## License

MIT
