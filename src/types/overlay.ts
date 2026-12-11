export type BestOfFormat = 1 | 3 | 5;
export type TeamSide = "ATK" | "DEF";
export type PickStatus = "empty" | "picking" | "locked";
export type MatchResultOverride = "auto" | "WIN" | "LOSS" | "DRAW";
export type ResolvedMatchResult = "WIN" | "LOSS" | "DRAW";
export type TimerDisplayFormat = "seconds" | "mmss";

export type InGamePhase = "buy" | "combat" | "spike" | "round-end";
export type RoundWinType = "elim" | "detonated" | "defused" | "time";
export type SeriesMapStatus = "completed" | "current" | "next" | "decider";
export type MapPickerSide = "left" | "right" | "decider";
export type BroadcastBannerType = "timeout" | "ace" | "round-win";

export interface BroadcastBannerState {
  type: BroadcastBannerType;
  team: "left" | "right";
  /** Side (ATK/DEF) the team played when triggering the banner (preserved across R12/OT side swap) */
  side?: TeamSide;
  triggeredAt: number;
  durationMs: number | null;
  roundNumber?: number;
}

export interface SponsorSlide {
  id: string;
  label: string;
  sublabel: string;
  logoUrl: string | null;
  kind: "event" | "sponsor";
}

export interface MapVetoBan {
  id: string;
  team: "left" | "right";
  mapId: string | null;
}

export interface MapVetoPick {
  id: string;
  mapId: string | null;
  pickedBy: "left" | "right" | "decider";
  /** Which team starts on DEF on this map (opponent starts on ATK) */
  defTeam: "left" | "right";
}

export interface MapVetoState {
  firstTurn: "left" | "right";
  bans: MapVetoBan[];
  picks: MapVetoPick[];
  /** Zero-based index inside picks[] currently being played */
  activeMapIndex: number;
}

export interface SeriesMapEntry {
  id: string;
  mapName: string;
  status: SeriesMapStatus;
  pickedBy: MapPickerSide;
  leftScore: number | null;
  rightScore: number | null;
}

export interface PickTimerState {
  enabled: boolean;
  durationSeconds: number;
  remainingSeconds: number;
  running: boolean;
  startedAt: number | null;
  displayFormat: TimerDisplayFormat;
}

export interface RoundHistoryEntry {
  roundNumber: number;
  winner: "left" | "right";
  winType: RoundWinType;
  /** Optional record of which team planted the Spike in this round (for accurate Post-Plant tracking) */
  spikePlantedBy?: "left" | "right" | null;
  /** True when round was awarded via quick WIN/+1 button and awaits exact winType backfill from TAB Overview OCR */
  pendingOcrWinType?: boolean;
  /** True when operator explicitly overrode this round's winType in Control Panel Timeline */
  manuallyEdited?: boolean;
}

export interface PreSpikeSnapshot {
  phase: InGamePhase;
  durationSeconds: number;
  remainingSeconds: number;
  running: boolean;
  displayFormat: TimerDisplayFormat;
}

export interface InGameHudState {
  eventTitle: string;
  nextMapName: string;
  deciderMapName: string;
  sponsors: SponsorSlide[];
  sponsorRotateSeconds: number;
  seriesMaps: SeriesMapEntry[];
  roundNumber: number;
  phase: InGamePhase;
  showTopBar: boolean;
  showSidebars: boolean;
  showTabOverview: boolean;
  showRoundHistory: boolean;
  autoFinalizeMatch: boolean;
  spectatedPlayerId: string | null;
  /** Customizable default durations (seconds) so operator can adapt if Valorant changes round/buy clocks */
  buyDurationSeconds?: number;
  combatDurationSeconds?: number;
  spikeDurationSeconds?: number;
  /** Saved clock & phase right before Spike Planted so clicking Spike again cancels & restores previous time */
  preSpikeSnapshot?: PreSpikeSnapshot | null;
  roundTimer: PickTimerState;
  roundHistory: RoundHistoryEntry[];
  leftTimeoutsRemaining: number;
  rightTimeoutsRemaining: number;
  activeBanner: BroadcastBannerState | null;
  /** Timestamp & total score when operator clicked manual WIN/+1, protecting against 1-5s stale top-bar OCR lag */
  lastManualWinAt?: number | null;
  lastManualWinTotal?: number | null;
  visionConnectedAt: number | null;
  visionSource: string | null;
  visionStatusNote: string | null;
}

export interface PlayerSlot {
  id: string;
  active: boolean;
  name: string;
  agentId: string | null;
  pickStatus: PickStatus;
  lockedAt: number | null;
  kills: number;
  deaths: number;
  assists: number;
  acs: number;
  firstKills: number;
  alive: boolean;
  hp: number;
  armor: number;
  credits: number;
  spent: number;
  weaponId: string | null;
  ultPoints: number;
  ultMax: number;
  abilityCharges: [number, number, number];
  hasSpike: boolean;
}

