/**
 * Deterministic synthetic roster builder.
 * Fictional champion names (60), team identities (8), and player handles (40)
 * in roster_seed.json were generated locally by Strata 0.2.36 (qwen4-35b-a3b-ud-q5_k_xl)
 * with zero Riot Games / League of Legends IP.
 */
import {
  ARCHETYPES,
  ROLES,
  type Archetype,
  type Champion,
  type Player,
  type PlayerComfort,
  type Role,
  type Team,
} from "../engine/types.ts";
import { createRng } from "./prng.ts";
import rosterSeed from "./roster_seed.json";

export interface PlantedSignalsConfig {
  readonly signatureTeamId: string;
  readonly signatureG1ChampionId: string;
  readonly signaturePivotChampionId: string;
  readonly signatureG1Archetype: Archetype;
  readonly signatureLateArchetype: Archetype;
  readonly r1BanTeamId: string;
  readonly r1BanTargetChampionId: string;
  readonly narrowPoolTeamId: string;
  readonly narrowPoolRole: Role;
}

export interface SyntheticRoster {
  readonly champions: readonly Champion[];
  readonly championsById: ReadonlyMap<string, Champion>;
  readonly teams: readonly Team[];
  readonly teamsById: ReadonlyMap<string, Team>;
  readonly plantedSignals: PlantedSignalsConfig;
}

export const DEFAULT_ROSTER_SEED = 20261221;

const PLANTED_SIGNALS: PlantedSignalsConfig = {
  signatureTeamId: "team-01",
  signatureG1ChampionId: "champ-top-01",
  signaturePivotChampionId: "champ-top-02",
  signatureG1Archetype: "engage",
  signatureLateArchetype: "scaling",
  r1BanTeamId: "team-02",
  r1BanTargetChampionId: "champ-mid-01",
  narrowPoolTeamId: "team-03",
  narrowPoolRole: "mid",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildSyntheticRoster(seed: number = DEFAULT_ROSTER_SEED): SyntheticRoster {
  const rng = createRng(seed);
  const champions: Champion[] = [];
  const championsByRole: Record<Role, Champion[]> = {
    top: [],
    jungle: [],
    mid: [],
    bot: [],
    support: [],
  };

  for (const role of ROLES) {
    const names = rosterSeed.champions[role];
    for (let i = 0; i < names.length; i++) {
      const name = names[i]!;
      const num = String(i + 1).padStart(2, "0");
      const id = `champ-${role}-${num}`;

      // Guarantee deterministic archetype coverage per role (at least 4 engage and 4 scaling per role)
      let primaryArch: Archetype;
      let secondaryArch: Archetype;
      if (id === PLANTED_SIGNALS.signatureG1ChampionId) {
        primaryArch = PLANTED_SIGNALS.signatureG1Archetype;
        secondaryArch = "skirmish";
      } else if (i < 4) {
        primaryArch = "engage";
        secondaryArch = ARCHETYPES[(i + 3) % ARCHETYPES.length]!;
      } else if (i < 8) {
        primaryArch = "scaling";
        secondaryArch = ARCHETYPES[(i + 1) % ARCHETYPES.length]!;
      } else {
        primaryArch = ARCHETYPES[rng.int(0, ARCHETYPES.length - 1)]!;
        const others = ARCHETYPES.filter((a) => a !== primaryArch);
        secondaryArch = rng.pick(others);
      }

      const otherRoles = ROLES.filter((r) => r !== role);
      const flexRoles: Role[] = rng.next() < 0.25 ? [rng.pick(otherRoles)] : [];

      const champ: Champion = {
        id,
        name,
        primaryRole: role,
        flexRoles,
        archetypes: primaryArch === secondaryArch ? [primaryArch] : [primaryArch, secondaryArch],
        metaTier: {
          P1: rng.int(1, 5),
          P2: rng.int(1, 5),
          P3: rng.int(1, 5),
        },
      };
      champions.push(champ);
      championsByRole[role].push(champ);
    }
  }

  const championsById = new Map<string, Champion>(champions.map((c) => [c.id, c]));
  const teams: Team[] = [];

  for (const teamSeed of rosterSeed.teams) {
    const players = {} as Record<Role, Player>;

    for (const role of ROLES) {
      const handle = teamSeed.players[role];
      const roleChamps = championsByRole[role];
      const isNarrow =
        teamSeed.id === PLANTED_SIGNALS.narrowPoolTeamId &&
        role === PLANTED_SIGNALS.narrowPoolRole;

      const pool: PlayerComfort[] = [];

      if (isNarrow) {
        // Planted signal: exactly 3 high-comfort picks (>= 0.65) + 3 low-comfort fallbacks
        const ordered = rng.shuffle(roleChamps).slice(0, 6);
        const highScores = [0.9, 0.84, 0.78];
        for (let idx = 0; idx < ordered.length; idx++) {
          const champ = ordered[idx]!;
          const comfort =
            idx < 3
              ? highScores[idx]!
              : round2(0.4 + rng.next() * 0.14);
          pool.push({ championId: champ.id, comfort });
        }
      } else {
        const poolSize = rng.int(7, 9);
        const chosen = rng.shuffle(roleChamps).slice(0, poolSize);
        const highCount = Math.min(poolSize, rng.int(6, 8));
        for (let idx = 0; idx < chosen.length; idx++) {
          const champ = chosen[idx]!;
          const comfort =
            idx < highCount
              ? round2(0.68 + rng.next() * 0.27)
              : round2(0.42 + rng.next() * 0.18);
          pool.push({ championId: champ.id, comfort });
        }
      }

      // Ensure signatureTeamId's top player has signatureG1ChampionId at 0.95 & pivot at 0.88
      if (teamSeed.id === PLANTED_SIGNALS.signatureTeamId && role === "top") {
        const ensureComfort = (champId: string, score: number) => {
          const existingIdx = pool.findIndex((p) => p.championId === champId);
          if (existingIdx >= 0) {
            pool[existingIdx] = { championId: champId, comfort: score };
          } else {
            pool.push({ championId: champId, comfort: score });
          }
        };
        ensureComfort(PLANTED_SIGNALS.signatureG1ChampionId, 0.95);
        ensureComfort(PLANTED_SIGNALS.signaturePivotChampionId, 0.88);
      }

      pool.sort((a, b) => b.comfort - a.comfort || a.championId.localeCompare(b.championId));

      players[role] = {
        id: `${teamSeed.id}-${role}`,
        handle,
        role,
        pool,
      };
    }

    teams.push({
      id: teamSeed.id,
      name: teamSeed.name,
      tag: teamSeed.tag,
      players,
    });
  }

  const teamsById = new Map<string, Team>(teams.map((t) => [t.id, t]));

  return {
    champions,
    championsById,
    teams,
    teamsById,
    plantedSignals: PLANTED_SIGNALS,
  };
}
