// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { reducer, type Action, type AppState } from "../src/app/state.ts";
import { StoreProvider, useStore } from "../src/ui/store.tsx";
import { BoardView, seriesSetupDefaults } from "../src/ui/views/BoardView.tsx";
import { dataset, fresh } from "./helpers.ts";

afterEach(() => cleanup());

const [t0, t1, t2, t3] = dataset.roster.teams.map((t) => t.id) as [string, string, string, string];
const patch = dataset.patches[0]!;

function started(input: Partial<Parameters<typeof newSeries>[0]> = {}): AppState {
  return newSeries({ format: "bo3", fearlessMode: "per_team", patch, ourTeamId: t0, rivalTeamId: t1, ourSide: "red", ...input });
}
function newSeries(i: { format: "bo1" | "bo3" | "bo5"; fearlessMode: "shared" | "per_team" | "off"; patch: string; ourTeamId: string; rivalTeamId: string; ourSide: "blue" | "red" }): AppState {
  return reducer(fresh(), { type: "newSeries", input: i });
}

/** Buttons that dispatch real store actions, plus a probe that prints who is Blue/Red in Game 1 of the live series. */
function Harness({ actions }: { actions: Record<string, Action> }) {
  const { state, dispatch } = useStore();
  const g1 = state.series.games[0]!;
  return (
    <div>
      {Object.entries(actions).map(([name, a]) => (
        <button key={name} type="button" onClick={() => dispatch(a)}>
          {name}
        </button>
      ))}
      <output data-testid="g1">{`blue=${g1.blueTeamId} red=${g1.redTeamId}`}</output>
    </div>
  );
}

function mount(initial: AppState, actions: Record<string, Action> = {}) {
  render(
    <StoreProvider initial={initial}>
      <Harness actions={actions} />
      <BoardView />
    </StoreProvider>
  );
}

const field = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const values = () => ({
  format: field("Format").value,
  fearless: field("Fearless mode").value,
  patch: field("Patch").value,
  our: field("Our team").value,
  rival: field("Rival team").value,
  side: field("Our side in Game 1").value,
});

describe("SeriesSetup is initialised from the store, not from hard-coded defaults", () => {
  it("seriesSetupDefaults reads our side from Game 1 (red and blue)", () => {
    expect(seriesSetupDefaults(started({ ourSide: "red" })).ourSide).toBe("red");
    expect(seriesSetupDefaults(started({ ourSide: "blue" })).ourSide).toBe("blue");
    expect(seriesSetupDefaults(started({ ourSide: "red" }))).toMatchObject({ format: "bo3", fearless: "per_team", patch, our: t0, rival: t1 });
  });

  it("shows ourSide 'red' (and the rest of the live series) when the series was started with our team on Red", () => {
    mount(started({ ourSide: "red" }));
    expect(values()).toEqual({ format: "bo3", fearless: "per_team", patch, our: t0, rival: t1, side: "red" });
  });

  it("submitting the untouched form keeps our team on Red instead of silently flipping it to Blue", async () => {
    const user = userEvent.setup();
    mount(started({ ourSide: "red" }));
    await user.click(screen.getByRole("button", { name: "Start new series" }));
    expect(screen.getByTestId("g1").textContent).toBe(`blue=${t1} red=${t0}`);
    expect(values().side).toBe("red");
  });

  it("changing series re-syncs every field and discards unsaved edits in the form", async () => {
    const user = userEvent.setup();
    const other = started({ format: "bo5", fearlessMode: "shared", ourTeamId: t2, rivalTeamId: t3, ourSide: "blue" });
    mount(started({ ourSide: "red" }), { "load other series": { type: "newSeries", input: { format: "bo5", fearlessMode: "shared", patch, ourTeamId: t2, rivalTeamId: t3, ourSide: "blue" } } });
    // an unsaved edit in the form...
    await user.selectOptions(field("Our side in Game 1"), "blue");
    await user.selectOptions(field("Format"), "bo1");
    expect(values().side).toBe("blue");
    // ...must not survive a series change that happens elsewhere (it is replaced by the store values)
    await user.click(screen.getByRole("button", { name: "load other series" }));
    expect(values()).toEqual({ format: "bo5", fearless: "shared", patch, our: t2, rival: t3, side: "blue" });
    expect(seriesSetupDefaults(other).our).toBe(t2);
  });

  it("changing to a series where our team is Red flips the select to red", async () => {
    const user = userEvent.setup();
    mount(started({ ourSide: "blue" }), { "start red series": { type: "newSeries", input: { format: "bo1", fearlessMode: "off", patch, ourTeamId: t3, rivalTeamId: t2, ourSide: "red" } } });
    expect(values().side).toBe("blue");
    await user.click(screen.getByRole("button", { name: "start red series" }));
    expect(values()).toEqual({ format: "bo1", fearless: "off", patch, our: t3, rival: t2, side: "red" });
  });

  it("follows a rival change made elsewhere in the app", async () => {
    const user = userEvent.setup();
    mount(started({ ourSide: "red" }), { "set rival": { type: "setRival", teamId: t3 } });
    await user.click(screen.getByRole("button", { name: "set rival" }));
    expect(values().rival).toBe(t3);
    expect(values().our).toBe(t0);
  });

  it("keeps the in-progress form edits while drafting (picks do not reset the form)", async () => {
    const user = userEvent.setup();
    const champ = dataset.roster.champions[0]!.id;
    mount(started({ ourSide: "red" }), { pick: { type: "pick", championId: champ } });
    await user.selectOptions(field("Format"), "bo5");
    await user.click(screen.getByRole("button", { name: "pick" }));
    expect(values().format).toBe("bo5");
  });

  it("always offers the patch of the current series even if the dataset does not list it", () => {
    const base = started({ ourSide: "blue" });
    mount({ ...base, series: { ...base.series, patch: "P-from-file" } });
    expect(field("Patch").value).toBe("P-from-file");
  });
});
