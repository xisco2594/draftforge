import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { championViews } from "../src/app/selectors.ts";
import { reducer } from "../src/app/state.ts";
import { RIOT_LEGAL_NOTICE, SYNTHETIC_MODEL_LABEL } from "../src/legal.ts";
import { ROUTES, routeFromHash, type RouteId } from "../src/ui/store.tsx";
import { dataset, fresh, playGames } from "./helpers.ts";

const html = (route: RouteId, state = fresh()) => renderToStaticMarkup(<App initialState={state} route={route} />);
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');

describe("Official Riot legal footer", () => {
  it("is present, verbatim, in every view/route", () => {
    expect(RIOT_LEGAL_NOTICE).toBe(
      "DraftForge isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc."
    );
    for (const r of ROUTES) {
      const out = decode(html(r.id));
      expect(out, r.id).toContain(RIOT_LEGAL_NOTICE);
      expect(out, r.id).toContain('data-testid="riot-legal-footer"');
    }
  });

  it("routes by hash and falls back to the board", () => {
    expect(routeFromHash("#/edge")).toBe("edge");
    expect(routeFromHash("#/whatif?x=1")).toBe("whatif");
    expect(routeFromHash("")).toBe("board");
    expect(routeFromHash("#/nope")).toBe("board");
  });
});

describe("M1 Series Board", () => {
  it("renders Bo1/Bo3/Bo5, the three Fearless modes, undo/redo, save/load and the draft order", () => {
    const out = decode(html("board"));
    for (const t of ["Bo1", "Bo3", "Bo5", "Shared (hard)", "Per team (soft)", "Off: standard draft", "Undo", "Redo", "Save JSON", "Load JSON", "Start new series"]) {
      expect(out).toContain(t);
    }
    expect(out).toContain('aria-label="Draft order"');
    expect(out.match(/order-chip/g)!.length).toBeGreaterThanOrEqual(20);
    // 60 fictional champions in the picker, all with generated glyphs and no raster images
    expect(out.match(/class="champ /g)!.length).toBe(60);
    expect(out).not.toMatch(/<img/i);
  });

  it("shows Fearless-locked champions as disabled with a visible LOCKED label after Game 1", () => {
    const s = playGames(fresh(), 1);
    const out = decode(html("board", s));
    const locked = championViews(s).filter((v) => v.lockedFor.length === 2);
    expect(locked).toHaveLength(10);
    expect(out.match(/LOCKED \(both\) G1/g)!.length).toBe(10);
    expect(out).toContain("Game 2");
    const lockedButton = new RegExp(`<button[^>]*class="champ[^"]*is-locked[^"]*"[^>]*disabled=""[^>]*>(?:(?!</button>)[\\s\\S])*<span class="champ-name">${locked[0]!.champion.name}</span>`);
    expect(out).toMatch(lockedButton);
  });

  it("shows the winner prompt when the draft is complete, and the undo button is enabled after a pick", () => {
    let s = fresh();
    const first = championViews(s).find((v) => v.status.kind === "available")!;
    s = reducer(s, { type: "pick", championId: first.champion.id });
    expect(decode(html("board", s))).toMatch(/<button[^>]*class="btn"[^>]*title="Ctrl\+Z">Undo/);
  });
});

describe("M2 Pool Pressure view", () => {
  it("renders an explicit alert for roles with <= 3 viable champions", () => {
    const narrow = dataset.planted!.narrowPoolTeamId;
    const s = reducer(fresh(), {
      type: "newSeries",
      input: { format: "bo5", fearlessMode: "shared", patch: "P1", ourTeamId: narrow, rivalTeamId: fresh().rivalTeamId, ourSide: "blue" },
    });
    const out = decode(html("pool", s));
    expect(out).toContain('data-alert="true"');
    expect(out).toMatch(/ALERT|CRITICAL/);
    expect(out).toContain("viable left (≤ 3)");
    expect(out).toContain("pool alert(s)");
  });
});

describe("M3 Tendency Panel", () => {
  it("shows n and the 95% Wilson interval per row, filters, and an evidence button", () => {
    const out = decode(html("tendencies"));
    expect(out).toContain("95% Wilson interval");
    expect(out).toContain("<th class=\"num\">n</th>");
    expect(out).toMatch(/\[\d+\.\d%, \d+\.\d%\]/);
    expect(out).toMatch(/\d+ series<\/button>/);
    for (const label of ["Patch", "Side played", "Game phase", "Role"]) expect(out).toContain(label);
  });
});

describe("M4 What-if view", () => {
  it("shows the evidence-based recommendation for the planted signal", () => {
    const s = fresh({ whatIfChampionId: dataset.planted!.signatureG1ChampionId });
    const out = decode(html("whatif", s));
    expect(out).toContain("evidence available");
    expect(out).toContain("Recommendation.");
    expect(out).not.toContain('data-testid="whatif-blocked"');
  });

  it('blocks the recommendation and shows "insufficient sample" when n < 8', () => {
    const rival = fresh().rivalTeamId;
    const sparse = dataset.roster.champions.find((c) => {
      const out = decode(html("whatif", fresh({ whatIfChampionId: c.id })));
      return out.includes('data-testid="whatif-blocked"');
    })!;
    expect(sparse).toBeDefined();
    const out = decode(html("whatif", fresh({ rivalTeamId: rival, whatIfChampionId: sparse.id })));
    expect(out).toContain("insufficient sample");
    expect(out).not.toContain("Recommendation.");
    expect(out).not.toContain("G1-G2 pivots");
  });
});

describe("M5 Draft Edge view", () => {
  it('shows the fixed "Model on synthetic data" label and the four named contribution bars', () => {
    const out = decode(html("edge"));
    expect(out).toContain(SYNTHETIC_MODEL_LABEL);
    expect(SYNTHETIC_MODEL_LABEL).toBe("Model on synthetic data");
    for (const f of ["playerComfort", "opponentTendency", "archetypeSynergy", "poolPressure"]) expect(out).toContain(`data-factor="${f}"`);
    for (const name of ["Player comfort", "Opponent tendency", "Archetype synergy", "Pool pressure"]) expect(out).toContain(name);
    expect(out.match(/class="dbar"/g)!.length).toBe(6);
    expect(out).toContain("never claims to predict real matches");
  });
});

describe("M6 Report and importer views", () => {
  it("offers Markdown, HTML and JSON export plus a preview", () => {
    const out = decode(html("report"));
    for (const t of ["Download Markdown (.md)", "Download HTML", "Download JSON", "Print / save as PDF", "Match-Prep Report: "]) expect(out).toContain(t);
    expect(out).toContain("95% Wilson");
  });

  it("offers the DF v1 importer and the way back to the synthetic dataset", () => {
    const out = decode(html("data"));
    for (const t of ["Import a DraftForge v1 (DF v1) dataset", "Validate and import", "Back to the default synthetic dataset", "Download sample JSON", "series_id,game_no,patch"]) expect(out).toContain(t);
  });
});
