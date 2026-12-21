// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { RIOT_LEGAL_NOTICE } from "../src/legal.ts";
import { ROUTES } from "../src/ui/store.tsx";

const main = () => document.getElementById("main")!;

beforeEach(() => {
  window.location.hash = "";
  document.title = "";
});
afterEach(() => cleanup());

describe("skip link", () => {
  it("is a button (not an #main fragment link) and is the first tab stop", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(document.querySelector('a[href="#main"]')).toBeNull();
    const skip = screen.getByRole("button", { name: "Skip to content" });
    expect(skip.tagName).toBe("BUTTON");
    await user.tab();
    expect(document.activeElement).toBe(skip);
  });

  it("moves focus to <main id=main tabindex=-1> with Enter and with Space, without touching the hash route", async () => {
    const user = userEvent.setup();
    window.location.hash = "#/pool";
    render(<App />);
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("pool"));
    for (const key of ["{Enter}", " "]) {
      (document.activeElement as HTMLElement | null)?.blur();
      await user.tab();
      expect(document.activeElement?.textContent).toBe("Skip to content");
      await user.keyboard(key);
      expect(document.activeElement).toBe(main());
      expect(main().getAttribute("tabindex")).toBe("-1");
      expect(window.location.hash).toBe("#/pool");
      expect(main().getAttribute("data-route")).toBe("pool");
    }
  });

  it("works with a mouse click too and keeps the route", async () => {
    const user = userEvent.setup();
    window.location.hash = "#/edge";
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Skip to content" }));
    expect(document.activeElement).toBe(main());
    expect(window.location.hash).toBe("#/edge");
  });
});

describe("focus and announcements on route change", () => {
  it("does not steal focus on first load and sets the title", () => {
    render(<App />);
    expect(document.activeElement).toBe(document.body);
    expect(document.title).toBe("Series Board - DraftForge");
  });

  it("navigating with the keyboard (Tab to a nav link, Enter) changes route, focuses main, updates title and live region", async () => {
    const user = userEvent.setup();
    render(<App />);
    const nav = screen.getByRole("navigation", { name: "Views" });
    const link = within(nav).getByRole("link", { name: "Draft Edge" });
    link.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(window.location.hash).toBe("#/edge"));
    await waitFor(() => expect(document.activeElement).toBe(main()));
    expect(main().getAttribute("data-route")).toBe("edge");
    expect(document.title).toBe("Draft Edge - DraftForge");
    expect(screen.getByTestId("route-announcer").textContent).toBe("Draft Edge view");
    expect(within(nav).getByRole("link", { name: "Draft Edge" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Series Board" }).getAttribute("aria-current")).toBeNull();
  });

  it("every route is reachable by hash, focuses main, sets its own title and has exactly one h1, one main and the legal notice", async () => {
    render(<App />);
    act(() => {
      window.location.hash = "#/data"; // start away from the default route so every iteration is a real route change
    });
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("data"));
    for (const r of ROUTES) {
      act(() => {
        window.location.hash = `#/${r.id}`;
      });
      await waitFor(() => expect(main().getAttribute("data-route")).toBe(r.id));
      await waitFor(() => expect(document.activeElement).toBe(main()));
      expect(document.title).toBe(`${r.label} - DraftForge`);
      expect(main().getAttribute("aria-label")).toBe(r.label);
      expect(document.querySelectorAll("h1")).toHaveLength(1);
      expect(document.querySelectorAll("main")).toHaveLength(1);
      expect(document.body.textContent).toContain(RIOT_LEGAL_NOTICE);
    }
  });

  it("browser back/forward re-focuses the content and keeps the history entries", async () => {
    render(<App />);
    act(() => {
      window.location.hash = "#/pool";
    });
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("pool"));
    act(() => {
      window.location.hash = "#/whatif";
    });
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("whatif"));
    (document.activeElement as HTMLElement).blur();
    act(() => window.history.back());
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("pool"));
    await waitFor(() => expect(document.activeElement).toBe(main()));
    expect(window.location.hash).toBe("#/pool");
  });
});

describe("keyboard operability of the nav and the board", () => {
  it("all nav links are in the tab order after the skip button, in visual order", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.tab();
    const seen: string[] = [];
    for (let i = 0; i < ROUTES.length + 1; i++) {
      seen.push(document.activeElement?.textContent ?? "");
      await user.tab();
    }
    expect(seen).toEqual(["Skip to content", ...ROUTES.map((r) => r.label)]);
  });

  it("the champion picker is operable by keyboard (a champion button picks and advances the draft)", async () => {
    const user = userEvent.setup();
    render(<App />);
    const before = screen.getAllByRole("button").filter((b) => /^[^,]+, /.test(b.getAttribute("aria-label") ?? "")).length;
    expect(before).toBeGreaterThan(0);
    const first = screen.getAllByRole("button").find((b) => /^[^,]+, /.test(b.getAttribute("aria-label") ?? "") && !(b as HTMLButtonElement).disabled)!;
    first.focus();
    await user.keyboard("{Enter}");
    const disabledNow = screen.getAllByRole("button").filter((b) => /^[^,]+, /.test(b.getAttribute("aria-label") ?? "") && (b as HTMLButtonElement).disabled).length;
    expect(disabledNow).toBe(1);
    expect(screen.getByRole("button", { name: /Undo/ })).toHaveProperty("disabled", false);
  });
});

describe("route focus is limited to non-pointer navigation and preserves scroll", () => {
  const navLink = (name: string) => within(screen.getByRole("navigation", { name: "Views" })).getByRole("link", { name });

  it("a mouse click on a nav link changes route and announces it but does not move focus to main", async () => {
    const user = userEvent.setup();
    render(<App />);
    const focusSpy = vi.spyOn(main(), "focus");
    await user.click(navLink("Draft Edge"));
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("edge"));
    expect(screen.getByTestId("route-announcer").textContent).toBe("Draft Edge view");
    expect(document.title).toBe("Draft Edge - DraftForge");
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(main());
    focusSpy.mockRestore();
  });

  it("keyboard navigation focuses main with preventScroll: true", async () => {
    const user = userEvent.setup();
    render(<App />);
    const focusSpy = vi.spyOn(main(), "focus");
    navLink("Tendencies").focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("tendencies"));
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(main());
    focusSpy.mockRestore();
  });

  it("the last input decides: keyboard after mouse moves focus again, mouse after keyboard stops it", async () => {
    const user = userEvent.setup();
    render(<App />);
    const focusSpy = vi.spyOn(main(), "focus");
    await user.click(navLink("Pool Pressure"));
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("pool"));
    expect(focusSpy).not.toHaveBeenCalled();
    navLink("What-if Ban").focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("whatif"));
    expect(focusSpy).toHaveBeenCalledTimes(1);
    await user.click(navLink("Match-Prep Report"));
    await waitFor(() => expect(main().getAttribute("data-route")).toBe("report"));
    expect(focusSpy).toHaveBeenCalledTimes(1);
    focusSpy.mockRestore();
  });
});
