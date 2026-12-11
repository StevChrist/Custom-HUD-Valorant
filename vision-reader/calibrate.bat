@echo off
cd /d "%~dp0"
echo Capturing calibration frame...
.venv\Scripts\python.exe feeder.py --mode screen --monitor 1 --calibrate
if exist calibration-preview.png start calibration-preview.png
pause
