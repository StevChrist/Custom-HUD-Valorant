#!/usr/bin/env python3
"""
3-in-1 Full-Auto Vanguard-Safe Vision Engine for Valorant OBS Suite.

AUTOMATICALLY HANDLES ALL 3 SCREENS (ZERO MANUAL SWITCHING):
1. AGENT SELECT SCREEN:
   - Reads Map Name (e.g. PEARL, HAVEN, SUNSET) & Center Countdown (clamped 0..60s)
   - Reads all active players (1v1 to 5v5), live hovered Agents (updates OBS as players swap!),
     and exact individual LOCKED-IN status via top Green/Red Lock Boxes + player name color!
   - Streams to: POST /api/agent-pick/telemetry
2. IN-GAME TAB SCOREBOARD:
   - Self-locates header anchors (NAME, ULTIMATE, KDA, LOADOUT, CREDS, PING) on any resolution
   - Reads 10/10 Agents, IGNs, K/D/A, Ult (READY / fraction), Weapon, Armor (50/25/0), Credits,
     Alive/Dead status, Spike Carrier icon, Team Sides & Scores, and auto-archives Match End to SQLite DB!
   - Streams to: POST /api/ingame/telemetry
3. IN-GAME BUY PHASE & LIVE ROUND CLOCK:
   - Reads exact in-game top-center clock (MM:SS), Round number, Spike Planted red pulse,
     and Buy Phase state so the OBS In-Game timer stays synchronized with the live game clock!
   - Streams to: POST /api/ingame/telemetry

VANGUARD SAFETY GUARANTEE:
- NEVER touches VALORANT-Win64-Shipping.exe, game memory, Riot files, or DirectX hooks.
- NEVER sends fake keyboard/mouse input (zero macro / zero injection).
- Recommended mode `--mode obs-ws` reads strictly from OBS Studio WebSocket v5 (`127.0.0.1:4455`).
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import pathlib
import re
import sys
import time
import uuid
from typing import Any

import cv2
import numpy as np
import requests
from rapidocr_onnxruntime import RapidOCR

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
TEMPLATES_DIR = SCRIPT_DIR / "templates"

ULT_FRAC_RE = re.compile(r"(\d{1,2})\s*/\s*(\d{1,2})")
DIGITS_RE = re.compile(r"\d+")
CLOCK_RE = re.compile(r"(\d{1,2})\s*[:;.]\s*(\d{2})")
ROUND_RE = re.compile(r"ROUND\s*(\d{1,2})", re.IGNORECASE)
LOCKED_COUNT_RE = re.compile(r"(\d)\s*/\s*(\d)")


# ==============================================================================
# PASSIVE READ-ONLY FRAME SOURCES (100% VANGUARD-SAFE)
# ==============================================================================
class FrameSource:
    def grab(self) -> np.ndarray | None:
        raise NotImplementedError

    def close(self) -> None:
        pass


class ScreenFrameSource(FrameSource):
    def __init__(self, monitor_index: int) -> None:
        import mss

        self._sct = mss.MSS()
        if monitor_index >= len(self._sct.monitors):
            raise RuntimeError(
                f"Monitor #{monitor_index} not found (available: 1..{len(self._sct.monitors)-1})"
            )
        self._mon = self._sct.monitors[monitor_index]

    def grab(self) -> np.ndarray | None:
        raw = np.array(self._sct.grab(self._mon))
        return np.ascontiguousarray(cv2.cvtColor(raw, cv2.COLOR_BGRA2BGR))

    def close(self) -> None:
        self._sct.close()


def safe_ocr(ocr: RapidOCR, crop: np.ndarray) -> tuple[list[Any], Any]:
    """
    Crash-proof wrapper around RapidOCR:
    - Guarantees C-contiguous uint8 BGR memory layout (prevents OpenCV ResizeImgError).
    - Pads ultra-skinny strips (e.g. 140x1920 top bar) so RapidOCR's downscale never hits 0px height.
    """
    if crop is None or crop.size == 0:
        return [], None
    arr = np.ascontiguousarray(crop)
    ch, cw = arr.shape[:2]
    if ch < 8 or cw < 8:
        return [], None
    # Prevent extreme aspect ratios (e.g. >10:1) from downscaling height below 32px inside RapidOCR
    min_h = max(48, int(cw / 9))
    if ch < min_h:
        arr = cv2.copyMakeBorder(arr, 0, min_h - ch, 0, 0, cv2.BORDER_CONSTANT, value=(0, 0, 0))
    try:
        res, elapse = ocr(arr)
        return (res or []), elapse
    except Exception:
        return [], None


class VirtualCamFrameSource(FrameSource):
    def __init__(self, device_index: int) -> None:
        self._cap = cv2.VideoCapture(device_index, cv2.CAP_DSHOW)
        self._cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1920)
        self._cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 1080)
        if not self._cap.isOpened():
            raise RuntimeError(f"Could not open video capture device #{device_index}")

    def grab(self) -> np.ndarray | None:
        ok, frame = self._cap.read()
        return frame if ok else None

    def close(self) -> None:
        self._cap.release()


class ObsWebSocketFrameSource(FrameSource):
    """Connects strictly to local OBS Studio WebSocket v5 (never touches Valorant)."""

    def __init__(
        self, host: str, port: int, password: str, source_name: str
    ) -> None:
        import websocket

        self._source_name = source_name
        self._ws = websocket.create_connection(f"ws://{host}:{port}", timeout=5)
        hello = json.loads(self._ws.recv())
        if hello.get("op") != 0:
            raise RuntimeError("Unexpected OBS WebSocket handshake")

        auth_data = hello.get("d", {}).get("authentication")
        identify_d: dict[str, Any] = {"rpcVersion": 1}

        if auth_data and password:
            secret = base64.b64encode(
                hashlib.sha256(
                    (password + auth_data["salt"]).encode("utf-8")
                ).digest()
            ).decode("utf-8")
            auth_str = base64.b64encode(
                hashlib.sha256(
                    (secret + auth_data["challenge"]).encode("utf-8")
                ).digest()
            ).decode("utf-8")
            identify_d["authentication"] = auth_str

        self._ws.send(json.dumps({"op": 1, "d": identify_d}))
        identified = json.loads(self._ws.recv())
        if identified.get("op") != 2:
            raise RuntimeError(f"OBS WebSocket auth failed: {identified}")

    def grab(self) -> np.ndarray | None:
        req_id = str(uuid.uuid4())
        self._ws.send(
            json.dumps(
                {
                    "op": 6,
                    "d": {
                        "requestType": "GetSourceScreenshot",
                        "requestId": req_id,
                        "requestData": {
                            "sourceName": self._source_name,
                            "imageFormat": "jpg",
                            "imageWidth": 1920,
                            "imageHeight": 1080,
                            "imageCompressionQuality": 85,
                        },
                    },
                }
            )
        )
        while True:
            msg = json.loads(self._ws.recv())
            if msg.get("op") == 7 and msg.get("d", {}).get("requestId") == req_id:
                d = msg["d"]
                if not d.get("requestStatus", {}).get("result"):
                    return None
                data_uri: str = d.get("responseData", {}).get("imageData", "")
                if "," in data_uri:
                    data_uri = data_uri.split(",", 1)[1]
                buf = np.frombuffer(base64.b64decode(data_uri), dtype=np.uint8)
                return cv2.imdecode(buf, cv2.IMREAD_COLOR)

    def close(self) -> None:
        try:
            self._ws.close()
        except Exception:
            pass


# ==============================================================================
# OFFICIAL AGENT, MAP & WEAPON TEMPLATE LIBRARY (CACHED LOCALLY)
# ==============================================================================
class ValorantTemplateLibrary:
    def __init__(self, server_base: str, api_key: str = "") -> None:
        # (uuid, name, role_name, tab_bgr, tab_gray, pick_variants_left, pick_variants_right)
        self.agents: list[
            tuple[
                str,
                str,
                str,
                np.ndarray,
                np.ndarray,
                list[tuple[np.ndarray, np.ndarray, np.ndarray]],
                list[tuple[np.ndarray, np.ndarray, np.ndarray]],
            ]
        ] = []
        self.roles: list[tuple[str, np.ndarray]] = []
        self.weapons: list[tuple[str, str, np.ndarray, float]] = []
        self.maps_by_upper: dict[str, tuple[str, str]] = {}
        self._clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(4, 4))
        self._api_key = api_key
        self._load(server_base)

    def _prep_gray_edge(self, bgr: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        eq = self._clahe.apply(g)
        gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
        mag = cv2.magnitude(gx, gy)
        mag = np.clip(mag / (float(mag.max()) + 1e-5) * 255.0, 0, 255).astype(np.uint8)
        return g, eq, mag

    def _download_cached(self, url: str, target: pathlib.Path) -> pathlib.Path | None:
        if target.exists():
            return target
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            r = requests.get(url, timeout=10)
            if r.ok:
                target.write_bytes(r.content)
                return target
        except requests.RequestException:
            return None
        return None

    def _load(self, server_base: str) -> None:
        catalog: dict[str, Any] = {}
        headers = {"X-Overlay-Key": self._api_key} if self._api_key else {}
        try:
            res = requests.get(
                f"{server_base.rstrip('/')}/api/valorant",
                headers=headers,
                timeout=8,
            )
            if res.ok:
                catalog = res.json()
        except requests.RequestException:
            pass

        if not catalog:
            disk_cache = SCRIPT_DIR.parent / "data" / "valorant-cache.json"
            if disk_cache.exists():
                catalog = json.loads(disk_cache.read_text(encoding="utf-8"))

        for m in catalog.get("maps", []):
            uid = m.get("uuid")
            name = m.get("displayName", "")
            if uid and name:
                self.maps_by_upper[name.strip().upper()] = (uid, name)

        seen_roles: set[str] = set()
        for a in catalog.get("agents", []):
            uid = a.get("uuid")
            name = a.get("displayName", "")
            role_name = str(a.get("roleName") or "").strip()
            role_icon_url = a.get("roleIcon")
            icon_url = a.get("displayIcon")
            if not uid or not icon_url:
                continue

            if role_name and role_icon_url and role_name not in seen_roles:
                seen_roles.add(role_name)
                rp = self._download_cached(
                    role_icon_url, TEMPLATES_DIR / "roles" / f"{role_name.lower()}.png"
                )
                if rp:
                    r_rgba = cv2.imread(str(rp), cv2.IMREAD_UNCHANGED)
                    if r_rgba is not None and r_rgba.ndim == 3 and r_rgba.shape[2] == 4:
                        r_mask = (r_rgba[:, :, 3] > 100).astype(np.uint8) * 255
                        rcoords = cv2.findNonZero(r_mask)
                        if rcoords is not None:
                            rx, ry, rbw, rbh = cv2.boundingRect(rcoords)
                            r_tight = cv2.resize(
                                r_mask[ry : ry + rbh, rx : rx + rbw],
                                (20, 20),
                                interpolation=cv2.INTER_AREA,
                            )
                            self.roles.append((role_name, r_tight))

            p = self._download_cached(icon_url, TEMPLATES_DIR / "agents" / f"{uid}.png")
            if not p:
                continue
            rgba_tab = cv2.imread(str(p), cv2.IMREAD_UNCHANGED)
            if rgba_tab is None:
                continue
            if rgba_tab.ndim == 3 and rgba_tab.shape[2] == 4:
                a_t = rgba_tab[:, :, 3:4].astype(np.float32) / 255.0
                bg_t = np.full(
                    (rgba_tab.shape[0], rgba_tab.shape[1], 3),
                    (36, 42, 40),
                    dtype=np.float32,
                )
                img = (
                    rgba_tab[:, :, :3].astype(np.float32) * a_t + bg_t * (1.0 - a_t)
                ).astype(np.uint8)
            else:
                img = rgba_tab[:, :, :3]
            # Inner 84% face crop resized to 32x32 so 46x46 search window gets +/-7px auto-alignment!
            ih_t, iw_t = img.shape[:2]
            m_y, m_x = int(ih_t * 0.08), int(iw_t * 0.08)
            inner_tab = img[m_y : max(m_y + 16, ih_t - m_y), m_x : max(m_x + 16, iw_t - m_x)]
            tab_bgr = cv2.resize(inner_tab, (32, 32), interpolation=cv2.INTER_AREA)
            tab_gray = cv2.cvtColor(tab_bgr, cv2.COLOR_BGR2GRAY)

            # Official wide killfeedPortrait (exact asset used in Valorant Agent Select observer cards!)
            pick_url = f"https://media.valorant-api.com/agents/{uid}/killfeedportrait.png"
            pk_path = self._download_cached(
                pick_url, TEMPLATES_DIR / "agents_pick" / f"{uid}.png"
            )
            pick_rgba = (
                cv2.imread(str(pk_path), cv2.IMREAD_UNCHANGED)
                if pk_path is not None
                else None
            )
            if pick_rgba is not None:
                if pick_rgba.ndim == 3 and pick_rgba.shape[2] == 4:
                    alpha = pick_rgba[:, :, 3:4].astype(np.float32) / 255.0
                    bg = np.full(
                        (pick_rgba.shape[0], pick_rgba.shape[1], 3),
                        (38, 44, 42),
                        dtype=np.float32,
                    )
                    pick_src = (
                        pick_rgba[:, :, :3].astype(np.float32) * alpha
                        + bg * (1.0 - alpha)
                    ).astype(np.uint8)
                    col_has = np.where(pick_rgba[:, :, 3].max(axis=0) > 40)[0]
                    if len(col_has) > 10:
                        c0, c1 = int(col_has[0]), int(col_has[-1]) + 1
                        pad = int((c1 - c0) * 0.08)
                        pick_src = pick_src[:, c0 + pad : max(c0 + pad + 16, c1 - pad)]
                else:
                    pick_src = pick_rgba[:, :, :3]
            else:
                ih, iw = img.shape[:2]
                pick_src = img[int(ih * 0.04) : int(ih * 0.72), :]

            variants_left: list[tuple[np.ndarray, np.ndarray, np.ndarray]] = []
            variants_right: list[tuple[np.ndarray, np.ndarray, np.ndarray]] = []
            for th in (46, 54, 62):
                sc = th / float(max(1, pick_src.shape[0]))
                tw = max(24, int(pick_src.shape[1] * sc))
                tb = cv2.resize(pick_src, (tw, th), interpolation=cv2.INTER_AREA)
                tb_sub = tb[0 : min(th, 58), :]
                g, eq, mag = self._prep_gray_edge(tb_sub)
                variants_left.append((g, eq, mag))
                variants_right.append(
                    (cv2.flip(g, 1), cv2.flip(eq, 1), cv2.flip(mag, 1))
                )

            self.agents.append(
                (uid, name, role_name, tab_bgr, tab_gray, variants_left, variants_right)
            )

        for w in catalog.get("weapons", []):
            uid = w.get("uuid")
            name = w.get("displayName", "")
            icon_url = w.get("killStreamIcon")
            if not uid or not icon_url:
                continue
            p = self._download_cached(icon_url, TEMPLATES_DIR / "weapons" / f"{uid}.png")
            if not p:
                continue
            rgba = cv2.imread(str(p), cv2.IMREAD_UNCHANGED)
            if rgba is None:
                continue
            if rgba.ndim == 3 and rgba.shape[2] == 4:
                mask = (rgba[:, :, 3] > 80).astype(np.uint8) * 255
            else:
                gray = cv2.cvtColor(rgba, cv2.COLOR_BGR2GRAY)
                _, mask = cv2.threshold(gray, 140, 255, cv2.THRESH_BINARY)
            coords = cv2.findNonZero(mask)
            if coords is None:
                continue
            x, y, bw, bh = cv2.boundingRect(coords)
            aspect = bw / max(1.0, float(bh))
            tight = cv2.resize(mask[y : y + bh, x : x + bw], (72, 24))
            self.weapons.append((uid, name, tight, aspect))

        print(
            f"[vision-3in1] Ready: {len(self.agents)} agents, {len(self.roles)} roles, {len(self.maps_by_upper)} maps, {len(self.weapons)} weapons."
        )

    def detect_role_icon(self, icon_bgr: np.ndarray) -> tuple[str | None, float]:
        if not self.roles or icon_bgr.size == 0:
            return None, 0.0
        b, g, r = cv2.split(icon_bgr)
        # Pure white threshold (immune to mint-green left badge & crimson right badge)
        white = ((r > 195) & (g > 195) & (b > 195)).astype(np.uint8) * 255
        coords = cv2.findNonZero(white)
        if coords is None or len(coords) < 6:
            hsv = cv2.cvtColor(icon_bgr, cv2.COLOR_BGR2HSV)
            white = ((hsv[:, :, 2] > 180) & (hsv[:, :, 1] < 60)).astype(np.uint8) * 255
            coords = cv2.findNonZero(white)
            if coords is None or len(coords) < 6:
                return None, 0.0
        x, y, bw, bh = cv2.boundingRect(coords)
        if bw < 5 or bh < 5:
            return None, 0.0
        sample = cv2.resize(white[y : y + bh, x : x + bw], (20, 20), interpolation=cv2.INTER_AREA)
        best_role: str | None = None
        best_score = -1.0
        for role_name, tmpl in self.roles:
            sc = float(cv2.matchTemplate(sample, tmpl, cv2.TM_CCOEFF_NORMED)[0][0])
            if sc > best_score:
                best_score = sc
                best_role = role_name
        return (best_role, best_score) if best_score >= 0.36 else (None, best_score)

    def lookup_agent_by_name(self, name_text: str) -> tuple[str | None, str | None]:
        key = name_text.strip().lower()
        for uid, name, *_rest in self.agents:
            if name.lower() == key:
                return uid, name
        return None, None

    def lookup_map_by_text(self, text: str) -> tuple[str | None, str | None]:
        up = text.strip().upper()
        if up in self.maps_by_upper:
            return self.maps_by_upper[up]
        for key, val in self.maps_by_upper.items():
            if key in up:
                return val
        return None, None

    def match_agent_tab(self, portrait_bgr: np.ndarray) -> tuple[str | None, str | None, float]:
        if not self.agents or portrait_bgr.size == 0:
            return None, None, 0.0
        if float(np.std(portrait_bgr)) < 14.0:
            return None, None, 0.0
        # 46x46 search window vs 32x32 inner-face template => +/-7px translation tolerance!
        sample_bgr = cv2.resize(portrait_bgr, (46, 46), interpolation=cv2.INTER_AREA)
        sample_gray = cv2.cvtColor(sample_bgr, cv2.COLOR_BGR2GRAY)
        best_uid: str | None = None
        best_name: str | None = None
        best_score = -1.0
        for uid, name, _role, tmpl_bgr, tmpl_gray, _vl, _vr in self.agents:
            g1 = float(cv2.matchTemplate(sample_gray, tmpl_gray, cv2.TM_CCOEFF_NORMED).max())
            g2 = float(
                cv2.matchTemplate(sample_gray, cv2.flip(tmpl_gray, 1), cv2.TM_CCOEFF_NORMED).max()
            )
            c1 = float(cv2.matchTemplate(sample_bgr, tmpl_bgr, cv2.TM_CCOEFF_NORMED).max())
            c2 = float(
                cv2.matchTemplate(sample_bgr, cv2.flip(tmpl_bgr, 1), cv2.TM_CCOEFF_NORMED).max()
            )
            score = 0.55 * max(g1, g2) + 0.45 * max(c1, c2)
            if score > best_score:
                best_score = score
                best_uid = uid
                best_name = name
        return (best_uid, best_name, best_score) if best_score >= 0.35 else (None, None, best_score)

    def match_agent_pick_banner(
        self,
        banner_bgr: np.ndarray,
        is_right: bool = False,
        expected_role: str | None = None,
    ) -> tuple[str | None, str | None, float]:
        """
        Matches a wide Agent Select banner crop against official Valorant killfeedPortraits
        with aspect-preserving multi-scale gray + CLAHE + Sobel edge correlation + Role boost.
        """
        if not self.agents or banner_bgr.size == 0:
            return None, None, 0.0
        if float(np.std(banner_bgr)) < 14.0:
            return None, None, 0.0

        sc = 62.0 / float(max(1, banner_bgr.shape[0]))
        norm_w = max(64, int(banner_bgr.shape[1] * sc))
        norm = cv2.resize(banner_bgr, (norm_w, 62), interpolation=cv2.INTER_AREA)
        ng, neq, nmag = self._prep_gray_edge(norm)

        best_uid: str | None = None
        best_name: str | None = None
        best_score = -1.0

        for uid, name, role_name, _tb, _tg, v_left, v_right in self.agents:
            variants = v_right if is_right else v_left
            agent_best = -1.0
            for vg, veq, vmag in variants:
                if vg.shape[0] > ng.shape[0] or vg.shape[1] > ng.shape[1]:
                    continue
                sg = float(cv2.matchTemplate(ng, vg, cv2.TM_CCOEFF_NORMED).max())
                seq = float(cv2.matchTemplate(neq, veq, cv2.TM_CCOEFF_NORMED).max())
                sm = float(cv2.matchTemplate(nmag, vmag, cv2.TM_CCOEFF_NORMED).max())
                val = 0.45 * sg + 0.35 * seq + 0.20 * sm
                if val > agent_best:
                    agent_best = val
            if expected_role and role_name == expected_role:
                agent_best += 0.18
            if agent_best > best_score:
                best_score = agent_best
                best_uid = uid
                best_name = name

        min_thresh = 0.42 if expected_role else 0.34
        return (
            (best_uid, best_name, best_score)
            if best_score >= min_thresh
            else (None, None, best_score)
        )

    def match_weapon(self, weapon_bgr: np.ndarray) -> tuple[str | None, str | None, float]:
        if not self.weapons or weapon_bgr.size == 0:
            return None, None, 0.0
        hsv = cv2.cvtColor(weapon_bgr, cv2.COLOR_BGR2HSV)
        mask = ((hsv[:, :, 2] > 195) & (hsv[:, :, 1] < 55)).astype(np.uint8) * 255
        coords = cv2.findNonZero(mask)
        if coords is None or len(coords) < 20:
            return None, None, 0.0
        x, y, bw, bh = cv2.boundingRect(coords)
        if bw < 12 or bh < 6:
            return None, None, 0.0
        sample_aspect = bw / max(1.0, float(bh))
        sample = cv2.resize(mask[y : y + bh, x : x + bw], (72, 24))
        best_uid: str | None = None
        best_name: str | None = None
        best_score = -1.0
        for uid, name, tmpl, tmpl_aspect in self.weapons:
            aspect_penalty = abs(sample_aspect - tmpl_aspect) * 0.14
            s1 = float(cv2.matchTemplate(sample, tmpl, cv2.TM_CCOEFF_NORMED)[0][0])
            s2 = float(
                cv2.matchTemplate(sample, cv2.flip(tmpl, 1), cv2.TM_CCOEFF_NORMED)[0][0]
            )
            score = max(s1, s2) - aspect_penalty
            if score > best_score:
                best_score = score
                best_uid = uid
                best_name = name
        return (best_uid, best_name, best_score) if best_score >= 0.32 else (None, None, best_score)


# ==============================================================================
# SHARED OCR & SIGNAL HELPERS
# ==============================================================================
def safe_crop(img: np.ndarray, x1: int, y1: int, x2: int, y2: int) -> np.ndarray:
    h, w = img.shape[:2]
    x1 = max(0, min(w - 1, int(x1)))
    y1 = max(0, min(h - 1, int(y1)))
    x2 = max(x1 + 1, min(w, int(x2)))
    y2 = max(y1 + 1, min(h, int(y2)))
    return img[y1:y2, x1:x2]


def ocr_cell_text(ocr: RapidOCR, cell_bgr: np.ndarray, scale: float = 2.4) -> str:
    if cell_bgr.size == 0:
        return ""
    up = cv2.resize(cell_bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    res, _ = safe_ocr(ocr, up)
    if not res:
        return ""
    return " ".join(str(item[1]) for item in res if len(item) >= 2).strip()


def ocr_single_digit_or_int(
    ocr: RapidOCR,
    cell_bgr: np.ndarray,
    max_val: int = 99,
    colored_text: bool = False,
) -> int | None:
    if cell_bgr.size == 0:
        return None
    padded_rgb = cv2.copyMakeBorder(cell_bgr, 8, 8, 10, 10, cv2.BORDER_REPLICATE)
    up_rgb = cv2.resize(padded_rgb, None, fx=2.4, fy=2.4, interpolation=cv2.INTER_CUBIC)
    res_rgb, _ = safe_ocr(ocr, up_rgb)
    raw_rgb = "".join(str(item[1]) for item in (res_rgb or []) if len(item) >= 2)
    raw_rgb = (
        raw_rgb.replace("O", "0")
        .replace("o", "0")
        .replace("D", "0")
        .replace("I", "1")
        .replace("l", "1")
        .replace("|", "1")
    )
    m_rgb = DIGITS_RE.search(raw_rgb)
    if m_rgb:
        val = int(m_rgb.group(0))
        if 0 <= val <= max_val:
            return val

    hsv = cv2.cvtColor(cell_bgr, cv2.COLOR_BGR2HSV)
    if colored_text:
        bright = (hsv[:, :, 2] > 115).astype(np.uint8) * 255
    else:
        bright = ((hsv[:, :, 2] > 165) & (hsv[:, :, 1] < 80)).astype(np.uint8) * 255

    # Pass 2: Inverted dark-ink on clean white canvas at 3.2x (RapidOCR reads thin '1's cleanly!)
    inv = 255 - bright
    padded_inv = cv2.copyMakeBorder(inv, 14, 14, 18, 18, cv2.BORDER_CONSTANT, value=255)
    up_inv = cv2.resize(padded_inv, None, fx=3.2, fy=3.2, interpolation=cv2.INTER_CUBIC)
    res_inv, _ = safe_ocr(ocr, cv2.cvtColor(up_inv, cv2.COLOR_GRAY2BGR))
    raw_inv = "".join(str(item[1]) for item in (res_inv or []) if len(item) >= 2)
    raw_inv = (
        raw_inv.replace("O", "0")
        .replace("o", "0")
        .replace("D", "0")
        .replace("I", "1")
        .replace("l", "1")
        .replace("|", "1")
        .replace("T", "1")
        .replace("i", "1")
    )
    m_inv = DIGITS_RE.search(raw_inv)
    if m_inv:
        val = int(m_inv.group(0))
        if 0 <= val <= max_val:
            return val

    # Pass 3: White-on-black padded fallback
    padded = cv2.copyMakeBorder(bright, 8, 8, 10, 10, cv2.BORDER_CONSTANT, value=0)
    up = cv2.resize(padded, None, fx=2.6, fy=2.6, interpolation=cv2.INTER_CUBIC)
    res, _ = safe_ocr(ocr, cv2.cvtColor(up, cv2.COLOR_GRAY2BGR))
    raw = "".join(str(item[1]) for item in (res or []) if len(item) >= 2)
    raw = (
        raw.replace("O", "0")
        .replace("o", "0")
        .replace("D", "0")
        .replace("I", "1")
        .replace("l", "1")
        .replace("|", "1")
        .replace("T", "1")
    )
    m = DIGITS_RE.search(raw)
    if m:
        val = int(m.group(0))
        if 0 <= val <= max_val:
            return val

    # Pass 4: Geometric narrow vertical stroke check (handles ultra-thin '1' glyph on low-res streams)
    if not colored_text:
        coords = cv2.findNonZero(bright)
        if coords is not None and len(coords) >= 12:
            _bx, _by, bw, bh = cv2.boundingRect(coords)
            if 2 <= bw <= max(5, int(bh * 0.48)) and bh >= 8:
                return 1
    return None


def detect_armor_tier(armor_bgr: np.ndarray) -> int:
    if armor_bgr.size == 0:
        return 0
    hsv = cv2.cvtColor(armor_bgr, cv2.COLOR_BGR2HSV)
    white_ratio = float(np.mean((hsv[:, :, 2] > 190) & (hsv[:, :, 1] < 60)))
    if white_ratio >= 0.105:
        return 50
    if white_ratio >= 0.035:
        return 25
    return 0


def detect_tab_portrait_alive(portrait_bgr: np.ndarray) -> bool:
    if portrait_bgr.size == 0:
        return True
    ph, pw = portrait_bgr.shape[:2]
    my, mx = max(1, int(ph * 0.14)), max(1, int(pw * 0.14))
    inner = portrait_bgr[my : max(my + 4, ph - my), mx : max(mx + 4, pw - mx)]
    hsv = cv2.cvtColor(inner, cv2.COLOR_BGR2HSV)
    mean_s = float(np.mean(hsv[:, :, 1]))
    mean_v = float(np.mean(hsv[:, :, 2]))
    return not (mean_s < 28.0 and mean_v < 122.0)


def detect_spike_carrier_badge(spike_bgr: np.ndarray) -> bool:
    if spike_bgr.size == 0:
        return False
    hsv = cv2.cvtColor(spike_bgr, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    yellow_lime = (h >= 15) & (h <= 62) & (s >= 22) & (v >= 135)
    bright_white_core = (v >= 205) & (s < 55)
    ratio = float(np.mean(yellow_lime))
    return ratio >= 0.08 and (ratio + float(np.mean(bright_white_core))) >= 0.14


def parse_ult_string(text: str) -> tuple[bool, int | None, int | None]:
    upper = text.upper().strip()
    if "READY" in upper or "READ" in upper:
        return True, None, None
    cleaned = (
        upper.replace("O", "0")
        .replace("D", "0")
        .replace("。", "0")
        .replace("I", "1")
        .replace("l", "1")
        .replace("|", "/")
    )
    m = ULT_FRAC_RE.search(cleaned)
    if m:
        pts, mx = int(m.group(1)), int(m.group(2))
        if 5 <= mx <= 10 and 0 <= pts <= mx:
            return pts >= mx, pts, mx
    # Handle 3-digit slash misread (e.g. "218" -> 2/8, "117" -> 1/7, "078" -> 0/8, "077" -> 0/7)
    m3 = re.search(r"(\d)[17/|L](\d)", cleaned)
    if m3:
        pts, mx = int(m3.group(1)), int(m3.group(2))
        if 6 <= mx <= 9 and 0 <= pts <= mx:
            return pts >= mx, pts, mx
    nums = [int(x) for x in DIGITS_RE.findall(cleaned)]
    if len(nums) == 2 and 5 <= nums[1] <= 10 and 0 <= nums[0] <= nums[1]:
        return nums[0] >= nums[1], nums[0], nums[1]
    return False, None, None


def _boost_lab_crop(crop: np.ndarray, target_h: int = 36, tight: bool = True) -> np.ndarray:
    """Normalize local LAB luminance (makes dimmed dead-row text crisp) and optionally tight-crop."""
    if crop.size == 0:
        return crop
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    p10, p99 = np.percentile(l, [10, 99])
    if p99 > p10 + 8:
        l = np.clip((l.astype(np.float32) - p10) * (195.0 / (p99 - p10)) + 40.0, 0, 255).astype(
            np.uint8
        )
    out = cv2.cvtColor(cv2.merge([l, a, b]), cv2.COLOR_LAB2BGR)
    if tight:
        ys, xs = np.where(l > 135)
        if len(xs) >= 3:
            x0 = max(0, int(xs.min()) - 4)
            x1 = min(out.shape[1], int(xs.max()) + 5)
            y0 = max(0, int(ys.min()) - 3)
            y1 = min(out.shape[0], int(ys.max()) + 4)
            out = out[y0:y1, x0:x1]
    scale = target_h / max(1, out.shape[0])
    return np.ascontiguousarray(
        cv2.resize(out, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    )


def rec_cell_fast(ocr: RapidOCR, crop: np.ndarray, target_h: int = 36, tight: bool = True) -> str:
    """Ultra-fast recognition-only OCR (~35ms, skips heavy det CNN)."""
    if crop.size == 0 or crop.shape[0] < 4 or crop.shape[1] < 4:
        return ""
    up = _boost_lab_crop(crop, target_h=target_h, tight=tight)
    try:
        res, _ = ocr(up, use_det=False, use_cls=False, use_rec=True)
    except Exception:
        return ""
    if res and res[0]:
        return str(res[0][0]).strip()
    return ""


def rec_digit_fast(ocr: RapidOCR, crop: np.ndarray, max_val: int = 99) -> int | None:
    """Ultra-fast single-cell integer reader (~35ms) with thin-'1' geometry fallback."""
    if crop.size == 0 or crop.shape[0] < 4 or crop.shape[1] < 4:
        return None
    raw = rec_cell_fast(ocr, crop, target_h=36, tight=True)
    cleaned = (
        raw.replace("O", "0")
        .replace("o", "0")
        .replace("D", "0")
        .replace("Q", "0")
        .replace("B", "0")
        .replace("。", "0")
        .replace("口", "0")
        .replace("I", "1")
        .replace("l", "1")
        .replace("|", "1")
        .replace("!", "1")
        .replace("i", "1")
        .replace("一", "1")
    )
    m = DIGITS_RE.search(cleaned)
    if m:
        val = int(m.group(0))
        if 0 <= val <= max_val:
            return val
    # Thin vertical glyph fallback: Valorant's '1' is very narrow (~2-4px wide) and can read as ',' or '·'
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)
    l = lab[:, :, 0]
    p10, p99 = np.percentile(l, [10, 99])
    if p99 > p10 + 12:
        norm_l = np.clip((l.astype(np.float32) - p10) * (255.0 / (p99 - p10)), 0, 255).astype(np.uint8)
        bright = (norm_l > 165).astype(np.uint8)
        coords = cv2.findNonZero(bright)
        if coords is not None and len(coords) >= 6:
            _bx, _by, bw, bh = cv2.boundingRect(coords)
            if bh >= max(5, int(crop.shape[0] * 0.35)) and bw <= max(4, int(bh * 0.45)):
                return 1
            if raw in (",", "，", "·", "."):
                return 1
    return None


def parse_credits_string(text: str) -> int | None:
    cleaned = (
        text.replace(",", "")
        .replace(".", "")
        .replace(" ", "")
        .replace("O", "0")
        .replace("o", "0")
    )
    nums = [int(x) for x in DIGITS_RE.findall(cleaned)]
    for n in nums:
        if 0 <= n <= 9000 and (n == 0 or n % 50 == 0):
            return n
    return None


# ==============================================================================
# SCREEN 0: CUSTOM GAME LOBBY ROSTER PARSER (AUTO-FILL SETUP ROSTER + MAP!)
# ==============================================================================
def parse_custom_lobby_frame(
    frame: np.ndarray,
    ocr: RapidOCR,
    templates: ValorantTemplateLibrary,
    debug_out: pathlib.Path | None = None,
) -> dict[str, Any] | None:
    """
    1ms OpenCV color-band gate + fast rec-only OCR (~300ms) for Valorant Custom Game Lobby:
    - ATTACKERS column (left, red header): maps to L1..L5
    - DEFENDERS column (center, teal header): maps to R1..R5
    - Left panel MAP: auto-syncs selected map!
    """
    h, w = frame.shape[:2]
    if h < 360 or w < 640:
        return None
    aspect = w / float(h)
    if not (1.65 <= aspect <= 1.90):
        return None

    # 1. Fast 1ms OpenCV color gate on the 3 Custom Lobby column headers (y=0.228..0.266)
    y_h1, y_h2 = int(0.228 * h), int(0.266 * h)
    atk_bar = safe_crop(frame, int(0.170 * w), y_h1, int(0.355 * w), y_h2)
    def_bar = safe_crop(frame, int(0.370 * w), y_h1, int(0.555 * w), y_h2)
    obs_bar = safe_crop(frame, int(0.580 * w), y_h1, int(0.890 * w), y_h2)
    if atk_bar.size == 0 or def_bar.size == 0 or obs_bar.size == 0:
        return None

    atk_rg = float(np.mean(atk_bar[:, :, 2].astype(np.float32) - atk_bar[:, :, 1].astype(np.float32)))
    def_gr = float(np.mean(def_bar[:, :, 1].astype(np.float32) - def_bar[:, :, 2].astype(np.float32)))
    obs_sat = float(np.mean(cv2.cvtColor(obs_bar, cv2.COLOR_BGR2HSV)[:, :, 1]))
    if atk_rg < 35.0 or def_gr < 40.0 or obs_sat > 32.0:
        return None

    # 2. Confirm header text via fast rec-only (~70ms) with tight-crop around white header letters
    atk_hdr = rec_cell_fast(ocr, atk_bar, target_h=34, tight=True).upper()
    def_hdr = rec_cell_fast(ocr, def_bar, target_h=34, tight=True).upper()
    has_atk = any(k in atk_hdr for k in ("ATTACK", "ATACK", "CKER", "TACK"))
    has_def = any(k in def_hdr for k in ("DEFEND", "DEFD", "FEND", "END"))
    if not (has_atk or has_def):
        return None

    # 3. Scan 5 ATTACKERS slots (L1..L5) & 5 DEFENDERS slots (R1..R5)
    y_top = 0.270
    rh = 0.0716
    players_out: list[dict[str, Any]] = []
    found_names: list[str] = []
    left_cnt = 0
    right_cnt = 0
    canvas = frame.copy() if debug_out is not None else None

    for prefix, x_card, x_nm0, x_nm1 in (
        ("L", 0.166, 0.207, 0.318),
        ("R", 0.366, 0.407, 0.518),
    ):
        for i in range(5):
            pid = f"{prefix}{i + 1}"
            cy0 = int((y_top + (i + 0.08) * rh) * h)
            cy1 = int((y_top + (i + 0.92) * rh) * h)
            card = safe_crop(frame, int(x_card * w), cy0, int((x_card + 0.038) * w), cy1)
            if card.size == 0:
                continue
            c_std = float(card.std())
            c_p95 = float(np.percentile(card, 95))
            occupied = c_std > 22.0 and c_p95 > 110.0

            if not occupied:
                continue

            ny0 = int((y_top + (i + 0.16) * rh) * h)
            ny1 = int((y_top + (i + 0.54) * rh) * h)
            raw_nm = rec_cell_fast(
                ocr, safe_crop(frame, int(x_nm0 * w), ny0, int(x_nm1 * w), ny1), target_h=36, tight=True
            )
            # Strip trailing ping/ready artifacts if any
            clean_nm = re.sub(r"\bREADY\b", "", raw_nm, flags=re.IGNORECASE).strip()
            if len(clean_nm) >= 2:
                players_out.append({"id": pid, "active": True, "name": clean_nm})
                found_names.append(f"{pid}:{clean_nm}")
                if prefix == "L":
                    left_cnt += 1
                else:
                    right_cnt += 1
                if canvas is not None:
                    cv2.rectangle(canvas, (int(x_nm0 * w), ny0), (int(x_nm1 * w), ny1), (80, 255, 160), 2)
                    cv2.putText(canvas, f"{pid}:{clean_nm}", (int(x_nm0 * w), max(14, ny0 - 3)), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (80, 255, 160), 1, cv2.LINE_AA)

    # 4. Read selected MAP from left sidebar panel (e.g. "MAP: ASCENT")
    map_crop = safe_crop(frame, int(0.022 * w), int(0.382 * h), int(0.142 * w), int(0.415 * h))
    map_raw = rec_cell_fast(ocr, map_crop, target_h=32, tight=False)
    map_id, map_name = templates.lookup_map_by_text(map_raw)

    if debug_out is not None and canvas is not None:
        cv2.imwrite(str(debug_out), canvas)
        print(f"[vision-3in1] Custom Lobby debug preview saved -> {debug_out}")

    if not players_out and not map_id:
        return None

    status_bits = [f"LOBBY {left_cnt}v{right_cnt}"]
    if map_name:
        status_bits.append(map_name)
    if found_names:
        status_bits.append(", ".join(found_names[:4]))

    payload: dict[str, Any] = {
        "source": "lobby-auto-vision",
        "statusNote": " | ".join(status_bits),
        "leftSide": "ATK",
        "rightSide": "DEF",
        "players": players_out,
    }
    if left_cnt > 0:
        payload["leftActiveCount"] = left_cnt
    if right_cnt > 0:
        payload["rightActiveCount"] = right_cnt
    if map_id:
        payload["mapId"] = map_id
    return payload


# ==============================================================================
# SCREEN 1: FULL-AUTO AGENT SELECT PARSER (OBSERVER MODE, MAX 60s TIMER)
# ==============================================================================
def parse_agent_select_frame(
    frame: np.ndarray,
    ocr: RapidOCR,
    templates: ValorantTemplateLibrary,
    pre_tokens: list[tuple[float, float, str]] | None = None,
    debug_out: pathlib.Path | None = None,
) -> dict[str, Any] | None:
    h, w = frame.shape[:2]
    tokens = pre_tokens
    if tokens is None:
        res, _ = safe_ocr(ocr, frame)
        tokens = [
            (
                sum(p[0] for p in box) / 4.0,
                sum(p[1] for p in box) / 4.0,
                str(txt).strip(),
            )
            for box, txt, sc in (res or [])
            if sc >= 0.50
        ]

    top_texts = [t.upper() for _x, y, t in tokens if y < h * 0.14]
    has_def = any("DEFEND" in t for t in top_texts)
    has_atk = any("ATTACK" in t for t in top_texts)
    if not (has_def and has_atk):
        return None

    # Determine which side is DEFENDERS vs ATTACKERS (left half vs right half)
    def_x = next((x for x, y, t in tokens if y < h * 0.14 and "DEFEND" in t.upper()), w * 0.35)
    left_side = "DEF" if def_x < w * 0.5 else "ATK"
    right_side = "ATK" if left_side == "DEF" else "DEF"

    # Count green top-left lock boxes & red top-right lock boxes
    left_locked_boxes = 0
    for i in range(5):
        box_roi = safe_crop(
            frame,
            int((0.014 + i * 0.030) * w),
            int(0.036 * h),
            int((0.033 + i * 0.030) * w),
            int(0.075 * h),
        )
        b, g, r = cv2.split(box_roi)
        if float(np.mean((g.astype(int) > 150) & (g.astype(int) - r.astype(int) > 40))) >= 0.25:
            left_locked_boxes += 1

    right_locked_boxes = 0
    for i in range(5):
        box_roi = safe_crop(
            frame,
            int((0.846 + i * 0.030) * w),
            int(0.036 * h),
            int((0.865 + i * 0.030) * w),
            int(0.075 * h),
        )
        b, g, r = cv2.split(box_roi)
        if float(np.mean((r.astype(int) > 150) & (r.astype(int) - g.astype(int) > 50))) >= 0.25:
            right_locked_boxes += 1

    # Read center Agent Select Timer (clamped strictly 0..60s!)
    timer_roi = safe_crop(frame, int(0.455 * w), int(0.012 * h), int(0.545 * w), int(0.105 * h))
    timer_sec = ocr_single_digit_or_int(ocr, timer_roi, max_val=60)
    if timer_sec is not None:
        timer_sec = max(0, min(60, timer_sec))

    # Read Map Name from center preview
    map_id: str | None = None
    map_name: str | None = None
    for x, y, txt in tokens:
        if 0.30 * w <= x <= 0.70 * w and 0.45 * h <= y <= 0.72 * h:
            mid, mname = templates.lookup_map_by_text(txt)
            if mid:
                map_id, map_name = mid, mname
                break

    # Parse 5 Left & 5 Right Player Cards
    row_tops = [0.186, 0.346, 0.506, 0.665, 0.824]
    canvas = frame.copy() if debug_out is not None else None

    def tokens_in_box(x1: float, y1: float, x2: float, y2: float) -> str:
        hits = [(cx, t) for cx, cy, t in tokens if x1 <= cx <= x2 and y1 <= cy <= y2]
        hits.sort(key=lambda item: item[0])
        return " ".join(item[1] for item in hits).strip()

    def parse_side(
        prefix: str, is_right: bool, locked_box_count: int
    ) -> tuple[list[dict[str, Any]], int]:
        candidates: list[dict[str, Any]] = []
        active_cnt = 0

        for idx, yt in enumerate(row_tops):
            pid = f"{prefix}{idx + 1}"
            y_banner_1 = int(yt * h)
            y_banner_2 = int((yt + 0.122) * h)
            y_name_1 = int((yt + 0.118) * h)
            y_name_2 = int((yt + 0.156) * h)

            if not is_right:
                bx1, bx2 = int(0.012 * w), int(0.175 * w)
                rx1, rx2 = int(0.012 * w), int(0.031 * w)
                nx1, nx2 = int(0.031 * w), int(0.195 * w)
            else:
                bx1, bx2 = int(0.825 * w), int(0.988 * w)
                rx1, rx2 = int(0.969 * w), int(0.988 * w)
                nx1, nx2 = int(0.805 * w), int(0.969 * w)

            raw_name = tokens_in_box(nx1, y_name_1, nx2, y_name_2)
            # Clean stray tiny role-icon OCR artifacts like single "V" or punctuation
            name_parts = [p for p in raw_name.split() if len(p) > 1 or p.isalnum()]
            clean_name = " ".join(name_parts).strip()
            if len(clean_name) <= 1:
                clean_name = ""

            role_crop = safe_crop(frame, rx1, y_name_1, rx2, y_name_2)
            det_role, _role_conf = templates.detect_role_icon(role_crop)

            banner_crop = safe_crop(frame, bx1, y_banner_1, bx2, y_banner_2)
            agent_uid, agent_name, _conf = templates.match_agent_pick_banner(
                banner_crop, is_right=is_right, expected_role=det_role
            )

            # High-res IGN fallback when low-res full-frame OCR missed spaces or text
            if (not clean_name or (" " not in clean_name and len(clean_name) >= 7)) and (
                agent_uid or clean_name
            ):
                hi_name = ocr_cell_text(
                    ocr, safe_crop(frame, nx1, y_name_1, nx2, y_name_2), scale=2.6
                )
                hi_parts = [p for p in hi_name.split() if len(p) > 1 or p.isalnum()]
                hi_clean = " ".join(hi_parts).strip()
                if len(hi_clean) >= 2:
                    clean_name = hi_clean

            if clean_name:
                by_name_uid, by_name_lbl = templates.lookup_agent_by_name(clean_name)
                if by_name_uid:
                    agent_uid, agent_name = by_name_uid, by_name_lbl

            row_active = bool(clean_name or agent_uid)
            if not row_active:
                candidates.append(
                    {
                        "id": pid,
                        "active": False,
                        "agentId": None,
                        "pickStatus": "empty",
                        "_lock_score": -9.0,
                        "_is_colored": False,
                    }
                )
                continue

            active_cnt += 1

            # Check player name color: LOCKED players have colored green (left) or red (right) text with ZERO white!
            name_crop = safe_crop(frame, nx1, y_name_1, nx2, y_name_2)
            b, g, r = cv2.split(name_crop)
            name_white = float(np.mean((r > 170) & (g > 170) & (b > 170)))
            if not is_right:
                name_colored = float(
                    np.mean((g.astype(int) > 130) & (g.astype(int) - r.astype(int) > 30))
                )
            else:
                name_colored = float(
                    np.mean((r.astype(int) > 130) & (r.astype(int) - g.astype(int) > 40))
                )

            lock_score = name_colored - (name_white * 2.0)
            is_colored_locked = name_colored > 0.025 and name_white < 0.008

            candidates.append(
                {
                    "id": pid,
                    "active": True,
                    "name": clean_name or f"Player {idx + 1}",
                    "agentId": agent_uid,
                    "pickStatus": "picking" if agent_uid else "empty",
                    "_lock_score": lock_score,
                    "_is_colored": is_colored_locked,
                    "_agent_label": agent_name or "",
                    "_box": (bx1, y_banner_1, bx2, y_name_2),
                }
            )

        # Cross-validate exact locked slots against top Green/Red Lock Box count!
        if locked_box_count > 0:
            ranked = sorted(
                [c for c in candidates if c["active"] and c["agentId"]],
                key=lambda c: c["_lock_score"],
                reverse=True,
            )
            for c in ranked[:locked_box_count]:
                if c["_is_colored"] or c["_lock_score"] > 0.005:
                    c["pickStatus"] = "locked"

        if canvas is not None:
            for c in candidates:
                if "_box" in c:
                    x1, y1, x2, y2 = c["_box"]
                    col = (0, 255, 100) if c["pickStatus"] == "locked" else (0, 220, 255)
                    cv2.rectangle(canvas, (x1, y1), (x2, y2), col, 2)
                    lbl = f"{c['id']}:{c['_agent_label']} [{c['pickStatus'].upper()}]"
                    cv2.putText(
                        canvas,
                        lbl,
                        (x1 + 4, y1 + 16),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.42,
                        col,
                        1,
                        cv2.LINE_AA,
                    )

        cleaned_slots = [
            {k: v for k, v in c.items() if not k.startswith("_")}
            for c in candidates
        ]
        return cleaned_slots, active_cnt

    left_players, left_cnt = parse_side("L", False, left_locked_boxes)
    right_players, right_cnt = parse_side("R", True, right_locked_boxes)

    if debug_out is not None and canvas is not None:
        cv2.imwrite(str(debug_out), canvas)
        print(f"[vision-3in1] Agent Select debug preview saved -> {debug_out}")

    payload: dict[str, Any] = {
        "source": "auto-agent-pick",
        "statusNote": f"PICK {left_cnt}v{right_cnt} | {map_name or 'MAP'} | Lock {left_locked_boxes}/{right_locked_boxes}",
        "leftSide": left_side,
        "rightSide": right_side,
        "leftActiveCount": max(1, left_cnt),
        "rightActiveCount": max(1, right_cnt),
        "players": left_players + right_players,
    }
    if map_id:
        payload["mapId"] = map_id
    if map_name:
        payload["mapName"] = map_name
    if timer_sec is not None:
        payload["timerSeconds"] = timer_sec

    return payload


# ==============================================================================
# SCREEN 2: IN-GAME TAB SCOREBOARD PARSER (10/10 AGENTS, ARMOR, CREDS, SPIKE)
# ==============================================================================
def find_tab_anchors(
    ocr: RapidOCR, frame: np.ndarray
) -> dict[str, tuple[float, float]] | None:
    h, w = frame.shape[:2]
    # Fast tight header-band scan (~10x fewer pixels than upper-60% full frame!)
    x0, x1 = int(w * 0.24), int(w * 0.77)
    y0, y1 = int(h * 0.22), int(h * 0.38)
    # 1ms pre-check: Valorant TAB header strip is dark charcoal; skip OCR on bright gameplay sky/walls
    band = frame[y0:y1, x0:x1]
    if band.size == 0:
        return None
    if float(np.mean(band)) > 95.0:
        return None
    res, _ = safe_ocr(ocr, band)
    if not res:
        return None
    targets = {"NAME", "ULTIMATE", "KDA", "LOADOUT", "CREDS", "PING"}
    found: dict[str, tuple[float, float]] = {}
    for box, txt, score in res:
        if score < 0.55:
            continue
        key = txt.strip().upper().replace(" ", "")
        if key in targets and key not in found:
            cx = x0 + sum(p[0] for p in box) / 4.0
            cy = y0 + sum(p[1] for p in box) / 4.0
            found[key] = (cx, cy)
    if len(found) < 4:
        return None
    med_y = float(np.median([pt[1] for pt in found.values()]))
    aligned = {k: v for k, v in found.items() if abs(v[1] - med_y) < max(18.0, h * 0.035)}
    return aligned if len(aligned) >= 4 else None


def classify_round_win_icon(
    mask_u8: np.ndarray,
    side_played: str,
) -> str:
    """
    Classifies Valorant's 4 Round History win icons inside a TAB timeline cell:
    - ATK side: 'elim' (X-circle/skull) or 'detonated' (spiky explosion flame)
    - DEF side: 'elim' (X-circle/skull), 'defused' (split-leg pliers), or 'time' (pinched hourglass)
    """
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    closed = cv2.morphologyEx(mask_u8, cv2.MORPH_CLOSE, k)
    coords = cv2.findNonZero(closed)
    if coords is None:
        return "elim"
    x, y, bw, bh = cv2.boundingRect(coords)
    sub = mask_u8[y : y + bh, x : x + bw] > 0
    hs, ws = sub.shape
    if hs < 5 or ws < 5:
        return "elim"

    aspect = ws / float(max(1, hs))
    top_slice = sub[: max(1, hs // 3), :]
    mid_slice = sub[hs // 3 : max(hs // 3 + 1, 2 * hs // 3), :]
    bot_slice = sub[2 * hs // 3 :, :]

    top_fill = float(top_slice.mean())
    mid_fill = float(mid_slice.mean())
    bot_fill = float(bot_slice.mean())
    bot_mid_gap = float(
        sub[int(hs * 0.65) :, int(ws * 0.34) : max(int(ws * 0.34) + 1, int(ws * 0.66))].mean()
    )
    bot_outer_legs = float(
        (
            sub[int(hs * 0.65) :, : max(1, int(ws * 0.34))].mean()
            + sub[int(hs * 0.65) :, int(ws * 0.66) :].mean()
        )
        * 0.5
    )

    if side_played == "ATK":
        # Detonation flame has thin spiky tips at top + heavier base / wide burst
        if top_fill < 0.39 and (
            aspect >= 1.00 or (bot_fill - top_fill) >= 0.16 or bot_mid_gap < 0.55
        ):
            return "detonated"
        return "elim"

    # DEF side:
    # 1. Time expired hourglass has solid top & bottom bars with clearly pinched middle waist
    if (
        mid_fill < min(top_fill, bot_fill) - 0.11
        and bot_mid_gap >= 0.45
        and top_fill >= 0.38
        and bot_fill >= 0.40
    ):
        return "time"
    # 2. Defuse pliers have open bottom center between two distinct angled lower legs
    if bot_mid_gap < 0.38 and (bot_outer_legs > bot_mid_gap + 0.12 or top_fill < 0.52):
        return "defused"
    return "elim"


def parse_tab_round_history(
    frame: np.ndarray,
    x_left: float,
    table_w: float,
    y_top_score: float,
    y_bot_score: float,
    row_h: float,
    left_side: str | None,
    right_side: str | None,
    ocr_left_score: int | None,
    ocr_right_score: int | None,
) -> tuple[list[dict[str, Any]], int | None, int | None, bool]:
    """
    Reads Valorant's TAB middle Round History timeline (Rounds 1..24) AND performs
    mathematical double-check cross-validation against OCR team scores.
    Returns: (round_history_list, verified_left_score, verified_right_score, double_verified)
    """
    expected_total = (
        ocr_left_score + ocr_right_score
        if ocr_left_score is not None and ocr_right_score is not None
        else None
    )

    def inspect_cell(cx: float, yc: float) -> tuple[float, str | None, np.ndarray | None]:
        half_w = 0.0125 * table_w
        half_h = 0.37 * row_h
        roi = safe_crop(
            frame, int(cx - half_w), int(yc - half_h), int(cx + half_w), int(yc + half_h)
        )
        if roi.size == 0:
            return 0.0, None, None
        b, g, r = cv2.split(roi)
        teal_mask = ((g.astype(int) > 125) & (g.astype(int) - r.astype(int) > 32)).astype(np.uint8) * 255
        red_mask = ((r.astype(int) > 125) & (r.astype(int) - g.astype(int) > 38)).astype(np.uint8) * 255

        teal_px = int(np.count_nonzero(teal_mask))
        red_px = int(np.count_nonzero(red_mask))
        if max(teal_px, red_px) < 22:
            return 0.0, None, None

        if teal_px >= red_px:
            mask = teal_mask
            hue_side = "DEF"
        else:
            mask = red_mask
            hue_side = "ATK"

        # Validate compact icon shape (rejects wide background bleed / glow)
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        closed = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k)
        coords = cv2.findNonZero(closed)
        if coords is None:
            return 0.0, None, None
        _x, _y, bw, bh = cv2.boundingRect(coords)
        aspect = bw / float(max(1, bh))
        if bw < 6 or bh < 7 or aspect > 1.75 or aspect < 0.45:
            return 0.0, None, None

        ratio = float(np.count_nonzero(mask)) / float(max(1, mask.size))
        if ratio < 0.08:
            return 0.0, None, None
        return ratio, hue_side, mask

    # During Overtime (> 24 total rounds), TAB's 24-slot regulation grid doesn't cover OT rounds;
    # let the server's live OT round tracker preserve & append rounds 25+ cleanly without truncation.
    if expected_total is not None and expected_total > 24:
        return [], ocr_left_score, ocr_right_score, False

    max_scan = min(24, expected_total) if expected_total is not None and expected_total > 0 else 24
    raw_slots: list[dict[str, Any]] = []
    empty_streak = 0

    for r_num in range(1, max_scan + 1):
        if r_num <= 12:
            cx = x_left + (0.1722 + (r_num - 1) * 0.02595) * table_w
        else:
            cx = x_left + (0.5190 + (r_num - 13) * 0.02595) * table_w

        top_score, top_hue, top_mask = inspect_cell(cx, y_top_score)
        bot_score, bot_hue, bot_mask = inspect_cell(cx, y_bot_score)

        if top_score == 0.0 and bot_score == 0.0:
            empty_streak += 1
            if expected_total is None and empty_streak >= 2:
                break
            continue

        empty_streak = 0
        if top_score >= bot_score and top_mask is not None:
            side_used = top_hue or left_side or "DEF"
            win_type = classify_round_win_icon(top_mask, side_used)
            raw_slots.append(
                {
                    "roundNumber": r_num,
                    "winner": "left",
                    "winType": win_type,
                    "_conf": top_score - bot_score,
                }
            )
        elif bot_mask is not None:
            side_used = bot_hue or right_side or "ATK"
            win_type = classify_round_win_icon(bot_mask, side_used)
            raw_slots.append(
                {
                    "roundNumber": r_num,
                    "winner": "right",
                    "winType": win_type,
                    "_conf": bot_score - top_score,
                }
            )

    tl_left = sum(1 for item in raw_slots if item["winner"] == "left")
    tl_right = sum(1 for item in raw_slots if item["winner"] == "right")

    # DOUBLE-CHECK CROSS-VALIDATION: Timeline Win Counts <-> OCR Score Numbers
    double_verified = False
    final_left = ocr_left_score
    final_right = ocr_right_score

    if ocr_left_score is not None and ocr_right_score is not None:
        if tl_left == ocr_left_score and tl_right == ocr_right_score:
            double_verified = True
        elif expected_total is not None and len(raw_slots) == expected_total:
            # All rounds present; verify if 1 noisy cell flipped sides
            double_verified = abs(tl_left - ocr_left_score) <= 1
    elif len(raw_slots) > 0:
        # Repair missing OCR score from contiguous timeline icons!
        contiguous = all(
            raw_slots[i]["roundNumber"] == i + 1 for i in range(len(raw_slots))
        )
        if contiguous:
            final_left = final_left if final_left is not None else tl_left
            final_right = final_right if final_right is not None else tl_right
            double_verified = True

    cleaned_history = [
        {
            "roundNumber": item["roundNumber"],
            "winner": item["winner"],
            "winType": item["winType"],
        }
        for item in raw_slots
    ]
    return cleaned_history, final_left, final_right, double_verified


def detect_tab_box_fast(ocr: RapidOCR, frame: np.ndarray) -> dict[str, float] | None:
    """
    1ms OpenCV geometry + color-band gate for Valorant 16:9 TAB Scoreboard,
    confirmed with 1 fast rec-only check (~35ms) — zero heavy det CNN!
    """
    h, w = frame.shape[:2]
    if h < 360 or w < 640:
        return None
    aspect = w / float(h)
    if not (1.65 <= aspect <= 1.90):
        return None

    xl = 0.2979 * w
    tw = 0.4043 * w
    rh = 0.04444 * tw
    y_top0 = 0.3113 * h
    y_bot0 = 0.5287 * h

    # 1. Dark header strip & dark middle score divider check (1ms)
    hdr_strip = safe_crop(frame, int(xl + 0.05 * tw), int(0.286 * h), int(xl + 0.95 * tw), int(0.308 * h))
    mid_strip = safe_crop(frame, int(xl + 0.16 * tw), int(0.476 * h), int(xl + 0.95 * tw), int(0.522 * h))
    if hdr_strip.size == 0 or mid_strip.size == 0:
        return None
    if float(np.mean(hdr_strip)) > 75.0 or float(np.mean(mid_strip)) > 55.0:
        return None

    # 2. Top team block must have teal tint (G > R) & Bottom team block must have crimson tint (R > G)
    top_blk = safe_crop(frame, int(xl + 0.08 * tw), int(y_top0), int(xl + 0.92 * tw), int(y_top0 + 5 * rh))
    bot_blk = safe_crop(frame, int(xl + 0.08 * tw), int(y_bot0), int(xl + 0.92 * tw), int(y_bot0 + 5 * rh))
    if top_blk.size == 0 or bot_blk.size == 0:
        return None
    top_diff = float(np.mean(top_blk[:, :, 1].astype(np.float32) - top_blk[:, :, 2].astype(np.float32)))
    bot_diff = float(np.mean(bot_blk[:, :, 2].astype(np.float32) - bot_blk[:, :, 1].astype(np.float32)))
    if top_diff < 2.2 or bot_diff < 2.5:
        return None

    # 3. Fast rec-only header confirmation (~35ms): check "KDA" or "ULTIMATE" or "CREDS"
    y_h1, y_h2 = int(0.288 * h), int(0.309 * h)
    kda_hdr = rec_cell_fast(ocr, safe_crop(frame, int(xl + 0.50 * tw), y_h1, int(xl + 0.60 * tw), y_h2), target_h=30, tight=False).upper()
    ult_hdr = rec_cell_fast(ocr, safe_crop(frame, int(xl + 0.34 * tw), y_h1, int(xl + 0.46 * tw), y_h2), target_h=30, tight=False).upper()
    if ("KDA" not in kda_hdr and "KD" not in kda_hdr) and ("ULT" not in ult_hdr and "MAT" not in ult_hdr):
        creds_hdr = rec_cell_fast(ocr, safe_crop(frame, int(xl + 0.84 * tw), y_h1, int(xl + 0.94 * tw), y_h2), target_h=30, tight=False).upper()
        if "CRED" not in creds_hdr and "RED" not in creds_hdr:
            return None

    return {
        "x_left": xl,
        "table_w": tw,
        "row_h": rh,
        "y_top0": y_top0,
        "y_bot0": y_bot0,
        "y_hdr": 0.298 * h,
    }


def parse_valorant_tab_frame(
    frame: np.ndarray,
    ocr: RapidOCR,
    templates: ValorantTemplateLibrary,
    debug_out: pathlib.Path | None = None,
) -> dict[str, Any] | None:
    box = detect_tab_box_fast(ocr, frame)
    if not box:
        return None

    x_left = box["x_left"]
    table_w = box["table_w"]
    row_h = box["row_h"]
    y_top0 = box["y_top0"]
    y_bot0 = box["y_bot0"]
    y_hdr = box["y_hdr"]

    top_ys = [y_top0 + (i + 0.5) * row_h for i in range(5)]
    bot_ys = [y_bot0 + (i + 0.5) * row_h for i in range(5)]
    y_top_score = y_top0 + 5.0 * row_h + 0.52 * row_h
    y_bot_score = y_bot0 - 0.52 * row_h

    canvas = frame.copy() if debug_out is not None else None

    def mark(x1: float, y1: float, x2: float, y2: float, color: tuple[int, int, int], label: str = ""):
        if canvas is None:
            return
        cv2.rectangle(canvas, (int(x1), int(y1)), (int(x2), int(y2)), color, 1)
        if label:
            cv2.putText(canvas, label, (int(x1), max(12, int(y1) - 2)), cv2.FONT_HERSHEY_SIMPLEX, 0.35, color, 1, cv2.LINE_AA)

    def read_side_and_score(yc: float) -> tuple[str | None, int | None]:
        sy1, sy2 = int(yc - 0.42 * row_h), int(yc + 0.42 * row_h)
        side_crop = safe_crop(frame, int(x_left + 0.004 * table_w), sy1, int(x_left + 0.056 * table_w), sy2)
        side_txt = rec_cell_fast(ocr, side_crop, target_h=30, tight=False).upper()
        side = "ATK" if "ATK" in side_txt else ("DEF" if "DEF" in side_txt else None)
        scr_crop = safe_crop(frame, int(x_left + 0.056 * table_w), sy1, int(x_left + 0.112 * table_w), sy2)
        score = rec_digit_fast(ocr, scr_crop, max_val=50)
        return side, score

    left_side, ocr_left_score = read_side_and_score(y_top_score)
    right_side, ocr_right_score = read_side_and_score(y_bot_score)

    # Read & Double-Check Round History Timeline directly from TAB middle strip!
    # Note: timeline expects legacy x_left shifted by -0.058*table_w (spike badge margin)
    tl_x_left = x_left - 0.058 * table_w
    tl_table_w = table_w / 0.942
    round_history, left_score, right_score, double_verified = parse_tab_round_history(
        frame,
        tl_x_left,
        tl_table_w,
        y_top_score,
        y_bot_score,
        row_h,
        left_side,
        right_side,
        ocr_left_score,
        ocr_right_score,
    )

    players_out: list[dict[str, Any]] = []
    active_counts = {"L": 0, "R": 0}
    spike_holder_name: str | None = None

    for prefix, row_ys in (("L", top_ys), ("R", bot_ys)):
        # Pre-compute per-team row brightness & loadout presence for 10/10 Dead vs Alive detection!
        row_vs: list[float] = []
        row_lds: list[float] = []
        for yc in row_ys:
            ry1, ry2 = int(yc - 0.38 * row_h), int(yc + 0.38 * row_h)
            strip = safe_crop(frame, int(x_left + 0.08 * table_w), ry1, int(x_left + 0.33 * table_w), ry2)
            sv = float(cv2.cvtColor(strip, cv2.COLOR_BGR2HSV)[:, :, 2].mean()) if strip.size > 0 else 0.0
            loadout = safe_crop(frame, int(x_left + 0.64 * table_w), ry1, int(x_left + 0.80 * table_w), ry2)
            if loadout.size > 0:
                lg = cv2.cvtColor(loadout, cv2.COLOR_BGR2GRAY)
                bg_v = float(np.median(lg))
                ld = float(np.mean(lg > max(bg_v + 28.0, 70.0)))
            else:
                ld = 0.0
            row_vs.append(sv)
            row_lds.append(ld)
        max_team_v = max(row_vs) if row_vs else 1.0

        for idx, yc in enumerate(row_ys):
            pid = f"{prefix}{idx + 1}"
            y1 = int(yc - 0.42 * row_h)
            y2 = int(yc + 0.42 * row_h)

            # Spike badge sits immediately left of the portrait column!
            sp_x1, sp_x2 = int(x_left - 0.056 * table_w), int(x_left - 0.002 * table_w)
            has_spike = detect_spike_carrier_badge(safe_crop(frame, sp_x1, y1, sp_x2, y2))

            # Dead vs Alive: dead rows have empty loadout (ld < 0.015) AND dimmed strip brightness!
            sv = row_vs[idx]
            ld = row_lds[idx]
            is_alive = (ld >= 0.015) or (sv >= max_team_v * 0.84 and sv >= 34.0)

            p_cx = x_left + 0.022 * table_w
            p_half = 0.46 * row_h
            portrait_crop = safe_crop(
                frame, int(p_cx - p_half), int(yc - p_half), int(p_cx + p_half), int(yc + p_half)
            )
            agent_uid, agent_name, agent_conf = templates.match_agent_tab(portrait_crop)
            if (not agent_uid or agent_conf < 0.38) and portrait_crop.size > 0:
                # LAB-normalize dimmed dead-row portraits so agent still matches cleanly
                norm_p = _boost_lab_crop(portrait_crop, target_h=46, tight=False)
                uid2, nm2, conf2 = templates.match_agent_tab(norm_p)
                if uid2 and conf2 > agent_conf:
                    agent_uid, agent_name, agent_conf = uid2, nm2, conf2

            nm_crop = safe_crop(frame, int(x_left + 0.085 * table_w), y1, int(x_left + 0.335 * table_w), y2)
            raw_name = rec_cell_fast(ocr, nm_crop, target_h=36, tight=True)
            # Filter tiny OCR noise like "." or "a"
            if len(raw_name) <= 1:
                raw_name = ""

            if raw_name:
                by_name_uid, by_name_label = templates.lookup_agent_by_name(raw_name)
                if by_name_uid:
                    agent_uid, agent_name = by_name_uid, by_name_label

            row_active = bool(agent_uid or len(raw_name) >= 2 or sv >= 18.0)
            if not row_active:
                players_out.append({"id": pid, "active": False, "hasSpike": False})
                continue

            active_counts[prefix] += 1
            if has_spike:
                spike_holder_name = raw_name or agent_name or pid

            ult_crop = safe_crop(frame, int(x_left + 0.348 * table_w), y1, int(x_left + 0.440 * table_w), y2)
            ult_ready, ult_pts, ult_max = parse_ult_string(rec_cell_fast(ocr, ult_crop, target_h=36, tight=True))

            k_val = rec_digit_fast(ocr, safe_crop(frame, int(x_left + 0.472 * table_w), y1, int(x_left + 0.520 * table_w), y2))
            d_val = rec_digit_fast(ocr, safe_crop(frame, int(x_left + 0.528 * table_w), y1, int(x_left + 0.576 * table_w), y2))
            a_val = rec_digit_fast(ocr, safe_crop(frame, int(x_left + 0.584 * table_w), y1, int(x_left + 0.632 * table_w), y2))

            w_x1, w_x2 = int(x_left + 0.638 * table_w), int(x_left + 0.772 * table_w)
            sh_x1, sh_x2 = int(x_left + 0.772 * table_w), int(x_left + 0.822 * table_w)
            if is_alive:
                wpn_uid, wpn_name, _ = templates.match_weapon(safe_crop(frame, w_x1, y1, w_x2, y2))
                armor = detect_armor_tier(safe_crop(frame, sh_x1, y1, sh_x2, y2))
            else:
                wpn_uid, wpn_name, armor = None, None, 0

            cr_crop = safe_crop(frame, int(x_left + 0.858 * table_w), y1, int(x_left + 0.935 * table_w), y2)
            credits = parse_credits_string(rec_cell_fast(ocr, cr_crop, target_h=36, tight=True))

            mark(p_cx - p_half, yc - p_half, p_cx + p_half, yc + p_half, (80, 255, 140) if is_alive else (120, 120, 120), agent_name or "")
            mark(w_x1, y1, w_x2, y2, (255, 255, 255), wpn_name or "")

            patch: dict[str, Any] = {
                "id": pid,
                "active": True,
                "alive": is_alive,
                "armor": armor,
                "hasSpike": has_spike,
                "ultReady": ult_ready,
            }
            if raw_name:
                patch["name"] = raw_name
            if agent_uid:
                patch["agentId"] = agent_uid
            if ult_pts is not None:
                patch["ultPoints"] = ult_pts
            if ult_max is not None:
                patch["ultMax"] = ult_max
            if k_val is not None:
                patch["kills"] = k_val
            if d_val is not None:
                patch["deaths"] = d_val
            if a_val is not None:
                patch["assists"] = a_val
            if wpn_uid:
                patch["weaponId"] = wpn_uid
            if credits is not None:
                patch["credits"] = credits

            players_out.append(patch)

    if debug_out is not None and canvas is not None:
        cv2.imwrite(str(debug_out), canvas)
        print(f"[vision-3in1] TAB debug preview saved -> {debug_out}")

    left_cnt = active_counts["L"]
    right_cnt = active_counts["R"]
    if left_cnt == 0 and right_cnt == 0:
        return None

    status_bits = [f"TAB {left_cnt}v{right_cnt}"]
    if left_score is not None and right_score is not None:
        tag = " [2x-OK]" if double_verified else ""
        status_bits.append(f"{left_score}-{right_score}{tag}")
    if round_history:
        status_bits.append(f"R1-{round_history[-1]['roundNumber']}")
    if spike_holder_name:
        status_bits.append(f"Spike:{spike_holder_name}")

    payload: dict[str, Any] = {
        "source": "tab-auto-vision",
        "statusNote": " | ".join(status_bits),
        "leftActiveCount": max(1, left_cnt),
        "rightActiveCount": max(1, right_cnt),
        "players": players_out,
        "_doubleVerified": double_verified,
    }
    if round_history:
        payload["roundHistory"] = round_history
    if left_side:
        payload["leftSide"] = left_side
    if right_side:
        payload["rightSide"] = right_side
    if left_score is not None and right_score is not None:
        left_score, right_score = clamp_valorant_scores(left_score, right_score)
        payload["leftScore"] = left_score
        payload["rightScore"] = right_score
        payload["roundNumber"] = left_score + right_score + 1
        if is_valorant_match_decided(left_score, right_score):
            payload["matchEnded"] = True
    else:
        if left_score is not None:
            payload["leftScore"] = max(0, min(50, left_score))
        if right_score is not None:
            payload["rightScore"] = max(0, min(50, right_score))

    return payload


# ==============================================================================
# VALORANT / VCT OFFICIAL SCORE RULES (13 REGULATION, WIN BY 2 IN OVERTIME!)
# ==============================================================================
def clamp_valorant_scores(left: int, right: int) -> tuple[int, int]:
    ls = max(0, min(50, int(left)))
    rs = max(0, min(50, int(right)))
    if min(ls, rs) < 12:
        ls = min(13, ls)
        rs = min(13, rs)
    elif (ls - rs) > 2:
        ls = rs + 2
    elif (rs - ls) > 2:
        rs = ls + 2
    return ls, rs


def is_valorant_match_decided(left: int, right: int) -> bool:
    hi = max(left, right)
    lo = min(left, right)
    if lo >= 12:
        return hi >= 14 and (hi - lo) >= 2
    return hi >= 13


def _ocr_single_score_digit(roi: np.ndarray, ocr: RapidOCR) -> int | None:
    """High-contrast 3x inverted digit reader for thin Valorant top-HUD score numbers (0..50)."""
    if roi.size == 0:
        return None
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    up = cv2.resize(gray, None, fx=3.0, fy=3.0, interpolation=cv2.INTER_CUBIC)
    _, mask = cv2.threshold(up, 165, 255, cv2.THRESH_BINARY)
    inv = 255 - mask
    padded = cv2.copyMakeBorder(inv, 14, 14, 18, 18, cv2.BORDER_CONSTANT, value=255)
    res, _ = safe_ocr(ocr, padded)
    for item in (res or []):
        if len(item) < 2:
            continue
        txt = str(item[1]).strip().replace("O", "0").replace("o", "0").replace("l", "1").replace("I", "1")
        if txt.isdigit():
            val = int(txt)
            if 0 <= val <= 50:
                return val
    return None


# ==============================================================================
# SCREEN 3: IN-GAME LIVE SCORE, BUY/LIVE PHASE, SPIKE & ROUND CLOCK SYNC!
# ==============================================================================
def parse_ingame_top_clock(
    frame: np.ndarray,
    ocr: RapidOCR,
    prev_phase: str | None = None,
    prev_sec: int | None = None,
) -> dict[str, Any] | None:
    """
    Scans the top-center HUD strip (x: 0.36..0.64, y: 0.00..0.11 on 16:9) to auto-sync:
    - Live Team Scores (first to 13 regulation, Win by 2 in Overtime!)
    - Buy Phase vs Live Combat vs Spike Planted (with auto showTabOverview)
    - Exact Round Number & Countdown Clock (MM:SS)
    """
    h, w = frame.shape[:2]
    is_cropped_banner = (w / float(max(1, h))) > 3.5
    strip_y2 = int(0.95 * h) if is_cropped_banner else int(0.11 * h)
    strip_x1, strip_x2 = int(0.36 * w), int(0.64 * w)
    strip = safe_crop(frame, strip_x1, 0, strip_x2, strip_y2)
    if strip.size == 0:
        return None

    # 1. Check top-center crimson Spike Planted emblem (core + pulse peak)
    spike_y1 = int(0.08 * h) if is_cropped_banner else int(0.012 * h)
    spike_y2 = int(0.75 * h) if is_cropped_banner else int(0.074 * h)
    spike_roi = safe_crop(frame, int(0.476 * w), spike_y1, int(0.524 * w), spike_y2)
    b, g, r = cv2.split(spike_roi)
    red_ratio = float(
        np.mean(
            (r.astype(int) > 160)
            & (r.astype(int) - g.astype(int) > 70)
            & (r.astype(int) - b.astype(int) > 60)
        )
    )
    spike_planted = red_ratio >= 0.12

    # Fast path for standard 16:9 full-screen frames: 3 fixed rec-only crops (~120ms vs 16,000ms det CNN!)
    clock_match = None
    round_match = None
    top_left_score: int | None = None
    top_right_score: int | None = None
    buy_banner_txt = ""

    if not is_cropped_banner:
        clk_roi = safe_crop(frame, int(0.472 * w), int(0.015 * h), int(0.528 * w), int(0.068 * h))
        clk_txt = rec_cell_fast(ocr, clk_roi, target_h=40, tight=True)
        clock_match = CLOCK_RE.search(clk_txt)
        if clock_match or spike_planted:
            l_roi = safe_crop(frame, int(0.415 * w), int(0.014 * h), int(0.464 * w), int(0.068 * h))
            r_roi = safe_crop(frame, int(0.536 * w), int(0.014 * h), int(0.585 * w), int(0.068 * h))
            top_left_score = rec_digit_fast(ocr, l_roi, max_val=50)
            top_right_score = rec_digit_fast(ocr, r_roi, max_val=50)
            if top_left_score is not None and top_right_score is not None:
                top_left_score, top_right_score = clamp_valorant_scores(
                    top_left_score, top_right_score
                )
        elif not spike_planted:
            return None
    else:
        up_scale = 1.8
        up = cv2.resize(strip, None, fx=up_scale, fy=up_scale, interpolation=cv2.INTER_CUBIC)
        up_h, up_w = up.shape[:2]
        res, _ = safe_ocr(ocr, up)
        if not res and not spike_planted:
            return None

        joined = " ".join(str(item[1]) for item in (res or []) if len(item) >= 2)
        clock_match = CLOCK_RE.search(joined)
        round_match = ROUND_RE.search(joined)
        buy_banner_txt = joined.upper()

        left_candidates: list[tuple[float, int]] = []
        right_candidates: list[tuple[float, int]] = []
        center_x = up_w * 0.50
        for item in (res or []):
            if len(item) < 2:
                continue
            box = item[0]
            raw_txt = str(item[1]).strip()
            if ":" in raw_txt or "ROUND" in raw_txt.upper():
                continue
            norm_txt = raw_txt.replace("O", "0").replace("o", "0").replace("I", "1").replace("l", "1")
            if not norm_txt.isdigit():
                continue
            val = int(norm_txt)
            if not (0 <= val <= 50):
                continue
            xs = [pt[0] for pt in box]
            ys = [pt[1] for pt in box]
            cx = sum(xs) / max(1, len(xs))
            box_h = max(ys) - min(ys)
            if box_h < up_h * 0.14:
                continue
            if up_w * 0.10 <= cx <= up_w * 0.44:
                left_candidates.append((abs(cx - center_x), val))
            elif up_w * 0.56 <= cx <= up_w * 0.90:
                right_candidates.append((abs(cx - center_x), val))

        top_left_score = min(left_candidates, key=lambda t: t[0])[1] if left_candidates else None
        top_right_score = min(right_candidates, key=lambda t: t[0])[1] if right_candidates else None

        score_y1 = int(0.06 * h)
        score_y2 = int(0.78 * h)
        if (clock_match or spike_planted) and top_left_score is None:
            l_roi = safe_crop(frame, int(0.415 * w), score_y1, int(0.472 * w), score_y2)
            top_left_score = _ocr_single_score_digit(l_roi, ocr)
        if (clock_match or spike_planted) and top_right_score is None:
            r_roi = safe_crop(frame, int(0.528 * w), score_y1, int(0.585 * w), score_y2)
            top_right_score = _ocr_single_score_digit(r_roi, ocr)

        if top_left_score is not None and top_right_score is not None:
            top_left_score, top_right_score = clamp_valorant_scores(
                top_left_score, top_right_score
            )

    payload: dict[str, Any] = {
        "source": "clock-auto-vision",
    }
    found_any = False

    if spike_planted:
        payload["spikePlanted"] = True
        payload["phase"] = "spike"
        payload["showTabOverview"] = False
        payload["statusNote"] = "In-Game: SPIKE PLANTED"
        found_any = True

    if clock_match:
        mins, secs = int(clock_match.group(1)), int(clock_match.group(2))
        total_sec = mins * 60 + secs
        if 0 <= total_sec <= 300:
            explicit_buy = any(
                kw in buy_banner_txt for kw in ("BUY", "BELI", "SHOP", "BARRIER")
            )
            continued_buy = (
                prev_phase == "buy"
                and total_sec <= 60
                and (prev_sec is None or total_sec <= prev_sec + 1)
            )
            jumped_to_buy = (
                25 <= total_sec <= 60
                and (
                    prev_phase in ("spike", "round-end")
                    or (prev_sec is not None and prev_sec <= 5 and total_sec >= 25)
                )
            )
            is_buy = (explicit_buy and total_sec <= 90) or (total_sec <= 60 and (continued_buy or jumped_to_buy))
            payload["roundTimerSeconds"] = total_sec
            if not spike_planted:
                payload["phase"] = "buy" if is_buy else "combat"
                payload["showTabOverview"] = bool(is_buy)
                payload["roundTimerDuration"] = (
                    max(30, total_sec) if is_buy else max(100, total_sec)
                )
                payload["statusNote"] = (
                    f"{'BUY PHASE' if is_buy else 'LIVE'} {mins}:{secs:02d}"
                )
            found_any = True

    if round_match:
        r_num = int(round_match.group(1))
        if 1 <= r_num <= 99:
            payload["roundNumber"] = r_num
            found_any = True

    if top_left_score is not None and top_right_score is not None:
        payload["leftScore"] = top_left_score
        payload["rightScore"] = top_right_score
        # Mathematical double-check: in Valorant, current round is ALWAYS leftScore + rightScore + 1
        payload["roundNumber"] = top_left_score + top_right_score + 1
        if is_valorant_match_decided(top_left_score, top_right_score):
            payload["matchEnded"] = True
        base_note = str(payload.get("statusNote") or "LIVE")
        payload["statusNote"] = f"{base_note} | {top_left_score}-{top_right_score}"
        found_any = True

    return payload if found_any else None


# ==============================================================================
# 4. PASSIVE TOP-RIGHT KILLFEED OCR (LIVE KDA & ALIVE/DEAD WITHOUT HOLDING TAB!)
# ==============================================================================
def _clean_killfeed_name(raw_text: str) -> str:
    txt = re.sub(r"[^A-Za-z0-9 _.\-]", "", raw_text or "")
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


def _normalize_ign_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


def _sample_bar_team_color(strip_bgr: np.ndarray) -> tuple[str | None, float]:
    """
    Classifies the saturated background color behind a killfeed player name
    (immune to white letters by filtering out low-saturation white pixels).
    Returns ('red' | 'teal' | None, confidence_ratio).
    """
    if strip_bgr.size == 0 or strip_bgr.shape[0] < 4 or strip_bgr.shape[1] < 6:
        return None, 0.0
    hsv = cv2.cvtColor(strip_bgr, cv2.COLOR_BGR2HSV)
    h_ch, s_ch, v_ch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    # Ignore bright white text letters (S < 55) and dark shadows (V < 65)
    colored = (s_ch >= 55) & (v_ch >= 65)
    total_px = float(strip_bgr.shape[0] * strip_bgr.shape[1])
    red_px = float(np.sum(colored & ((h_ch <= 16) | (h_ch >= 162))))
    teal_px = float(np.sum(colored & (h_ch >= 55) & (h_ch <= 136)))
    red_ratio = red_px / max(1.0, total_px)
    teal_ratio = teal_px / max(1.0, total_px)
    if red_ratio >= 0.18 and red_ratio > teal_ratio * 1.4:
        return "red", red_ratio
    if teal_ratio >= 0.18 and teal_ratio > red_ratio * 1.4:
        return "teal", teal_ratio
    return None, max(red_ratio, teal_ratio)


def parse_killfeed_frame(
    frame_bgr: np.ndarray,
    ocr: RapidOCR,
    templates: ValorantTemplateLibrary,
) -> list[dict[str, Any]]:
    """
    OCR-anchored + Dual-Color-Verified Top-Right Killfeed parser (zero TAB required!).
    1. Runs ONE fast upscaled RapidOCR pass on the top-right killfeed zone.
    2. Groups player-name detections into horizontal kill rows (Killer left <-> Victim right).
    3. Verifies opposing Valorant team bar colors behind Killer & Victim names (immune to green/red maps!).
    4. Extracts Weapon icon between Killer & Victim and Agent portraits flanking each side.
    """
    fh, fw = frame_bgr.shape[:2]
    if fh < 28 or fw < 140:
        return []

    is_precropped = fh <= 320 and fw <= 900
    if is_precropped:
        roi = frame_bgr
    else:
        rx1, rx2 = int(fw * 0.64), int(fw * 0.997)
        ry1, ry2 = int(fh * 0.068), int(fh * 0.365)
        roi = frame_bgr[ry1:ry2, rx1:rx2]

    rh, rw = roi.shape[:2]
    if rh < 14 or rw < 80:
        return []

    scale = 3 if rh < 240 else 2
    up = cv2.resize(roi, (rw * scale, rh * scale), interpolation=cv2.INTER_CUBIC)
    res, _ = safe_ocr(ocr, up)
    if not res:
        return []

    # Collect valid ASCII player name boxes in ROI coordinates
    tokens: list[dict[str, Any]] = []
    for item in res:
        if len(item) < 2:
            continue
        box, raw_txt = item[0], str(item[1])
        conf = float(item[2]) if len(item) >= 3 and isinstance(item[2], (int, float)) else 0.8
        cleaned = _clean_killfeed_name(raw_txt)
        # Reject non-ASCII icon hallucinations, empty strings, or low-confidence noise
        if len(cleaned) < 2 or conf < 0.55:
            continue
        xs = [pt[0] / scale for pt in box]
        ys = [pt[1] / scale for pt in box]
        x1, x2 = min(xs), max(xs)
        y1, y2 = min(ys), max(ys)
        th = max(4.0, y2 - y1)
        # Killfeed font height is compact (~7..28px in ROI)
        if th > max(32.0, rh * 0.28):
            continue
        tokens.append(
            {
                "text": cleaned,
                "x1": x1,
                "x2": x2,
                "y1": y1,
                "y2": y2,
                "cy": (y1 + y2) * 0.5,
                "th": th,
                "conf": conf,
            }
        )

    if len(tokens) < 2:
        return []

    # Cluster tokens into horizontal kill rows by vertical center `cy`
    tokens.sort(key=lambda t: t["cy"])
    rows: list[list[dict[str, Any]]] = []
    for tok in tokens:
        placed = False
        for row in rows:
            avg_cy = sum(r["cy"] for r in row) / len(row)
            avg_th = sum(r["th"] for r in row) / len(row)
            if abs(tok["cy"] - avg_cy) <= max(6.0, avg_th * 0.72):
                row.append(tok)
                placed = True
                break
        if not placed:
            rows.append([tok])

    events: list[dict[str, Any]] = []
    for row in rows[:6]:
        if len(row) < 2:
            continue
        row.sort(key=lambda t: t["x1"])

        # Find the widest horizontal gap in the row — that gap ALWAYS holds the weapon + headshot icons!
        best_gap = -1.0
        split_idx = -1
        avg_th = sum(t["th"] for t in row) / len(row)
        for i in range(len(row) - 1):
            gap = row[i + 1]["x1"] - row[i]["x2"]
            if gap > best_gap:
                best_gap = gap
                split_idx = i

        # Require a realistic weapon-icon gap (>= 2.2x text height) between Killer name & Victim name
        if split_idx < 0 or best_gap < max(26.0, avg_th * 2.2):
            continue

        left_group = row[: split_idx + 1]
        right_group = row[split_idx + 1 :]

        # Keep tokens belonging to the main Killer / Victim clusters (drop far-away unrelated UI text)
        killer_name = _clean_killfeed_name(" ".join(t["text"] for t in left_group))
        victim_name = _clean_killfeed_name(" ".join(t["text"] for t in right_group))
        if len(killer_name) < 2 or len(victim_name) < 2:
            continue

        lx1 = int(max(0, round(left_group[0]["x1"])))
        lx2 = int(min(rw, round(left_group[-1]["x2"])))
        rx1_t = int(max(0, round(right_group[0]["x1"])))
        rx2_t = int(min(rw, round(right_group[-1]["x2"])))
        row_cy = sum(t["cy"] for t in row) / len(row)
        bar_half_h = max(8, int(round(avg_th * 1.15)))
        by1 = max(0, int(round(row_cy - bar_half_h)))
        by2 = min(rh, int(round(row_cy + bar_half_h)))
        bh = by2 - by1
        if bh < 10:
            continue

        # Dual-Color Verification: Killer strip and Victim strip MUST have opposing saturated team colors!
        k_pad = max(3, int(avg_th * 0.4))
        k_bg = roi[by1:by2, max(0, lx1 - k_pad) : min(rw, lx2 + k_pad)]
        v_bg = roi[by1:by2, max(0, rx1_t - k_pad) : min(rw, rx2_t + k_pad)]
        killer_color, _ = _sample_bar_team_color(k_bg)
        victim_color, _ = _sample_bar_team_color(v_bg)

        if not killer_color or not victim_color or killer_color == victim_color:
            continue

        # Weapon icon matching strictly between Killer name right edge and Victim name left edge
        weapon_id: str | None = None
        weapon_name: str | None = None
        w_x1 = min(rw - 4, lx2 + max(3, int(bh * 0.16)))
        # Exclude the rightmost ~1.4*bh headshot/wallbang symbols & victim slash
        w_x2 = max(w_x1 + 6, rx1_t - max(10, int(bh * 1.35)))
        if w_x2 - w_x1 >= max(16, int(bh * 1.2)):
            w_crop = roi[by1:by2, w_x1:w_x2]
            wid, wname, wsc = templates.match_weapon(w_crop)
            if wsc >= 0.30:
                weapon_id, weapon_name = wid, wname

        # Killer & Victim Agent Portraits flanking the text names
        port_w = max(16, int(round(bh * 1.55)))
        k_px1 = max(0, lx1 - port_w - max(2, int(bh * 0.12)))
        k_px2 = max(k_px1 + 10, lx1 - max(1, int(bh * 0.08)))
        v_px1 = min(rw - 10, rx2_t + max(1, int(bh * 0.08)))
        v_px2 = min(rw, v_px1 + port_w)

        k_aid, k_aname, k_asc = templates.match_agent_pick_banner(
            roi[by1:by2, k_px1:k_px2], is_right=False
        )
        v_aid, v_aname, v_asc = templates.match_agent_pick_banner(
            roi[by1:by2, v_px1:v_px2], is_right=True
        )
        if k_asc < 0.32:
            k_aid, k_aname = None, None
        if v_asc < 0.32:
            v_aid, v_aname = None, None

        events.append(
            {
                "killerName": killer_name,
                "victimName": victim_name,
                "killerAgentId": k_aid,
                "killerAgentName": k_aname,
                "victimAgentId": v_aid,
                "victimAgentName": v_aname,
                "weaponId": weapon_id,
                "weaponName": weapon_name,
                "killerColor": killer_color,
                "victimColor": victim_color,
            }
        )

    return events


class KillfeedDeduplicator:
    """
    2-frame confirmation + 14-second cooldown deduplicator so every killfeed banner
    triggers exactly ONCE per kill (zero double-counting while banner lingers ~6-8s).
    """

    def __init__(self, cooldown_sec: float = 14.0) -> None:
        self._cooldown = cooldown_sec
        self._pending: dict[tuple[str, str], int] = {}
        self._emitted_at: dict[tuple[str, str], float] = {}
        self._round_num: int = 1
        self._seq: int = 0

    def reset_for_round(self, round_number: int) -> None:
        if round_number != self._round_num:
            self._round_num = round_number
            self._pending.clear()
            self._emitted_at.clear()

    def _event_key(self, ev: dict[str, Any]) -> tuple[str, str]:
        k = _normalize_ign_key(ev.get("killerName", "")) or str(ev.get("killerAgentId") or "")
        v = _normalize_ign_key(ev.get("victimName", "")) or str(ev.get("victimAgentId") or "")
        return (k, v)

    def update(
        self, raw_events: list[dict[str, Any]], now: float, round_number: int
    ) -> list[dict[str, Any]]:
        self.reset_for_round(round_number)
        current_keys: set[tuple[str, str]] = set()
        confirmed_new: list[dict[str, Any]] = []

        for ev in raw_events:
            key = self._event_key(ev)
            if not key[0] or not key[1] or key[0] == key[1]:
                continue
            current_keys.add(key)

            last_ts = self._emitted_at.get(key)
            if last_ts is not None and (now - last_ts) < self._cooldown:
                # Refresh timestamp while banner is still visible on screen so it won't re-fire
                self._emitted_at[key] = now
                continue

            hits = self._pending.get(key, 0) + 1
            self._pending[key] = hits
            if hits >= 2:
                self._pending.pop(key, None)
                self._emitted_at[key] = now
                self._seq += 1
                confirmed_new.append(
                    {
                        **ev,
                        "eventId": f"kf-r{round_number}-{self._seq}-{key[0][:10]}-{key[1][:10]}",
                        "roundNumber": round_number,
                    }
                )

        # Clear pending counts for bars that vanished after only 1 frame (single-frame glitch)
        for stale_key in list(self._pending.keys()):
            if stale_key not in current_keys:
                self._pending.pop(stale_key, None)

        return confirmed_new


# ==============================================================================
# MAIN ENGINE LOOP & CLI
# ==============================================================================
def build_frame_source(args: argparse.Namespace) -> FrameSource:
    if args.mode == "obs-ws":
        print(
            f"[vision-3in1] Capture: OBS WebSocket ({args.obs_host}:{args.obs_port}, source='{args.obs_source}') [100% Vanguard-Safe]"
        )
        return ObsWebSocketFrameSource(
            args.obs_host, args.obs_port, args.obs_password, args.obs_source
        )
    if args.mode == "virtualcam":
        print(f"[vision-3in1] Capture: VirtualCam / Capture Card #{args.camera} [100% Vanguard-Safe]")
        return VirtualCamFrameSource(args.camera)
    print(f"[vision-3in1] Capture: Desktop Screen Monitor #{args.monitor} [Read-Only mss]")
    return ScreenFrameSource(args.monitor)


def run_engine(args: argparse.Namespace) -> int:
    # Disable 180-deg angle classifier (Valorant HUD is always upright) & cap ONNX threads to prevent fighting Valorant CPU!
    ocr = RapidOCR(use_cls=False, intra_op_num_threads=2, inter_op_num_threads=1)
    api_key = (args.key or os.environ.get("OBS_ACCESS_KEY") or "").strip()
    auth_headers = {"X-Overlay-Key": api_key} if api_key else {}
    templates = ValorantTemplateLibrary(args.server, api_key=api_key)
    pick_endpoint = f"{args.server.rstrip('/')}/api/agent-pick/telemetry"
    ingame_endpoint = f"{args.server.rstrip('/')}/api/ingame/telemetry"
    lobby_endpoint = f"{args.server.rstrip('/')}/api/lobby/telemetry"

    # Test single image automatically against all 4 detectors!
    if args.image:
        img = cv2.imread(args.image)
        if img is None:
            print(f"[error] Could not read image: {args.image}", file=sys.stderr)
            return 1
        out_img = SCRIPT_DIR / "calibration-preview.png"

        lobby_data = parse_custom_lobby_frame(img, ocr, templates, debug_out=out_img)
        if lobby_data:
            print("[vision-3in1] Detected Screen: CUSTOM GAME LOBBY")
            print(json.dumps(lobby_data, indent=2))
            if args.push:
                res = requests.post(
                    lobby_endpoint, json=lobby_data, headers=auth_headers, timeout=3
                )
                print(f"[vision-3in1] Pushed -> {lobby_endpoint} (HTTP {res.status_code})")
            return 0

        pick_data = parse_agent_select_frame(img, ocr, templates, debug_out=out_img)
        if pick_data:
            print("[vision-3in1] Detected Screen: AGENT SELECT")
            print(json.dumps(pick_data, indent=2))
            if args.push:
                res = requests.post(
                    pick_endpoint, json=pick_data, headers=auth_headers, timeout=3
                )
                print(f"[vision-3in1] Pushed -> {pick_endpoint} (HTTP {res.status_code})")
            return 0

        tab_data = parse_valorant_tab_frame(img, ocr, templates, debug_out=out_img)
        if tab_data:
            verified = tab_data.pop("_doubleVerified", False)
            print(
                f"[vision-3in1] Detected Screen: IN-GAME TAB SCOREBOARD (Double-Check: {'VERIFIED' if verified else 'PARTIAL'})"
            )
            print(json.dumps(tab_data, indent=2))
            if args.push:
                res = requests.post(
                    ingame_endpoint, json=tab_data, headers=auth_headers, timeout=3
                )
                print(f"[vision-3in1] Pushed -> {ingame_endpoint} (HTTP {res.status_code})")
            return 0

        clock_data = parse_ingame_top_clock(img, ocr)
        kf_events = parse_killfeed_frame(img, ocr, templates)
        if clock_data or kf_events:
            out_payload: dict[str, Any] = dict(clock_data or {})
            if kf_events:
                out_payload["killEvents"] = [
                    {**ev, "eventId": f"img-kf-{idx+1}", "roundNumber": out_payload.get("roundNumber", 1)}
                    for idx, ev in enumerate(kf_events)
                ]
            label = (
                "IN-GAME LIVE CLOCK + KILLFEED"
                if clock_data and kf_events
                else "IN-GAME KILLFEED"
                if kf_events
                else "IN-GAME LIVE CLOCK"
            )
            print(f"[vision-3in1] Detected Screen: {label}")
            print(json.dumps(out_payload, indent=2))
            if args.push:
                res = requests.post(
                    ingame_endpoint, json=out_payload, headers=auth_headers, timeout=3
                )
                print(f"[vision-3in1] Pushed -> {ingame_endpoint} (HTTP {res.status_code})")
            return 0

        print("[vision-3in1] No Valorant Agent Select, TAB, Killfeed, or Live Clock detected in image.")
        return 2

    source = build_frame_source(args)
    if args.calibrate:
        frame = source.grab()
        source.close()
        if frame is None:
            print("[error] Failed to capture frame.", file=sys.stderr)
            return 1
        out = SCRIPT_DIR / "calibration-preview.png"
        detected = (
            parse_agent_select_frame(frame, ocr, templates, debug_out=out)
            or parse_valorant_tab_frame(frame, ocr, templates, debug_out=out)
            or parse_ingame_top_clock(frame, ocr)
        )
        print("[vision-3in1] Detected:" if detected else "[vision-3in1] No active Valorant HUD screen.", detected)
        return 0

    session = requests.Session()
    if auth_headers:
        session.headers.update(auth_headers)
    last_pick_json = ""
    pending_pick_sig = ""
    last_lobby_json = ""
    last_tab_json = ""
    pending_tab_sig = ""
    last_clock_val: tuple[str | None, int | None] = (None, None)
    pending_clock_jump: tuple[str | None, int | None] = (None, None)
    last_top_score: tuple[int, int] | None = None
    pending_top_score: tuple[int, int] | None = None
    spike_miss_streak = 0
    last_clock_ts = 0.0
    same_sec_streak = 0
    last_sent_at = 0.0
    last_known_round = 1
    killfeed_tracker = KillfeedDeduplicator(cooldown_sec=14.0)
    frame_interval = 1.0 / max(0.5, args.fps)

    print("[vision-3in1] Auto-Engine Running with DOUBLE-CHECK Verification! Tracks:")
    print("  1. Agent Select (Live hovers, Green/Red Lock-In animations, Map & 60s Timer)")
    print("  2. In-Game TAB Scoreboard (Agents, Round History Win/Loss + Icons, Spike, KDA, Auto-DB)")
    print("  3. In-Game Buy Phase & Round Countdown Clock (with glitch filter & pause freeze)")
    print("  4. In-Game Top-Right Killfeed OCR (Live K/D, Alive/Dead & Weapon updates without TAB!)")

    last_pick_check_at = 0.0
    try:
        while True:
            t0 = time.perf_counter()
            frame = source.grab()
            now = time.time()

            if frame is not None:
                # 1. Check TAB Scoreboard first (1ms OpenCV gate + ~2.2s full rec-only when TAB is open!)
                tab_data = parse_valorant_tab_frame(frame, ocr, templates)
                if tab_data:
                    double_ok = bool(tab_data.pop("_doubleVerified", False))
                    tab_data["source"] = f"tab-{args.mode}"
                    ser = json.dumps(tab_data, sort_keys=True)
                    # Push immediately when TAB is clearly read (<=2.5s latency!) so dead/KDA/ult updates hit OBS right away!
                    active_total = int(tab_data.get("leftActiveCount", 0)) + int(tab_data.get("rightActiveCount", 0))
                    confirmed = double_ok or active_total >= 4
                    if confirmed and (ser != last_tab_json or (now - last_sent_at) >= 1.8):
                        try:
                            r = session.post(ingame_endpoint, json=tab_data, timeout=2.0)
                            if r.ok:
                                last_tab_json = ser
                                last_sent_at = now
                                print(f"[TAB] {tab_data['statusNote']} ({(time.perf_counter()-t0)*1000:.0f}ms)")
                        except requests.RequestException:
                            pass
                else:
                    # 2. Fast In-Game Live Clock / Score / Spike (~120ms!) + Top-Right Killfeed (~2ms when idle!)
                    prev_phase, prev_sec = last_clock_val
                    clock_data = parse_ingame_top_clock(
                        frame, ocr, prev_phase=prev_phase, prev_sec=prev_sec
                    )
                    if clock_data:
                        cur_phase = clock_data.get("phase")
                        cur_sec = clock_data.get("roundTimerSeconds")

                        # 1) 2-frame Spike debounce: prevent flashing crimson pulses from falsely dropping out of Spike phase
                        if prev_phase == "spike" and cur_phase != "spike":
                            spike_miss_streak += 1
                            if spike_miss_streak < 2:
                                cur_phase = "spike"
                                clock_data["phase"] = "spike"
                                clock_data["spikePlanted"] = True
                                clock_data["showTabOverview"] = False
                        else:
                            spike_miss_streak = 0

                        # 2) 2-frame Consensus on Live Top-HUD Score (plus non-fighting manual override!)
                        raw_ls = clock_data.pop("leftScore", None)
                        raw_rs = clock_data.pop("rightScore", None)
                        score_changed = False
                        if raw_ls is not None and raw_rs is not None:
                            cand_score = (int(raw_ls), int(raw_rs))
                            if cand_score != last_top_score:
                                if pending_top_score == cand_score:
                                    clock_data["leftScore"] = cand_score[0]
                                    clock_data["rightScore"] = cand_score[1]
                                    last_top_score = cand_score
                                    pending_top_score = None
                                    score_changed = True
                                else:
                                    pending_top_score = cand_score
                            else:
                                pending_top_score = None

                        # 3) Double-check large unexpected clock jumps (>= 6s within same phase) across 2 frames
                        valid_transition = (
                            prev_phase != cur_phase
                            or prev_sec is None
                            or cur_sec is None
                            or (0 <= (prev_sec - cur_sec) <= 5)
                            or (cur_sec >= 90 and prev_sec <= 10)
                            or (25 <= cur_sec <= 45 and prev_sec <= 5)
                        )
                        if not valid_transition and not score_changed:
                            if pending_clock_jump != (cur_phase, cur_sec):
                                pending_clock_jump = (cur_phase, cur_sec)
                                clock_data = None
                            else:
                                pending_clock_jump = (None, None)
                        else:
                            pending_clock_jump = (None, None)

                    if clock_data and isinstance(clock_data.get("roundNumber"), int):
                        last_known_round = int(clock_data["roundNumber"])
                    if clock_data and clock_data.get("phase") == "buy":
                        killfeed_tracker.reset_for_round(last_known_round)

                    # 3. Passive Top-Right Killfeed OCR (works continuously even when TAB is NOT held!)
                    raw_kf = parse_killfeed_frame(frame, ocr, templates)
                    new_kf_events = killfeed_tracker.update(
                        raw_kf, now, last_known_round
                    )

                    if clock_data or new_kf_events:
                        send_payload: dict[str, Any] = dict(clock_data or {})
                        cur_phase = send_payload.get("phase")
                        cur_sec = send_payload.get("roundTimerSeconds")
                        if cur_sec is not None and prev_sec == cur_sec:
                            same_sec_streak += 1
                        else:
                            same_sec_streak = 0

                        is_paused = (
                            cur_sec is not None
                            and cur_sec > 0
                            and same_sec_streak >= 3
                            and (now - last_clock_ts) >= 2.0
                        )
                        if is_paused:
                            send_payload["timerPaused"] = True

                        elapsed_since = max(0.0, now - last_clock_ts)
                        predicted_sec = (
                            max(0, round(prev_sec - elapsed_since))
                            if prev_sec is not None and not is_paused
                            else None
                        )
                        drifted = (
                            prev_phase != cur_phase
                            or predicted_sec is None
                            or cur_sec is None
                            or abs(cur_sec - predicted_sec) >= 1
                            or is_paused
                            or ("leftScore" in send_payload)
                            or bool(new_kf_events)
                        )
                        if prev_phase == cur_phase and "leftScore" not in send_payload:
                            send_payload.pop("showTabOverview", None)
                        if new_kf_events:
                            send_payload["killEvents"] = new_kf_events
                            kf_summary = ", ".join(
                                f"{e.get('killerName') or e.get('killerAgentName') or '?'} -> {e.get('victimName') or e.get('victimAgentName') or '?'}"
                                for e in new_kf_events
                            )
                            send_payload["statusNote"] = f"KILLFEED: {kf_summary}"
                        if drifted or (now - last_sent_at) >= 3.0:
                            try:
                                send_payload["source"] = (
                                    f"killfeed-{args.mode}"
                                    if new_kf_events
                                    else f"clock-{args.mode}"
                                )
                                r = session.post(ingame_endpoint, json=send_payload, timeout=1.5)
                                if r.ok:
                                    if clock_data:
                                        last_clock_val = (cur_phase, cur_sec)
                                        if prev_sec != cur_sec or prev_phase != cur_phase:
                                            last_clock_ts = now
                                    last_sent_at = now
                                    if new_kf_events:
                                        print(f"[KILLFEED] {send_payload['statusNote']}")
                            except requests.RequestException:
                                pass
                    elif (now - last_pick_check_at) >= 1.5:
                        # 4. Custom Lobby Roster & Agent Select check ONLY when not in-game (~70ms fast gate!)
                        last_pick_check_at = now
                        lobby_data = parse_custom_lobby_frame(frame, ocr, templates)
                        if lobby_data:
                            lobby_data["source"] = f"lobby-{args.mode}"
                            ser = json.dumps(lobby_data, sort_keys=True)
                            if ser != last_lobby_json or (now - last_sent_at) >= 3.0:
                                try:
                                    r = session.post(lobby_endpoint, json=lobby_data, timeout=2.0)
                                    if r.ok:
                                        last_lobby_json = ser
                                        last_sent_at = now
                                        print(f"[LOBBY] {lobby_data['statusNote']} ({(time.perf_counter()-t0)*1000:.0f}ms)")
                                except requests.RequestException:
                                    pass
                        else:
                            h, w = frame.shape[:2]
                            hdr_l = rec_cell_fast(ocr, safe_crop(frame, int(0.24 * w), int(0.02 * h), int(0.42 * w), int(0.09 * h)), target_h=36, tight=False).upper()
                            hdr_r = rec_cell_fast(ocr, safe_crop(frame, int(0.58 * w), int(0.02 * h), int(0.76 * w), int(0.09 * h)), target_h=36, tight=False).upper()
                            hdr_both = f"{hdr_l} {hdr_r}"
                            if "DEFEND" in hdr_both and "ATTACK" in hdr_both:
                                pick_data = parse_agent_select_frame(frame, ocr, templates)
                                if pick_data:
                                    pick_data["source"] = f"pick-{args.mode}"
                                    pick_sig = json.dumps(
                                        [
                                            (p["id"], p.get("agentId"), p.get("pickStatus"))
                                            for p in pick_data.get("players", [])
                                        ],
                                        sort_keys=True,
                                    )
                                    pick_confirmed = (not last_pick_json) or (pick_sig == pending_pick_sig)
                                    pending_pick_sig = pick_sig
                                    ser = json.dumps(pick_data, sort_keys=True)
                                    if pick_confirmed and (ser != last_pick_json or (now - last_sent_at) >= 1.5):
                                        try:
                                            r = session.post(pick_endpoint, json=pick_data, timeout=2.0)
                                            if r.ok:
                                                last_pick_json = ser
                                                last_sent_at = now
                                                print(f"[PICK] {pick_data['statusNote']}")
                                        except requests.RequestException:
                                            pass
                            elif (now - last_sent_at) >= 5.0:
                                try:
                                    session.post(
                                        ingame_endpoint,
                                        json={
                                            "source": f"auto-{args.mode}",
                                            "statusNote": "4-in-1 Ready (Lobby / Pick / Buy Clock / TAB)",
                                        },
                                        timeout=1.5,
                                    )
                                    last_sent_at = now
                                except requests.RequestException:
                                    pass

            elapsed = time.perf_counter() - t0
            sleep_for = frame_interval - elapsed
            if sleep_for > 0:
                time.sleep(sleep_for)
    finally:
        source.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="3-in-1 Full-Auto Vanguard-Safe Vision Engine (Agent Select + TAB + Buy/Round Clock)"
    )
    parser.add_argument(
        "--mode",
        choices=["obs-ws", "virtualcam", "screen"],
        default="obs-ws",
    )
    parser.add_argument("--obs-host", default="127.0.0.1")
    parser.add_argument("--obs-port", type=int, default=4455)
    parser.add_argument("--obs-password", default="")
    parser.add_argument("--obs-source", default="VALORANT")
    parser.add_argument("--camera", type=int, default=0)
    parser.add_argument("--monitor", type=int, default=1)
    parser.add_argument("--server", default="http://localhost:3080")
    parser.add_argument("--key", default="", help="Private OBS_ACCESS_KEY for authenticated servers")
    parser.add_argument("--fps", type=float, default=1.5, help="Passive scan rate (default: 1.5 FPS)")
    parser.add_argument("--calibrate", action="store_true")
    parser.add_argument("--image", default="", help="Test 3-in-1 engine on an existing screenshot")
    parser.add_argument("--push", action="store_true", help="With --image, push parsed result to OBS overlay")
    args = parser.parse_args()
    try:
        return run_engine(args)
    except KeyboardInterrupt:
        print("\n[vision-3in1] Stopped.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
