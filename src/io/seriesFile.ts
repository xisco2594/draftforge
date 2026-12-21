/** Save / load of a full series state (Save JSON / Load JSON). Loading replays every action through the engine. */
import { z } from "zod";
import {
  DraftValidationError,
  applyAction,
  completeGameAndAdvance,
  createSeries,
  validateSeriesState,
} from "../engine/fearless.ts";
import type { GameDraftState, SeriesConfig, SeriesState } from "../engine/types.ts";

export const SERIES_FILE_SCHEMA_ID = "draftforge-series/v1";

const Side = z.enum(["blue", "red"]);
const ActionSchema = z.object({
  order: z.number().int().min(1).max(40),
  side: Side,
  action: z.enum(["ban", "pick"]),
  championId: z.string().min(1),
  role: z.enum(["top", "jungle", "mid", "bot", "support"]).optional(),
});
const GameSchema = z.object({
  gameNumber: z.number().int().min(1).max(5),
  blueTeamId: z.string().min(1),
  redTeamId: z.string().min(1),
  actions: z.array(ActionSchema).max(40),
  winnerSide: Side.optional(),
});
const SlotSchema = z.object({
  order: z.number().int().min(1),
  phase: z.enum(["ban1", "pick1", "ban2", "pick2"]),
  side: Side,
  action: z.enum(["ban", "pick"]),
});
const SeriesStateSchema = z.object({
  seriesId: z.string().min(1),
  patch: z.string().min(1),
  config: z.object({
    format: z.enum(["bo1", "bo3", "bo5"]),
    fearlessMode: z.enum(["shared", "per_team", "off"]),
    draftOrder: z.array(SlotSchema).length(20, { message: "draftOrder must have exactly 20 slots (10 bans + 10 picks)" }),
  }),
  games: z.array(GameSchema).min(1).max(5),
  currentGameIndex: z.number().int().min(0),
  history: z.array(z.array(GameSchema).min(1).max(5)).max(2000),
  future: z.array(z.array(GameSchema).min(1).max(5)).max(2000),
});

export const SavedSeriesSchema = z.object({
  schema: z.literal(SERIES_FILE_SCHEMA_ID, { errorMap: () => ({ message: `schema must be "${SERIES_FILE_SCHEMA_ID}"` }) }),
  datasetKind: z.enum(["synthetic", "imported"]),
  datasetLabel: z.string(),
  ourTeamId: z.string().min(1),
  rivalTeamId: z.string().min(1),
  series: SeriesStateSchema,
});
export type SavedSeries = z.infer<typeof SavedSeriesSchema>;

export function serializeSeries(input: {
  series: SeriesState;
  ourTeamId: string;
  rivalTeamId: string;
  datasetKind: "synthetic" | "imported";
  datasetLabel: string;
}): string {
  const saved = {
    schema: SERIES_FILE_SCHEMA_ID,
    datasetKind: input.datasetKind,
    datasetLabel: input.datasetLabel,
    ourTeamId: input.ourTeamId,
    rivalTeamId: input.rivalTeamId,
    series: input.series,
  };
  return JSON.stringify(saved, null, 1);
}

/** Replays a games list through the engine. Returns an error message, or null when the list is legal. */
export function replayGames(
  config: SeriesConfig,
  patch: string,
  games: readonly GameDraftState[],
  validChampionIds: ReadonlySet<string>
): string | null {
  const first = games[0];
  if (!first) return "The series has no games.";
  try {
    let state = createSeries({
      seriesId: "replay",
      patch,
      blueTeamId: first.blueTeamId,
      redTeamId: first.redTeamId,
      format: config.format,
      fearlessMode: config.fearlessMode,
      draftOrder: config.draftOrder,
    });
    for (let i = 0; i < games.length; i++) {
      const g = games[i]!;
      if (g.gameNumber !== i + 1) return `Game numbers must be 1..n in order (found ${g.gameNumber} at position ${i + 1}).`;
      const cur = state.games[state.currentGameIndex]!;
      if (cur.blueTeamId !== g.blueTeamId || cur.redTeamId !== g.redTeamId) {
        return `Game ${g.gameNumber} teams do not match the expected side swap.`;
      }
      const ordered = [...g.actions].sort((a, b) => a.order - b.order);
      for (const a of ordered) {
        state = applyAction(
          state,
          { side: a.side, action: a.action, championId: a.championId, ...(a.role ? { role: a.role } : {}) },
          validChampionIds
        );
      }
      const isLast = i === games.length - 1;
      if (!isLast) {
        if (!g.winnerSide) return `Game ${g.gameNumber} is followed by another game but has no winner.`;
        state = completeGameAndAdvance(state, g.winnerSide);
        if (state.games.length <= i + 1) return `Game ${g.gameNumber} already ended the series; later games are not allowed.`;
      } else if (g.winnerSide) {
        if (g.actions.length < config.draftOrder.length) return `Game ${g.gameNumber} has a winner but an incomplete draft.`;
      }
    }
    return null;
  } catch (e) {
    if (e instanceof DraftValidationError) return e.message;
    return e instanceof Error ? e.message : String(e);
  }
}

export type LoadSeriesResult =
  | { readonly ok: true; readonly saved: SavedSeries }
  | { readonly ok: false; readonly errors: readonly string[] };

export function parseSavedSeries(
  jsonText: string,
  validChampionIds: ReadonlySet<string>,
  validTeamIds: ReadonlySet<string>
): LoadSeriesResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (e) {
    return { ok: false, errors: [`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`] };
  }
  const parsed = SavedSeriesSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "file"}: ${i.message}`),
    };
  }
  const saved = parsed.data;
  const s = saved.series;
  const errors: string[] = [];
  if (s.currentGameIndex >= s.games.length) errors.push("currentGameIndex points past the last game.");
  for (const id of [saved.ourTeamId, saved.rivalTeamId, ...s.games.flatMap((g) => [g.blueTeamId, g.redTeamId])]) {
    if (!validTeamIds.has(id)) {
      errors.push(`Team "${id}" does not exist in the active dataset (${saved.datasetKind === "imported" ? "import the same dataset first" : "wrong dataset"}).`);
      break;
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  const structural = validateSeriesState(
    { seriesId: s.seriesId, patch: s.patch, config: s.config, games: s.games, currentGameIndex: s.currentGameIndex, history: [], future: [] },
    validChampionIds
  );
  if (!structural.valid) return { ok: false, errors: [`Saved series is not a legal draft: ${structural.message ?? "invalid state"}`] };
  const replay = replayGames(s.config, s.patch, s.games, validChampionIds);
  if (replay) return { ok: false, errors: [`Saved series is not a legal draft: ${replay}`] };
  for (const [label, list] of [
    ["history", s.history],
    ["future", s.future],
  ] as const) {
    for (let i = 0; i < list.length; i++) {
      const r = replayGames(s.config, s.patch, list[i]!, validChampionIds);
      if (r) return { ok: false, errors: [`Saved ${label}[${i}] is not a legal draft: ${r}`] };
    }
  }
  return { ok: true, saved };
}
