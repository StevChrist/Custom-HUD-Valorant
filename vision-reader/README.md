# 3-in-1 Full-Auto Vision Engine (100% Vanguard-Safe)

Passive computer-vision engine that automatically detects and streams all **3 Valorant broadcast screens** in one process — zero manual mode switching, zero Riot API dependency, zero memory reading, and zero simulated input.

## 3 Automatic Modes (With Double-Check Verification)

1. **Full-Auto Agent Select (`/overlay/agent-pick`)**
   - Automatically reads Map Name (`PEARL`, `HAVEN`, `SUNSET`, etc.) and Center Countdown Timer (strictly clamped `0..60s`).
   - Matches all 10 hovered agents via official `killfeedPortrait` multi-scale matching + Role Icon recognition (`10/10` accuracy) with 2-frame debounce to prevent hover flicker.
   - Detects exact **Locked-In** status from the top green/red lock boxes + player name text color and triggers the OBS Lock-In animation once per lock.

2. **Live In-Game Buy Phase & Round Clock Sync (`/overlay/in-game`)**
   - Scans the top-center HUD strip (`MM:SS`, `ROUND XX`, `BUY PHASE` banner, and `SPIKE PLANTED` crimson pulse).
   - Synchronizes OBS Buy Phase (`0:30` / `0:45`), Combat (`1:40`), and Tactical Timeout / Match Pause (auto-freeze when clock stops) with 2-frame jump glitch filtering.

3. **Full-Auto TAB Scoreboard, Round History OCR & Auto-Archive (`/overlay/in-game` + `/overlay/after-match`)**
   - Auto-locates the `TAB` table from headers (`NAME`, `ULTIMATE`, `KDA`, `LOADOUT`, `CREDS`, `PING`) at any resolution (`720p`, `1080p`, `1440p`).
   - Extracts **10/10 Agents, 10/10 Weapons, 10/10 Shield (`50/25/0`), 10/10 Credits, 10/10 Ultimate (`READY` or `x/y`), 30/30 `K/D/A`, Alive/Dead state, Spike Carrier, and Team Side/Score**.
   - Extracts **Round History Win/Loss + Win Type (`elim`, `detonated`, `defused`, `time`)** from the TAB middle timeline (`R1..R24`) with **Score ↔ Timeline mathematical Double-Check (`[2x-OK]`)** and 2-frame noise rejection.
   - Automatically archives completed matches (`>= 13` by 2) to SQLite (`data/matches.db`) for the After Match overlay.

## Vanguard Safety
- **NEVER** reads `VALORANT-Win64-Shipping.exe`, process memory, Riot files, or DirectX hooks.
- Recommended launcher (`start-vision-vps.bat` / `start-vision-obs.bat`) reads strictly from **OBS Studio WebSocket v5 (`127.0.0.1:4455`)**.

## Quick Start
1. In OBS Studio, enable `Tools → WebSocket Server Settings → Enable WebSocket Server` (port `4455`).
2. Run `start-vision-obs.bat` for localhost, or use the pre-configured OCR Kit downloaded from `Settings → How To Install & Use OCR` in your dashboard.
3. Observe Valorant normally — Agent Select, Buy Phase Timer, TAB Scoreboard, Round History, and After Match stay synchronized automatically.
