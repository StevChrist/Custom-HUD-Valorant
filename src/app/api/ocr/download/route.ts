import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth";
import { logActivity } from "@/lib/db";
import { getActorFromRequest, getClientIp } from "@/lib/request-meta";
import {
  resolvePublicOrigin,
  resolveVisionReaderDir,
  sanitizeBatchValue,
} from "@/lib/ocr-kit";
import { buildZipArchive, type ZipEntryInput } from "@/lib/zip";

export const dynamic = "force-dynamic";

function toCRLF(text: string): string {
  return text.replace(/\r?\n/g, "\r\n");
}

function buildInstallBat(): string {
  return toCRLF(`@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Valorant Vision OCR - Step 1: One-Time Installer

echo ============================================================================
echo   VALORANT OBS SUITE - 3-in-1 Vision OCR Installer (100%% Vanguard-Safe)
echo ============================================================================
echo.

set "PY_CMD="
for %%V in (3.12 3.11 3.13 3.10) do (
  if not defined PY_CMD (
    py -%%V -c "import sys; raise SystemExit(0 if (3,10)<=sys.version_info<(3,14) else 1)" >nul 2>&1
    if !errorlevel!==0 set "PY_CMD=py -%%V"
  )
)

if not defined PY_CMD (
  python -c "import sys; raise SystemExit(0 if (3,10)<=sys.version_info<(3,14) else 1)" >nul 2>&1
  if !errorlevel!==0 set "PY_CMD=python"
)

if not defined PY_CMD (
  echo [!] Python 3.11 or 3.12 was NOT found on this PC.
  echo.
  echo How to install Python in 1 minute:
  echo   1. Download Python 3.12 from https://www.python.org/downloads/
  echo   2. IMPORTANT: Check the box "Add python.exe to PATH" at the bottom!
  echo   3. Finish installation, then double-click 1-INSTALL-OCR.bat again.
  echo.
  set /p OPEN_DL="Open python.org download page in browser now? (Y/N): "
  if /I "!OPEN_DL!"=="Y" start https://www.python.org/downloads/
  pause
  exit /b 1
)

echo [1/3] Found Python: !PY_CMD!
if not exist ".venv\\Scripts\\python.exe" (
  echo [2/3] Creating isolated Python virtual environment (.venv)...
  !PY_CMD! -m venv .venv
  if errorlevel 1 (
    echo [ERROR] Failed to create .venv. Please reinstall Python 3.12 with pip enabled.
    pause
    exit /b 1
  )
) else (
  echo [2/3] Existing .venv found - updating packages...
)

echo [3/3] Installing OCR dependencies (OpenCV, RapidOCR, OBS WebSocket)...
echo       This takes 1-2 minutes on first install. Please wait...
echo.
".venv\\Scripts\\python.exe" -m pip install --upgrade pip --quiet
".venv\\Scripts\\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo.
  echo [ERROR] Package installation failed. Check your internet connection and retry.
  pause
  exit /b 1
)

".venv\\Scripts\\python.exe" -c "import cv2, requests, websocket, rapidocr_onnxruntime; print('[OK] All OCR modules verified!')"
if errorlevel 1 (
  echo [ERROR] Verification failed. Try reinstalling Python 3.12 (64-bit).
  pause
  exit /b 1
)

echo.
echo ============================================================================
echo   INSTALL COMPLETE!
echo   Next: Open OBS Studio, enable Tools -^> WebSocket Server Settings (Port 4455),
echo         then double-click 2-START-OCR.bat to connect live!
echo ============================================================================
echo.
pause
`);
}

