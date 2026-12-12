# Niche Guest-Post & GBOB Outreach Finder

Lightweight, mobile-friendly local web app for discovering, verifying, qualifying, and exporting niche guest-post and GBOB outreach targets — built with zero external runtime dependencies.

## Features

- **Target Niche & Keyword Controls**: Preset niches (`AI Tools & Workflows`, `B2B SaaS`, `Mechanical Engineering & CAD`), editable keyword phrase chips (`write for us`, `guest post guidelines`, `contribute`), and configurable discovery passes.
- **Filterable Outreach Table**: Search across domains, guidelines, contacts, and URLs; filter by niche or status (`New` / `Qualified` / `Exported`); copy public editorial emails/forms in one click; persist status updates directly to `leads.json`.
- **One-Click Qualified CSV Export**: Downloads an RFC-4180-formatted outreach CSV (`gbob-qualified-leads-YYYY-MM-DD.csv`) with an optional toggle to auto-mark exported leads.
- **Autonomous Discovery & Verification Pipeline**: Live HTTP verification and browser-verified research pool (`research/verified-pool.json`) via `scripts/discover.mjs`.

## Quick Start

Requires Node.js 18+.

```bash
npm start
```

Open `http://localhost:4173` in your browser (override the port with `PORT=3000 npm start`).

### Run Discovery from CLI

```bash
node scripts/discover.mjs --niche "AI Tools & Workflows" --limit 5
```

## Project Structure

- `server.js` — Zero-dependency HTTP server & REST API (`GET /leads.json`, `GET/POST /api/leads`, `PATCH/DELETE /api/leads/:id`, `POST /api/discover`, `GET /api/health`)
- `public/` — Frontend HTML, Vanilla CSS, and ES JS (`index.html`, `styles.css`, `app.js`)
- `scripts/discover.mjs` — Candidate verification & `leads.json` upsert runner
- `leads.json` — Local lead store automatically loaded and updated by the dashboard
- `research/` — Parallel browser-verified candidate pool and worker outputs
