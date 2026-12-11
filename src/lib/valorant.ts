import fs from "node:fs";
import path from "node:path";
import type {
  ValorantAbility,
  ValorantAgent,
  ValorantCatalog,
  ValorantMap,
  ValorantWeapon,
} from "@/types/overlay";

const DATA_DIR = path.join(process.cwd(), "data");
const CACHE_FILE = path.join(DATA_DIR, "valorant-cache.json");
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

interface RawValorantAbility {
  slot?: string;
  displayName?: string;
  displayIcon?: string | null;
}

interface RawValorantAgent {
  uuid: string;
  displayName: string;
  displayIcon?: string | null;
  fullPortrait?: string | null;
  bustPortrait?: string | null;
  backgroundGradientColors?: string[] | null;
  abilities?: RawValorantAbility[] | null;
  role?: {
    displayName?: string;
    displayIcon?: string;
  } | null;
}

interface RawValorantMap {
  uuid: string;
  displayName: string;
  tacticalDescription?: string | null;
  splash?: string | null;
  listViewIconTall?: string | null;
  stylizedBackgroundImage?: string | null;
}

interface RawValorantWeapon {
  uuid: string;
  displayName: string;
  category?: string;
  killStreamIcon?: string | null;
  displayIcon?: string | null;
}

const ABILITY_SLOT_ORDER: ValorantAbility["slot"][] = [
  "Grenade",
  "Ability1",
  "Ability2",
  "Ultimate",
];

const WEAPON_CATEGORY_RANK: Record<string, number> = {
  Rifle: 1,
  Sniper: 2,
  Heavy: 3,
  SMG: 4,
  Shotgun: 5,
  Sidearm: 6,
  Melee: 7,
};

const globalForValorant = globalThis as unknown as {
  __valorantCatalog?: ValorantCatalog;
  __valorantFetchPromise?: Promise<ValorantCatalog>;
};

function isCatalogComplete(parsed: Partial<ValorantCatalog> | null): parsed is ValorantCatalog {
  return Boolean(
    parsed &&
      Array.isArray(parsed.agents) &&
      parsed.agents.length > 0 &&
      Array.isArray(parsed.agents[0]?.abilities) &&
      Array.isArray(parsed.maps) &&
      parsed.maps.length > 0 &&
      Array.isArray(parsed.weapons) &&
      parsed.weapons.length > 0
  );
}

