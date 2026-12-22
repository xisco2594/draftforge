// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/ui/ErrorBoundary.tsx";

afterEach(() => cleanup());

function Boom(): never {
  throw new Error("synthetic render failure");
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

  it("shows an accessible alert with a reload button and the technical details instead of a blank page", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("unexpected error");
    expect(alert.textContent).toContain("all data stays in this browser");
    expect(screen.getByRole("button", { name: "Reload DraftForge" })).toBeTruthy();
    expect(screen.getByText("synthetic render failure")).toBeTruthy();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
