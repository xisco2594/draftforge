import { describe, expect, it } from "vitest";
import {
  INSUFFICIENT_SAMPLE_LABEL,
  WHATIF_MIN_SAMPLE,
  simulateWhatIfBanG1,
} from "../src/engine/whatIf.ts";
import type { HistoricalSeries } from "../src/engine/types.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";

describe('What-if simulator ("what if I ban X in G1?")', () => {
  const dataset = generateSyntheticDataset({ seed: 20261221, seriesCount: 200 });
  const sig = dataset.roster.plantedSignals;
  const sigTeam = dataset.roster.teamsById.get(sig.signatureTeamId)!;

  it("quantifies comfort pool impact, historical win-rate drop, and pivot champion when banning signatureG1ChampionId", () => {
    const res = simulateWhatIfBanG1({
      targetTeam: sigTeam,
      opponentSeries: dataset.series,
      championIdToBan: sig.signatureG1ChampionId,
      championsById: dataset.roster.championsById,
      format: "bo5",
      fearlessMode: "shared",
    });

    expect(res.affectedRoles.some((r) => r.role === "top")).toBe(true);
    const topImpact = res.affectedRoles.find((r) => r.role === "top")!;
    expect(topImpact.comfortOnBannedChamp).toBe(0.95);
    expect(topImpact.trajectory).toHaveLength(5);
    expect(topImpact.trajectory[0]!.delta).toBe(-1);

    // Historical win-rate delta should be negative when opponents ban signatureG1ChampionId
    expect(res.historical.seriesWithBanInG1).toBeGreaterThanOrEqual(5);
    expect(res.historical.targetWinRateWhenBannedG1.total).toBeGreaterThanOrEqual(8);
    expect(res.historical.winRateDelta).toBeLessThan(-0.08);

    // Top pivot should include signaturePivotChampionId
    const pivotIds = res.historical.g1G2PivotPicks.map((p) => p.championId);
    expect(pivotIds).toContain(sig.signaturePivotChampionId);

    // Evidence-backed suggestions & association disclaimer
    expect(res.counterSuggestions.length).toBeGreaterThanOrEqual(2);
    expect(res.disclaimer.toLowerCase()).toContain("not causation");

    // n >= 8: the planted signal is recovered and a recommendation is produced
    expect(res.sampleSize).toBeGreaterThanOrEqual(WHATIF_MIN_SAMPLE);
    expect(res.verdict).toBe("evidence available");
    expect(res.recommendation).not.toBeNull();
    expect(res.recommendation).toContain("Wilson");
    expect(res.recommendation).toContain(`n=${res.sampleSize}`);
  });

  it("advises redirecting ban when target champion is not in opponent comfort pool", () => {
    const nonComfort = dataset.roster.champions.find(
      (c) =>
        !Object.values(sigTeam.players).some((p) =>
          p.pool.some((e) => e.championId === c.id && e.comfort >= 0.65)
        )
    )!;

    const res = simulateWhatIfBanG1({
      targetTeam: sigTeam,
      opponentSeries: dataset.series,
      championIdToBan: nonComfort.id,
      championsById: dataset.roster.championsById,
      format: "bo3",
    });

    expect(res.affectedRoles).toHaveLength(0);
    expect(res.counterSuggestions[0]).toContain("consider redirecting");
  });

  describe("sample-size gate (n < 8 => \"insufficient sample\")", () => {
    const target = sigTeam;
    const rival = dataset.roster.teams.find((t) => t.id !== target.id)!;
    const champ = sig.signatureG1ChampionId;

    /** One 1-game series per call: rival bans `champ` in G1 against `target`; target wins when `targetWins`. */
    function bannedSeries(count: number, targetWins: boolean): HistoricalSeries[] {
      return Array.from({ length: count }, (_, i) => ({
        seriesId: `gate-${targetWins ? "w" : "l"}-${i}`,
        patch: "P1",
        format: "bo3" as const,
        fearlessMode: "shared" as const,
        games: [
          {
            gameNumber: 1,
            blueTeamId: target.id,
            redTeamId: rival.id,
            winnerSide: targetWins ? ("blue" as const) : ("red" as const),
            actions: [{ order: 2, side: "red" as const, action: "ban" as const, championId: champ }],
          },
        ],
      }));
    }

    const run = (series: HistoricalSeries[]) =>
      simulateWhatIfBanG1({
        targetTeam: target,
        opponentSeries: series,
        championIdToBan: champ,
        championsById: dataset.roster.championsById,
      });

    it("n = 0 and n = 7 return \"insufficient sample\" and no recommendation", () => {
      for (const n of [0, 7]) {
        const res = run(bannedSeries(n, true));
        expect(res.sampleSize).toBe(n);
        expect(res.verdict).toBe(INSUFFICIENT_SAMPLE_LABEL);
        expect(res.verdict).toBe("insufficient sample");
        expect(res.recommendation).toBeNull();
        expect(res.historical.targetWinRateWhenBannedG1.insufficientSample).toBe(true);
        expect(res.counterSuggestions.join(" ")).toContain("insufficient sample");
        expect(res.counterSuggestions.join(" ")).not.toContain("Prepare a response");
        expect(res.counterSuggestions.join(" ")).not.toContain("95% Wilson");
      }
    });

    it("n = 8 is the first sample that yields a recommendation", () => {
      const res = run(bannedSeries(8, false));
      expect(res.sampleSize).toBe(8);
      expect(res.verdict).toBe("evidence available");
      expect(res.recommendation).toContain("n=8");
      expect(res.historical.targetWinRateWhenBannedG1.insufficientSample).toBe(false);
      expect(res.historical.targetWinRateWhenBannedG1.proportion).toBe(0);
    });
  });
});
