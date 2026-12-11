# Custom HUD Valorant — OBS Broadcast Suite

Real-time Valorant tournament broadcast overlay suite for **OBS Studio**, built with Next.js, TypeScript, Tailwind CSS, SQLite, and a Vanguard-safe passive OCR engine.

## Features

- **1 Master OBS Browser Source (`/overlay/live`)** — Switch between **Map Veto**, **Agent Pick**, **In-Game Buy**, **In-Game Live**, and **After Match** from one single `1920 × 1080` OBS link (no login required for OBS).
- **Control Panel (`/`)** — Setup teams/logos/sponsors, BO1/BO3/BO5 Map Veto, Agent Draft Pick, Live In-Game HUD & Round History Timeline, After Match Summary, Match History rollback, and Activity/Login logs.
- **Mobile & Tablet HUD Deck (`/hud`)** — Dedicated touch-friendly Stream Deck for phone/tablet to switch OBS scenes, trigger **Tactical Timeout**, **ACE**, and **Round Win (+1 score)** banners, and preview the live OBS output.
- **Passive Vision OCR (`vision-reader/`)** — Vanguard-safe OCR via OBS WebSocket that auto-syncs Agent Pick, Buy/Round timer, TAB Scoreboard, Round History win types (`elim` / `defused` / `detonated` / `time`), and Top-Right Killfeed without Riot API or memory reading.

## Main Routes

| Route | Purpose | Auth |
| :--- | :--- | :--- |
| `/` | Broadcast Control Panel (Laptop/Desktop) | Admin login |
| `/hud` | Mobile & Tablet HUD Stream Deck | Admin login |
| `/overlay/live` | Master OBS Browser Source (`1920 × 1080`) | Public |

## Quick Start

### 1. Configure Environment
Copy `.env.example` to `.env` and fill in your own credentials and random keys:

```bash
cp .env.example .env
```

### 2. Run Locally (Node.js 20+)
```bash
npm install
npm run dev
```
Open `http://localhost:3000` (or set `PORT=3080`).

### 3. Run with Docker
```bash
docker compose up -d --build
```
The app binds to `127.0.0.1:3006` by default (configurable via `BIND_HOST` in `.env`).

### 4. Vision OCR (Optional)
Download the pre-configured OCR Kit directly from **`Settings → How To Install & Use OCR`** inside the dashboard, or see [`vision-reader/README.md`](./vision-reader/README.md).
