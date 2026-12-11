"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderArchive,
  KeyRound,
  MonitorPlay,
  Play,
  Radio,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";

interface OcrInstallGuideProps {
  serverOrigin: string;
  isVisionOnline: boolean;
  visionSource?: string | null;
  visionStatusNote?: string | null;
}

interface OcrConfigResponse {
  serverUrl: string;
  obsAccessKey: string;
  kitReady: boolean;
}

function CopySnippet({
  id,
  code,
  displayCode,
  copiedId,
  onCopy,
}: {
  id: string;
  code: string;
  displayCode?: string;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
}) {
  const isCopied = copiedId === id;
  return (
    <div className="flex items-start justify-between gap-2.5 rounded-lg bg-[#09090b] border border-zinc-800 px-3 py-2.5 font-mono text-[11px] sm:text-xs text-zinc-200">
      <pre className="flex-1 min-w-0 whitespace-pre-wrap break-all leading-relaxed">
        {displayCode ?? code}
      </pre>
      <button
        type="button"
        onClick={() => onCopy(id, code)}
        className={`px-2 py-1 rounded-md text-[10px] font-sans font-semibold flex items-center gap-1 border shrink-0 transition-colors ${
          isCopied
            ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-300"
            : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500"
        }`}
      >
        {isCopied ? (
          <>
            <Check className="w-3 h-3" />
            Copied
          </>
        ) : (
          <>
            <Copy className="w-3 h-3" />
            Copy
          </>
        )}
      </button>
    </div>
  );
}