function buildStartObsBat(params: {
  serverUrl: string;
  accessKey: string;
  obsSource: string;
  obsPort: number;
  obsPassword: string;
}): string {
  const safeServer = sanitizeBatchValue(params.serverUrl, 200);
  const safeKey = sanitizeBatchValue(params.accessKey, 160);
  const safeSource = sanitizeBatchValue(params.obsSource || "VALORANT", 80);
  const safePass = sanitizeBatchValue(params.obsPassword || "", 120);
  const safePort = Math.max(1, Math.min(65535, Math.trunc(params.obsPort || 4455)));

  return toCRLF(`@echo off
cd /d "%~dp0"
title Valorant Vision OCR - Live OBS WebSocket Feeder

REM ============================================================================
REM  Pre-configured connection settings (edit here anytime if needed)
REM ============================================================================
set "SERVER_URL=${safeServer}"
set "ACCESS_KEY=${safeKey}"
set "OBS_SOURCE=${safeSource}"
set "OBS_PORT=${safePort}"
set "OBS_PASSWORD=${safePass}"

if not exist ".venv\\Scripts\\python.exe" (
  echo [!] OCR dependencies are not installed yet.
  echo     Please double-click 1-INSTALL-OCR.bat first!
  echo.
  pause
  exit /b 1
)

echo ============================================================================
echo   3-in-1 Full-Auto Vision OCR -^> %SERVER_URL%
echo   Mode      : OBS Studio WebSocket v5 (100%% Vanguard-Safe)
echo   OBS Source: %OBS_SOURCE% (127.0.0.1:%OBS_PORT%)
echo ============================================================================
echo.
echo Make sure OBS Studio is open with:
echo   1. Tools -^> WebSocket Server Settings -^> Enable WebSocket Server (Port %OBS_PORT%)
echo   2. Your Valorant capture source named "%OBS_SOURCE%"
echo.
echo First run downloads agent/weapon templates (~5-10s). Keep this window open!
echo.

".venv\\Scripts\\python.exe" feeder.py --mode obs-ws --obs-port %OBS_PORT% --obs-source "%OBS_SOURCE%" --obs-password "%OBS_PASSWORD%" --server "%SERVER_URL%" --key "%ACCESS_KEY%"
echo.
echo [INFO] Vision OCR stopped. If OBS WebSocket refused connection, verify OBS is open
echo        and Tools -^> WebSocket Server Settings is enabled on port %OBS_PORT%.
pause
`);
}

function buildStartScreenBat(params: {
  serverUrl: string;
  accessKey: string;
}): string {
  const safeServer = sanitizeBatchValue(params.serverUrl, 200);
  const safeKey = sanitizeBatchValue(params.accessKey, 160);

  return toCRLF(`@echo off
cd /d "%~dp0"
title Valorant Vision OCR - Direct Screen Capture Fallback

set "SERVER_URL=${safeServer}"
set "ACCESS_KEY=${safeKey}"
set "MONITOR_INDEX=1"

if not exist ".venv\\Scripts\\python.exe" (
  echo [!] Please double-click 1-INSTALL-OCR.bat first!
  pause
  exit /b 1
)

echo ============================================================================
echo   3-in-1 Vision OCR (Direct Monitor #%MONITOR_INDEX% Capture Fallback)
echo   Target Server: %SERVER_URL%
echo   Use this if you want to test OCR without configuring OBS WebSocket.
echo ============================================================================
echo.

".venv\\Scripts\\python.exe" feeder.py --mode screen --monitor %MONITOR_INDEX% --server "%SERVER_URL%" --key "%ACCESS_KEY%"
pause
`);
}

function buildCalibrateBat(): string {
  return toCRLF(`@echo off
cd /d "%~dp0"
if not exist ".venv\\Scripts\\python.exe" (
  echo [!] Please double-click 1-INSTALL-OCR.bat first!
  pause
  exit /b 1
)
echo Capturing calibration frame from Monitor 1...
".venv\\Scripts\\python.exe" feeder.py --mode screen --monitor 1 --calibrate
if exist calibration-preview.png start calibration-preview.png
pause
`);
}

