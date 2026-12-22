// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/ui/ErrorBoundary.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Thrower({ value }: { value: unknown }): never {
  throw value;
}

function renderBroken(value: unknown, onRecover?: () => void) {
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(
    <ErrorBoundary {...(onRecover ? { onRecover } : {})}>
      <Thrower value={value} />
    </ErrorBoundary>
  );
  return spy;
}

describe("ErrorBoundary (error state)", () => {
  it("renders its children when nothing throws", () => {
    render(
      <ErrorBoundary>
        <p>all good</p>
      </ErrorBoundary>
    );
    expect(screen.getByText("all good")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an accessible alert, moves focus to the heading and logs the DraftForge diagnostic", () => {
    const spy = renderBroken(new Error("synthetic render failure"));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("could not display this view");
    expect(alert.textContent).toContain("processed locally");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /could not display/i }));
    expect(spy.mock.calls.some((c) => c[0] === "DraftForge render error:" && (c[1] as Error).message === "synthetic render failure")).toBe(true);
  });

  it("keeps the technical details collapsed but available", async () => {
    renderBroken(new Error("synthetic render failure"));
    const details = document.querySelector("details")!;
    expect(details.open).toBe(false);
    await userEvent.click(screen.getByText("Technical details"));
    expect(details.open).toBe(true);
    expect(screen.getByText("synthetic render failure")).toBeTruthy();
  });

  it.each([
    ["a string", "plain failure", "plain failure"],
    ["null", null, "Unknown error"],
    ["false", false, "Unknown error"],
    ["an empty string", "", "Unknown error"],
    ["an object", { weird: true }, "Unknown error"],
  ])("still shows the fallback (never the children again) when %s is thrown", (_label, thrown, detail) => {
    renderBroken(thrown);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.querySelector("details pre")?.textContent).toBe(detail);
  });

  it("survives an Error whose message getter throws and truncates huge messages", () => {
    const nasty = new Error("x");
    Object.defineProperty(nasty, "message", {
      get() {
        throw new Error("getter failure");
      },
    });
    renderBroken(nasty);
    expect(document.querySelector("details pre")?.textContent).toBe("Unknown error");
    cleanup();
    renderBroken(new Error("y".repeat(5000)));
    const text = document.querySelector("details pre")?.textContent ?? "";
    expect(text.length).toBeLessThan(600);
    expect(text.endsWith("...")).toBe(true);
  });

  it("runs the recovery action when the reload button is pressed", async () => {
    const onRecover = vi.fn();
    renderBroken(new Error("x"), onRecover);
    await userEvent.click(screen.getByRole("button", { name: "Reload DraftForge" }));
    expect(onRecover).toHaveBeenCalledTimes(1);
  });
});