export interface TeamState {
  name: string;
  /** Optional custom short abbreviation tag (max 5 chars, e.g. NMS, NMSG); auto-derived when blank */
  shortTag?: string;
  logoUrl: string | null;
  side: TeamSide;
  seriesScore: number;
  matchScore: number;
  resultOverride: MatchResultOverride;
  mvpOverridePlayerId: string | null;
  /** Optional manual overrides for After Match Objectives (null/undefined = auto from Round History) */
  postPlantWinsOverride?: number | null;
  postPlantTotalOverride?: number | null;
  defusesOverride?: number | null;
  players: PlayerSlot[];
}

export interface ThemeConfig {
  accentPrimary: string;
  accentLime: string;
  teamLeftBar: string;
  teamRightBar: string;
  headerBgFrom: string;
  headerBgTo: string;
  tournamentLogoUrl: string | null;
}

/** Frozen match snapshot stored in SQLite for automatic After Match display, History log & Full Rollback */
export interface MatchSnapshot {
  seriesId?: string;
  mapNumber?: number;
  mapId: string;
  mapName: string;
  bestOf: BestOfFormat;
  eventTitle: string;
  autoSortAfterMatch: boolean;
  leftTeam: TeamState;
  rightTeam: TeamState;
  roundHistory: RoundHistoryEntry[];
  mapVeto?: MapVetoState;
  seriesMaps?: SeriesMapEntry[];
  savedAt: number;
  source: "auto-vision" | "auto-score" | "manual";
}

export interface ActivityLogEntry {
  id: number;
  createdAt: number;
  actor: string;
  category: string;
  action: string;
  details: string | null;
  ip: string | null;
}

export interface LoginLogEntry {
  id: number;
  createdAt: number;
  username: string;
  event: "LOGIN_SUCCESS" | "LOGIN_FAILED" | "LOGOUT";
  success: boolean;
  ip: string | null;
  userAgent: string | null;
}

export interface MatchRecord {
  id: number;
  createdAt: number;
  source: "auto-vision" | "auto-score" | "manual";
  seriesId?: string;
  mapNumber?: number;
  mapId: string;
  mapName: string;
  bestOf: BestOfFormat;
  leftTeamName: string;
  rightTeamName: string;
  leftTeamLogoUrl?: string | null;
  rightTeamLogoUrl?: string | null;
  leftScore: number;
  rightScore: number;
  leftActiveCount: number;
  rightActiveCount: number;
  snapshot: MatchSnapshot;
}

export interface MatchSummary {
  id: number;
  createdAt: number;
  source: "auto-vision" | "auto-score" | "manual";
  seriesId?: string;
  mapNumber?: number;
  mapId: string;
  mapName: string;
  bestOf: BestOfFormat;
  leftTeamName: string;
  rightTeamName: string;
  leftTeamLogoUrl?: string | null;
  rightTeamLogoUrl?: string | null;
  leftScore: number;
  rightScore: number;
  leftActiveCount: number;
  rightActiveCount: number;
  leftPostPlantWins?: number;
  leftPostPlantTotal?: number;
  leftDefuses?: number;
  rightPostPlantWins?: number;
  rightPostPlantTotal?: number;
  rightDefuses?: number;
}

export interface OverlayVisibilityConfig {
  mapVeto: boolean;
  agentPick: boolean;
  inGame: boolean;
  afterMatch: boolean;
  /** Monotonic counters bumped when turned ON or Replay FX is clicked */
  mapVetoSeq: number;
  agentPickSeq: number;
  inGameSeq: number;
  afterMatchSeq: number;
}

export interface OverlayState {
  revision: number;
  updatedAt: number;
  seriesId: string;
  bestOf: BestOfFormat;
  mapId: string;
  afterMatchMapId: string | null;
  autoSortAfterMatch: boolean;
  afterMatchMode: "auto-db" | "live";
  activeMatchId: number | null;
  afterMatchSnapshot: MatchSnapshot | null;
  overlayVisibility: OverlayVisibilityConfig;
  mapVeto: MapVetoState;
  timer: PickTimerState;
  inGame: InGameHudState;
  leftTeam: TeamState;
  rightTeam: TeamState;
  theme: ThemeConfig;
}

export interface ValorantAbility {
  slot: "Grenade" | "Ability1" | "Ability2" | "Ultimate";
  displayName: string;
  displayIcon: string;
}

export interface ValorantAgent {
  uuid: string;
  displayName: string;
  displayIcon: string;
  fullPortrait: string;
  roleName: string;
  roleIcon: string;
  gradientColors: string[];
  abilities: ValorantAbility[];
}

export interface ValorantMap {
  uuid: string;
  displayName: string;
  splash: string;
  listViewIconTall: string | null;
  stylizedBackgroundImage: string | null;
}

export interface ValorantWeapon {
  uuid: string;
  displayName: string;
  category: string;
  killStreamIcon: string;
  displayIcon: string;
}

export interface ValorantCatalog {
  fetchedAt: number;
  agents: ValorantAgent[];
  maps: ValorantMap[];
  weapons: ValorantWeapon[];
}
