// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { championViews } from "../src/app/selectors.ts";
import { reducer } from "../src/app/state.ts";
import { PreviewPre, TableScroll } from "../src/ui/kit.tsx";
import { fresh, playGames } from "./helpers.ts";

beforeEach(() => {
  window.location.hash = "";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("champion buttons expose one useful accessible name", () => {
  it("available champion: visible name + role, glyph hidden from assistive tech", () => {
    const state = fresh();
    const v = championViews(state).find((x) => x.status.kind === "available")!;
    render(<App initialState={state} route="board" />);
    const button = screen.getByRole("button", { name: `${v.champion.name} ${v.champion.primaryRole}` });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(within(button).queryByRole("img")).toBeNull();
  });

  it("Fearless-locked champion: the LOCKED tag is part of the name and the button is disabled", () => {
    const state = playGames(fresh(), 1);
    const v = championViews(state).find((x) => x.lockedFor.length === 2)!;
    render(<App initialState={state} route="board" />);
    const button = screen.getByRole("button", { name: `${v.champion.name} ${v.champion.primaryRole} LOCKED (both) G1` });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("champion used in the current game: the USED tag is part of the name and the button is disabled", () => {
    const first = championViews(fresh()).find((x) => x.status.kind === "available")!;
    const state = reducer(fresh(), { type: "pick", championId: first.champion.id });
    render(<App initialState={state} route="board" />);
    const button = screen.getByRole("button", { name: `${first.champion.name} ${first.champion.primaryRole} USED` });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("evidence drawer focus", () => {
  it("moves focus to Close, and gives it back to the opener on Escape and on Close", async () => {
    const user = userEvent.setup();
    render(<App route="tendencies" />);
    const opener = screen.getAllByRole("button", { name: /^\d+ series: / })[0]!;
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Evidence drawer" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close" }));

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);

    await user.click(opener);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
  it("restores focus to the latest opener after switching evidence while the drawer stays mounted", async () => {
    const user = userEvent.setup();
    render(<App route="tendencies" />);
    const buttons = screen.getAllByRole("button", { name: /^\d+ series: / });
    const first = buttons[0]!;
    const second = buttons[1]!;
    await user.click(first);
    expect(document.activeElement).toBe(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));

    await user.click(second);
    expect(document.activeElement).toBe(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(second);
  });
});

describe("scroll regions join the tab order only when they really scroll", () => {
  it("TableScroll and PreviewPre are tabbable and named when content overflows", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    render(
      <>
        <TableScroll label="Wide table">
          <table>
            <tbody>
              <tr>
                <td>x</td>
              </tr>
            </tbody>
          </table>
        </TableScroll>
        <PreviewPre label="Long preview" testId="pv">
          {"x".repeat(50)}
        </PreviewPre>
      </>
    );
    expect(screen.getByRole("region", { name: "Wide table" }).getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("region", { name: "Long preview" }).getAttribute("tabindex")).toBe("0");
  });

  it("they are not tab stops when everything fits", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    render(
      <TableScroll label="Small table">
        <p>fits</p>
      </TableScroll>
    );
    expect(screen.getByRole("region", { name: "Small table" }).hasAttribute("tabindex")).toBe(false);
  });
  it("detects an exact one-pixel overflow as scrollable", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(301);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    render(
      <TableScroll label="One-pixel table">
        <p>tight</p>
      </TableScroll>
    );
    expect(screen.getByRole("region", { name: "One-pixel table" }).getAttribute("tabindex")).toBe("0");
  });
});
