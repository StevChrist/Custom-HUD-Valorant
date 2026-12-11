@echo off
cd /d "%~dp0"
echo Starting Full-Auto Vision Engine via OBS WebSocket (100%% Vanguard-Safe)...
echo Make sure OBS -> Tools -> WebSocket Server Settings is enabled (Port 4455).
echo Change --obs-source "VALORANT" below if your OBS source has a different name.
.venv\Scripts\python.exe feeder.py --mode obs-ws --obs-source "VALORANT" --obs-password "" --server http://localhost:3080
pause