function buildQuickstartTxt(params: {
  serverUrl: string;
  obsSource: string;
  obsPort: number;
}): string {
  return toCRLF(`==============================================================================
  VALORANT OBS SUITE — 3-in-1 Vision OCR Kit (100% Vanguard-Safe)
==============================================================================

Pre-configured for:
  Dashboard  : ${params.serverUrl}
  OBS Output : ${params.serverUrl}/overlay/live   (1920x1080 Browser Source, No Login)
  OBS Source : ${params.obsSource} (WebSocket Port ${params.obsPort})

------------------------------------------------------------------------------
  QUICK START (4 EASY STEPS)
------------------------------------------------------------------------------
1. INSTALL PYTHON (once per PC):
   Download Python 3.12 (64-bit) from https://www.python.org/downloads/
   IMPORTANT: Check "Add python.exe to PATH" during installation!

2. INSTALL OCR ENGINE (once per PC):
   Double-click:  1-INSTALL-OCR.bat
   Wait 1-2 minutes until you see "INSTALL COMPLETE!".

3. CONFIGURE OBS STUDIO (once):
   - Open OBS Studio
   - Add 1 Browser Source (1920x1080) with URL:
       ${params.serverUrl}/overlay/live
   - Ensure your Valorant capture source is named:  ${params.obsSource}
   - Go to Tools -> WebSocket Server Settings -> check "Enable WebSocket Server"
     (Server Port: ${params.obsPort}).

4. START STREAMING LIVE OCR:
   Double-click:  2-START-OCR.bat
   Check the website right sidebar: the badge will turn glowing green
   ("3-in-1 Auto OCR Active") automatically!

------------------------------------------------------------------------------
  ALTERNATIVE / TROUBLESHOOTING
------------------------------------------------------------------------------
- Don't want to set up OBS WebSocket?
  Double-click 3-START-SCREEN-OCR.bat to scan Monitor 1 directly.
- Renamed your OBS capture source?
  Right-click 2-START-OCR.bat -> Edit -> change OBS_SOURCE="..." and save.
- Ultrawide or custom DPI scaling?
  Run 4-CALIBRATE.bat to preview detected OCR regions.
- Vanguard Safety:
  This engine ONLY reads passive images from OBS WebSocket / screen capture.
  Zero memory reading, zero Riot file hooks, zero simulated mouse/keyboard input.
`);
}

/**
 * Authenticated endpoint (protected by src/proxy.ts) that dynamically packages
 * a ready-to-run Windows Vision OCR Kit (.zip) pre-configured for THIS live website!
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const serverUrl = resolvePublicOrigin(request, searchParams.get("origin"));
    const obsSource = (searchParams.get("obsSource") || "VALORANT").trim() || "VALORANT";
    const obsPortRaw = Number(searchParams.get("obsPort") || 4455);
    const obsPort = Number.isFinite(obsPortRaw)
      ? Math.max(1, Math.min(65535, Math.trunc(obsPortRaw)))
      : 4455;
    const obsPassword = searchParams.get("obsPassword") || "";

    const { obsAccessKey } = getAuthConfig();
    const visionDir = resolveVisionReaderDir();

    const feederPath = path.join(visionDir, "feeder.py");
    const reqPath = path.join(visionDir, "requirements.txt");
    const regionsPath = path.join(visionDir, "regions.json");

    if (!fs.existsSync(feederPath) || !fs.existsSync(reqPath)) {
      return NextResponse.json(
        { error: "Vision OCR source files are not bundled on this server." },
        { status: 500 }
      );
    }

    const prefix = "valorant-vision-ocr";
    const entries: ZipEntryInput[] = [
      {
        name: `${prefix}/feeder.py`,
        content: fs.readFileSync(feederPath),
      },
      {
        name: `${prefix}/requirements.txt`,
        content: fs.readFileSync(reqPath),
      },
      {
        name: `${prefix}/1-INSTALL-OCR.bat`,
        content: buildInstallBat(),
      },
      {
        name: `${prefix}/2-START-OCR.bat`,
        content: buildStartObsBat({
          serverUrl,
          accessKey: obsAccessKey,
          obsSource,
          obsPort,
          obsPassword,
        }),
      },
      {
        name: `${prefix}/3-START-SCREEN-OCR.bat`,
        content: buildStartScreenBat({
          serverUrl,
          accessKey: obsAccessKey,
        }),
      },
      {
        name: `${prefix}/4-CALIBRATE.bat`,
        content: buildCalibrateBat(),
      },
      {
        name: `${prefix}/README-QUICKSTART.txt`,
        content: buildQuickstartTxt({
          serverUrl,
          obsSource,
          obsPort,
        }),
      },
    ];

    if (fs.existsSync(regionsPath)) {
      entries.push({
        name: `${prefix}/regions.json`,
        content: fs.readFileSync(regionsPath),
      });
    }

    const zipBuffer = buildZipArchive(entries);

    const actor = await getActorFromRequest(request);
    logActivity({
      actor,
      category: "OCR",
      action: "Downloaded pre-configured Vision OCR Kit (.zip)",
      details: `Server ${serverUrl} • OBS Source "${obsSource}" (Port ${obsPort})`,
      ip: getClientIp(request),
    });

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="valorant-vision-ocr-kit.zip"',
        "Content-Length": String(zipBuffer.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[api/ocr/download] Failed building OCR kit:", err);
    return NextResponse.json(
      { error: "Failed to build Vision OCR Kit archive" },
      { status: 500 }
    );
  }
}