function readDiskCache(): ValorantCatalog | null {
  try {
    if (!fs.existsSync(CACHE_FILE)) return null;
    const raw = fs.readFileSync(CACHE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<ValorantCatalog>;
    if (isCatalogComplete(parsed)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeDiskCache(catalog: ValorantCatalog): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(catalog, null, 2), "utf-8");
    fs.renameSync(tmpFile, CACHE_FILE);
  } catch (err) {
    console.error("[valorant] Failed to persist catalog cache:", err);
  }
}

async function fetchFromValorantApi(): Promise<ValorantCatalog> {
  const [agentsRes, mapsRes, weaponsRes] = await Promise.all([
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    }),
    fetch("https://valorant-api.com/v1/maps", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    }),
    fetch("https://valorant-api.com/v1/weapons", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    }),
  ]);

  if (!agentsRes.ok || !mapsRes.ok || !weaponsRes.ok) {
    throw new Error(
      `Valorant API error (agents: ${agentsRes.status}, maps: ${mapsRes.status}, weapons: ${weaponsRes.status})`
    );
  }

  const agentsJson = (await agentsRes.json()) as { data?: RawValorantAgent[] };
  const mapsJson = (await mapsRes.json()) as { data?: RawValorantMap[] };
  const weaponsJson = (await weaponsRes.json()) as { data?: RawValorantWeapon[] };

  const agents: ValorantAgent[] = (agentsJson.data ?? [])
    .filter((a) => Boolean(a.uuid && a.displayName && a.displayIcon))
    .map((a) => {
      const abilitiesMap = new Map<string, ValorantAbility>();
      for (const ab of a.abilities ?? []) {
        if (
          ab.slot &&
          ABILITY_SLOT_ORDER.includes(ab.slot as ValorantAbility["slot"]) &&
          ab.displayIcon
        ) {
          abilitiesMap.set(ab.slot, {
            slot: ab.slot as ValorantAbility["slot"],
            displayName: ab.displayName ?? ab.slot,
            displayIcon: ab.displayIcon,
          });
        }
      }
      const abilities = ABILITY_SLOT_ORDER.map((slot) =>
        abilitiesMap.get(slot)
      ).filter((ab): ab is ValorantAbility => Boolean(ab));

      return {
        uuid: a.uuid,
        displayName: a.displayName,
        displayIcon: a.displayIcon ?? "",
        fullPortrait: a.fullPortrait ?? a.bustPortrait ?? a.displayIcon ?? "",
        roleName: a.role?.displayName ?? "Agent",
        roleIcon: a.role?.displayIcon ?? "",
        gradientColors: a.backgroundGradientColors ?? [],
        abilities,
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const seenMapNames = new Set<string>();
  const maps: ValorantMap[] = (mapsJson.data ?? [])
    .filter((m) =>
      Boolean(m.uuid && m.displayName && m.splash && m.tacticalDescription)
    )
    .filter((m) => {
      const key = m.displayName.toLowerCase();
      if (seenMapNames.has(key)) return false;
      seenMapNames.add(key);
      return true;
    })
    .map((m) => ({
      uuid: m.uuid,
      displayName: m.displayName,
      splash: m.splash ?? "",
      listViewIconTall: m.listViewIconTall ?? null,
      stylizedBackgroundImage: m.stylizedBackgroundImage ?? null,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const weapons: ValorantWeapon[] = (weaponsJson.data ?? [])
    .filter((w) => Boolean(w.uuid && w.displayName && (w.killStreamIcon || w.displayIcon)))
    .map((w) => {
      const cleanCat = (w.category ?? "Other").replace(
        "EEquippableCategory::",
        ""
      );
      return {
        uuid: w.uuid,
        displayName: w.displayName,
        category: cleanCat,
        killStreamIcon: w.killStreamIcon ?? w.displayIcon ?? "",
        displayIcon: w.displayIcon ?? w.killStreamIcon ?? "",
      };
    })
    .sort((a, b) => {
      const rankDiff =
        (WEAPON_CATEGORY_RANK[a.category] ?? 99) -
        (WEAPON_CATEGORY_RANK[b.category] ?? 99);
      if (rankDiff !== 0) return rankDiff;
      return a.displayName.localeCompare(b.displayName);
    });

  const catalog: ValorantCatalog = {
    fetchedAt: Date.now(),
    agents,
    maps,
    weapons,
  };

  globalForValorant.__valorantCatalog = catalog;
  writeDiskCache(catalog);
  return catalog;
}

export async function getValorantCatalog(
  forceRefresh = false
): Promise<ValorantCatalog> {
  if (!forceRefresh) {
    if (
      isCatalogComplete(globalForValorant.__valorantCatalog ?? null) &&
      Date.now() - globalForValorant.__valorantCatalog!.fetchedAt < CACHE_TTL_MS
    ) {
      return globalForValorant.__valorantCatalog!;
    }

    const disk = readDiskCache();
    if (disk) {
      globalForValorant.__valorantCatalog = disk;
      if (Date.now() - disk.fetchedAt < CACHE_TTL_MS) {
        return disk;
      }
    }
  }

  if (globalForValorant.__valorantFetchPromise) {
    return globalForValorant.__valorantFetchPromise;
  }

  const fetchPromise = fetchFromValorantApi()
    .catch((err) => {
      console.error("[valorant] Live fetch failed, falling back to cache:", err);
      const fallback = globalForValorant.__valorantCatalog ?? readDiskCache();
      if (fallback) return fallback;
      throw err;
    })
    .finally(() => {
      globalForValorant.__valorantFetchPromise = undefined;
    });

  globalForValorant.__valorantFetchPromise = fetchPromise;
  return fetchPromise;
}
