@echo off
cd /d "%~dp0"
echo Starting Full-Auto Vision Engine via Desktop Monitor Capture (Read-Only mss)...
.venv\Scripts\python.exe feeder.py --mode screen --monitor 1 --server http://localhost:3080
pause
