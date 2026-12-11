import React from "react";

/**
 * Original geometric hexagonal broadcast crest (replaces VCT Spark emblem).
 */
export function OriginalBroadcastEmblem({
  className = "w-24 h-24",
  color = "#FFFFFF",
  accent = "#f5b82e",
}: {
  className?: string;
  color?: string;
  accent?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Broadcast Crest"
    >
      {/* Outer beveled hexagon frame */}
      <polygon
        points="60,8 106,34 106,86 60,112 14,86 14,34"
        stroke={color}
        strokeOpacity="0.28"
        strokeWidth="3"
        fill="none"
      />
      {/* Dynamic twin blades forming an original diamond shield */}
      <polygon points="60,18 92,48 77,60 60,42 43,60 28,48" fill={color} />
      <polygon points="60,102 92,72 77,60 60,78 43,60 28,72" fill={color} fillOpacity="0.82" />
      {/* Center gold tactical diamond core */}
      <polygon points="60,49 71,60 60,71 49,60" fill={accent} />
    </svg>
  );
}

/**
 * Original minimal geometric shield emblem for default tournament branding.
 */
export function DefaultTournamentLogo({
  className = "w-24 h-24",
  color = "#FFFFFF",
  accent = "#f5b82e",
}: {
  className?: string;
  color?: string;
  accent?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Tournament Emblem"
    >
      <path
        d="M60 12L102 28V62C102 86 83 102 60 110C37 102 18 86 18 62V28L60 12Z"
        stroke={color}
        strokeWidth="5"
        strokeOpacity="0.85"
      />
      <path
        d="M60 26L88 37V60C88 76 75 88 60 95C45 88 32 76 32 60V37L60 26Z"
        fill={accent}
        fillOpacity="0.16"
        stroke={accent}
        strokeWidth="3"
      />
      <polygon points="60,40 74,58 60,78 46,58" fill={color} />
    </svg>
  );
}

export function TeamLogoDisplay({
  logoUrl,
  teamName,
  accentColor,
  sizeClass = "w-20 h-20",
  compact = false,
}: {
  logoUrl: string | null;
  teamName: string;
  accentColor: string;
  sizeClass?: string;
  compact?: boolean;
}) {
  if (logoUrl) {
    return (
      <div className={`${sizeClass} flex items-center justify-center shrink-0`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={teamName}
          className="max-h-full max-w-full object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.55)]"
        />
      </div>
    );
  }

  // Crisp original esports shield emblem when team has no uploaded logo (clean icon, no redundant giant letter)
  return (
    <div
      className={`${sizeClass} relative flex items-center justify-center shrink-0`}
      aria-label={teamName}
      title={teamName}
    >
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full"
        fill="none"
        style={{ filter: `drop-shadow(0 2px 8px ${accentColor}44)` }}
      >
        {/* Sculpted Tactical Shield Body */}
        <path
          d="M50 8L86 22V52C86 73 70 86 50 93C30 86 14 73 14 52V22L50 8Z"
          fill="#0a0f1d"
          stroke={accentColor}
          strokeWidth={compact ? 5.5 : 4.5}
          strokeLinejoin="round"
        />
        {/* Inner Diagonal Facet */}
        <path
          d="M50 17L76 27V51C76 67 64 77 50 83C36 77 24 67 24 51V27L50 17Z"
          fill={accentColor}
          fillOpacity="0.16"
        />
        {/* Sharp Twin-Wing Esports Crest */}
        <polygon
          points="50,27 70,47 59,54 50,43 41,54 30,47"
          fill={accentColor}
        />
        <polygon
          points="50,74 64,58 56,54 50,62 44,54 36,58"
          fill="#FFFFFF"
          fillOpacity="0.92"
        />
      </svg>
    </div>
  );
}