export function OcrInstallGuide({
  serverOrigin,
  isVisionOnline,
  visionSource,
  visionStatusNote,
}: OcrInstallGuideProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [config, setConfig] = useState<OcrConfigResponse | null>(null);
  const [obsSource, setObsSource] = useState("VALORANT");
  const [obsPort, setObsPort] = useState("4455");
  const [obsPassword, setObsPassword] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadDone, setDownloadDone] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const qs = serverOrigin
      ? `?origin=${encodeURIComponent(serverOrigin)}`
      : "";
    fetch(`/api/ocr/config${qs}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: OcrConfigResponse | null) => {
        if (active && data) setConfig(data);
      })
      .catch(() => {
        // fallback to serverOrigin
      });
    return () => {
      active = false;
    };
  }, [serverOrigin]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const liveServerUrl =
    config?.serverUrl || serverOrigin || "http://localhost:3080";
  const obsMasterUrl = `${liveServerUrl}/overlay/live`;
  const realKey = config?.obsAccessKey || "";
  const maskedKey = realKey ? "•".repeat(Math.min(24, realKey.length)) : "Loading...";
  const safePort = obsPort.replace(/[^0-9]/g, "") || "4455";
  const safeSource = obsSource.trim() || "VALORANT";

  const handleDownloadKit = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const params = new URLSearchParams({
        origin: liveServerUrl,
        obsSource: safeSource,
        obsPort: safePort,
        obsPassword,
      });
      const res = await fetch(`/api/ocr/download?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "valorant-vision-ocr-kit.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDownloadDone(true);
      setTimeout(() => setDownloadDone(false), 3200);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "Failed to download OCR Kit"
      );
    } finally {
      setDownloading(false);
    }
  };

  const fullCliCmd = `.\\.venv\\Scripts\\python.exe feeder.py --mode obs-ws --obs-port ${safePort} --obs-source "${safeSource}"${
    obsPassword ? ` --obs-password "${obsPassword}"` : ""
  } --server "${liveServerUrl}" --key "${realKey || "YOUR_OBS_ACCESS_KEY"}"`;

  const displayCliCmd = `.\\.venv\\Scripts\\python.exe feeder.py --mode obs-ws --obs-port ${safePort} --obs-source "${safeSource}"${
    obsPassword ? ` --obs-password "••••••"` : ""
  } --server "${liveServerUrl}" --key "${showKey && realKey ? realKey : maskedKey}"`;

  return (
    <div className="flex flex-col gap-4 text-xs text-zinc-300">
      {/* Live Connection Status + Vanguard Safety Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          className={`rounded-xl p-3.5 border flex items-start gap-2.5 ${
            isVisionOnline
              ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.2)]"
              : "bg-[#16161b] border-zinc-800"
          }`}
        >
          <Activity
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              isVisionOnline
                ? "text-emerald-400 animate-pulse"
                : "text-zinc-400"
            }`}
          />
          <div className="min-w-0">
            <div className="font-broadcast font-bold uppercase tracking-wider text-xs text-white">
              {isVisionOnline
                ? "OCR Connected & Streaming Live"
                : "Waiting for OCR Connection"}
            </div>
            <p className="text-[11px] text-zinc-300/85 mt-0.5 leading-snug break-words">
              {isVisionOnline
                ? visionStatusNote ||
                  visionSource ||
                  "Receiving live frames from Vision Engine."
                : "Follow Steps 1–4 below. This badge turns glowing green automatically once connected."}
            </p>
          </div>
        </div>

        <div className="rounded-xl p-3.5 bg-[#16161b] border border-zinc-800 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-broadcast font-bold uppercase tracking-wider text-xs text-white">
              100% Vanguard-Safe (Passive Read-Only)
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
              Reads strictly from OBS WebSocket or screen capture. Zero memory
              reading, zero Riot file hooks, zero simulated inputs.
            </p>
          </div>
        </div>
      </div>

      {/* HERO DOWNLOAD CARD: Pre-Configured 1-Click OCR Kit for Anyone / Friends! */}
      <section className="rounded-xl bg-[#16161b] border border-zinc-700 p-4 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <FolderArchive className="w-5 h-5 text-white shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-broadcast font-bold uppercase tracking-wider text-sm text-white">
                  Download Ready-to-Run Vision OCR Kit (.zip)
                </h4>
                <span className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 font-mono text-[10px] text-zinc-200">
                  PRE-CONFIGURED
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                Includes <code className="font-mono text-zinc-200">feeder.py</code>,{" "}
                one-click installer{" "}
                <code className="font-mono text-zinc-200">1-INSTALL-OCR.bat</code>,
                and pre-configured launcher{" "}
                <code className="font-mono text-zinc-200">2-START-OCR.bat</code>{" "}
                already linked to{" "}
                <strong className="text-zinc-200">{liveServerUrl}</strong> with
                your live access key baked in. Anyone can extract &amp; run!
              </p>
            </div>
          </div>
        </div>

        {/* Optional Pre-Fill OBS Config before downloading ZIP */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label
              htmlFor="ocr-obs-source"
              className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
            >
              OBS Capture Source Name
            </label>
            <input
              id="ocr-obs-source"
              type="text"
              value={obsSource}
              onChange={(e) => setObsSource(e.target.value)}
              placeholder="VALORANT"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-800 focus:border-zinc-400 text-xs font-mono text-white focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="ocr-obs-port"
              className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
            >
              OBS WebSocket Port
            </label>
            <input
              id="ocr-obs-port"
              type="text"
              value={obsPort}
              onChange={(e) => setObsPort(e.target.value)}
              placeholder="4455"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-800 focus:border-zinc-400 text-xs font-mono text-white focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="ocr-obs-pass"
              className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
            >
              OBS WS Password (Optional)
            </label>
            <input
              id="ocr-obs-pass"
              type="password"
              value={obsPassword}
              onChange={(e) => setObsPassword(e.target.value)}
              placeholder="Leave blank if disabled"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-800 focus:border-zinc-400 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={handleDownloadKit}
            disabled={downloading || config?.kitReady === false}
            className={`px-4 py-2.5 rounded-lg font-broadcast font-bold uppercase tracking-wider text-xs flex items-center gap-2 transition-all disabled:opacity-50 ${
              downloadDone
                ? "bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.22)]"
                : "bg-white hover:bg-zinc-200 text-zinc-950"
            }`}
          >
            {downloadDone ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Downloaded valorant-vision-ocr-kit.zip
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                {downloading
                  ? "Building Pre-Configured ZIP..."
                  : "Download Vision OCR Kit (.zip)"}
              </>
            )}
          </button>

          <span className="text-[11px] text-zinc-500">
            Windows 10 / 11 • ~90 KB • No Tailscale needed
          </span>
        </div>

        {downloadError && (
          <div className="text-[11px] text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg px-3 py-2">
            {downloadError}
          </div>
        )}
      </section>

      {/* STEP-BY-STEP GUIDE FOR FRIENDS / ANY OPERATOR */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Step 1: Install Python */}
        <section className="rounded-xl bg-[#16161b] border border-zinc-800 p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white font-broadcast font-bold uppercase tracking-wider text-xs">
              <Terminal className="w-4 h-4 text-zinc-300 shrink-0" />
              <span>Step 1 — Install Python 3.12</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-500">1× ONLY</span>
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-zinc-300 leading-relaxed">
            <li>
              Download <strong className="text-white">Python 3.12 (64-bit)</strong>{" "}
              from{" "}
              <a
                href="https://www.python.org/downloads/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-white underline hover:text-zinc-300"
              >
                python.org/downloads
                <ExternalLink className="w-3 h-3" />
              </a>
              .
            </li>
            <li>
              On the first installer screen, check{" "}
              <strong className="text-white">
                &quot;Add python.exe to PATH&quot;
              </strong>{" "}
              at the bottom, then click{" "}
              <strong className="text-white">Install Now</strong>.
            </li>
          </ol>
        </section>

        {/* Step 2: Extract & Run 1-INSTALL-OCR.bat */}
        <section className="rounded-xl bg-[#16161b] border border-zinc-800 p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white font-broadcast font-bold uppercase tracking-wider text-xs">
              <Download className="w-4 h-4 text-zinc-300 shrink-0" />
              <span>Step 2 — Extract &amp; Install OCR</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-500">1× ONLY</span>
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-zinc-300 leading-relaxed">
            <li>
              Right-click{" "}
              <code className="px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-zinc-200">
                valorant-vision-ocr-kit.zip
              </code>{" "}
              → click <strong className="text-white">Extract All...</strong>
            </li>
            <li>
              Open the extracted folder and double-click{" "}
              <code className="px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-white">
                1-INSTALL-OCR.bat
              </code>
              .
            </li>
            <li>
              Wait ~1–2 minutes until you see{" "}
              <strong className="text-emerald-400">INSTALL COMPLETE!</strong>
            </li>
          </ol>
        </section>

        {/* Step 3: OBS Studio Setup */}
        <section className="rounded-xl bg-[#16161b] border border-zinc-800 p-4 flex flex-col gap-2.5">
          <div className="flex items-center gap-2 text-white font-broadcast font-bold uppercase tracking-wider text-xs">
            <MonitorPlay className="w-4 h-4 text-zinc-300 shrink-0" />
            <span>Step 3 — Configure OBS Studio</span>
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-zinc-300 leading-relaxed">
            <li>
              Add <strong className="text-white">1 Browser Source</strong> (
              <code className="font-mono text-zinc-200">1920 × 1080</code>, no
              login) using the Master HUD link below.
            </li>
            <li>
              In OBS menu, open{" "}
              <code className="px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-zinc-200">
                Tools → WebSocket Server Settings
              </code>{" "}
              → check <strong className="text-white">Enable WebSocket Server</strong>{" "}
              on Port <code className="font-mono text-zinc-200">{safePort}</code>.
            </li>
            <li>
              Name your Valorant game/display capture source{" "}
              <code className="px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-white">
                {safeSource}
              </code>
              .
            </li>
          </ol>
          <CopySnippet
            id="master-url"
            code={obsMasterUrl}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
        </section>

        {/* Step 4: Start Streaming OCR */}
        <section className="rounded-xl bg-[#16161b] border border-zinc-800 p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-white font-broadcast font-bold uppercase tracking-wider text-xs">
            <Play className="w-4 h-4 text-zinc-300 shrink-0" />
            <span>Step 4 — Launch &amp; Connect Live</span>
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-zinc-300 leading-relaxed">
            <li>
              Double-click{" "}
              <code className="px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-white">
                2-START-OCR.bat
              </code>{" "}
              and keep the window open while observing Valorant.
            </li>
            <li>
              First run auto-downloads official Valorant agent &amp; weapon
              icons (~5–10 seconds).
            </li>
            <li>
              Look at the right sidebar —{" "}
              <strong className="text-emerald-400">
                3-in-1 Auto OCR Active
              </strong>{" "}
              lights up green automatically!
            </li>
          </ol>
          <p className="text-[11px] text-zinc-500 pt-1 leading-relaxed">
            No OBS WebSocket? Use{" "}
            <code className="font-mono text-zinc-300">
              3-START-SCREEN-OCR.bat
            </code>{" "}
            to scan Monitor 1 directly, or{" "}
            <code className="font-mono text-zinc-300">4-CALIBRATE.bat</code> for
            custom DPI scaling.
          </p>
        </section>
      </div>

      {/* Manual Connection Details (Live Access Key + Copyable CLI) */}
      <section className="rounded-xl bg-[#16161b] border border-zinc-800 p-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white font-broadcast font-bold uppercase tracking-wider text-xs">
            <KeyRound className="w-4 h-4 text-zinc-300 shrink-0" />
            <span>Manual Connection Key &amp; CLI (Advanced)</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="px-2 py-1 rounded-md bg-[#0c0c0f] border border-zinc-800 hover:border-zinc-500 text-[11px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
            >
              {showKey ? (
                <>
                  <EyeOff className="w-3 h-3" />
                  Hide Key
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" />
                  Reveal Key
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleCopy("access-key", realKey)}
              disabled={!realKey}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border transition-colors disabled:opacity-40 ${
                copiedId === "access-key"
                  ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-300"
                  : "bg-[#0c0c0f] border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-500"
              }`}
            >
              {copiedId === "access-key" ? (
                <>
                  <Check className="w-3 h-3" />
                  Key Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  Copy Key
                </>
              )}
            </button>
          </div>
        </div>

        <CopySnippet
          id="run-cmd"
          code={fullCliCmd}
          displayCode={displayCliCmd}
          copiedId={copiedId}
          onCopy={handleCopy}
        />
      </section>

      {/* What Syncs Automatically */}
      <section className="rounded-xl bg-[#16161b] border border-zinc-800 p-4 flex flex-col gap-2.5">
        <div className="flex items-center gap-2 text-white font-broadcast font-bold uppercase tracking-wider text-xs">
          <Radio className="w-4 h-4 text-zinc-300 shrink-0" />
          <span>What Syncs Automatically (Zero Manual Switching)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
          <div className="rounded-lg bg-[#0c0c0f] border border-zinc-800 p-3">
            <div className="font-broadcast font-bold uppercase text-white mb-1">
              1. Agent Select
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Map name, 0–60s countdown, 10/10 hovered agents, and green Lock-In
              triggers.
            </p>
          </div>
          <div className="rounded-lg bg-[#0c0c0f] border border-zinc-800 p-3">
            <div className="font-broadcast font-bold uppercase text-white mb-1">
              2. Live Killfeed &amp; Clock
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Reads top-right Killfeed (live K/D, Alive/Dead, First Kill, weapon
              &amp; Auto-ACE even without holding TAB) + round clock &amp;
              Buy/Live/Spike phases.
            </p>
          </div>
          <div className="rounded-lg bg-[#0c0c0f] border border-zinc-800 p-3">
            <div className="font-broadcast font-bold uppercase text-white mb-1">
              3. TAB &amp; After Match
            </div>
            <p className="text-zinc-400 leading-relaxed">
              Press <code className="font-mono text-zinc-200">TAB</code> to sync
              weapons, shields, creds, ults, K/D/A, spike carrier, round history
              &amp; auto-save to DB.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <Wrench className="w-3.5 h-3.5 shrink-0" />
          <span>
            Note: Keep Windows Defender/Firewall allowing outbound HTTPS to{" "}
            <code className="font-mono text-zinc-300">{liveServerUrl}</code>.
          </span>
        </div>
      </section>
    </div>
  );
}
