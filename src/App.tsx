import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { currentTeams, seriesScoreLine } from "./app/selectors.ts";
import { getNextSlot, getSeriesScore } from "./engine/fearless.ts";
import type { AppState } from "./app/state.ts";
import { Badge, LegalFooter } from "./ui/kit.tsx";
import { ROUTES, StoreProvider, useHashRoute, useStore, type RouteId } from "./ui/store.tsx";
import { BoardView } from "./ui/views/BoardView.tsx";
import { DataImportView } from "./ui/views/DataView.tsx";
import { EdgeView } from "./ui/views/EdgeView.tsx";
import { PoolView } from "./ui/views/PoolView.tsx";
import { ReportView } from "./ui/views/ReportView.tsx";
import { TendencyView } from "./ui/views/TendencyView.tsx";
import { WhatIfView } from "./ui/views/WhatIfView.tsx";

const PREP_STEPS = [
  { n: 1, href: "#/board", label: "Create a series" },
  { n: 2, href: "#/board", label: "Ban & pick" },
  { n: 3, href: null, label: "Undo" },
  { n: 4, href: "#/board", label: "Finish Game 1 and record the winner" },
  { n: 5, href: "#/board", label: "Fearless locks - Game 2" },
  { n: 6, href: "#/tendencies", label: "Trends & evidence" },
  { n: 7, href: "#/whatif", label: "Simulate a ban" },
  { n: 8, href: "#/report", label: "Export report" },
] as const;

/** Which prep-path step is current. Finished series are handled first; later games depend on Fearless mode. */
export function currentPrepStep(route: RouteId, state: AppState): number {
  if (route === "tendencies") return 6;
  if (route === "whatif") return 7;
  if (route === "report") return 8;
  if (route !== "board") return 0;
  const score = getSeriesScore(state.series);
  if (score.finished) return 8;
  const game = state.series.games[state.series.currentGameIndex];
  const next = getNextSlot(state.series);
  if (!next && game?.winnerSide === undefined) return 4;
  if (state.series.currentGameIndex === 0) return (game?.actions.length ?? 0) === 0 ? 1 : 2;
  if (state.series.config.fearlessMode === "off") return 2;
  return 5;
}

function PrepPath({ route }: { route: RouteId }) {
  const { state } = useStore();
  const current = currentPrepStep(route, state);
  return (
    <nav className="prep-path" aria-label="Prep path">
      <ol>
        {PREP_STEPS.map((step) => {
          const active = step.n === current;
          const className = active ? "prep-step active" : "prep-step";
          const body = (
            <>
              <span className="prep-n"><span className="prep-num">{step.n}</span></span>
              <span className="prep-label">{step.label}</span>
              {active && <span className="prep-now">Current</span>}
            </>
          );
          return (
            <li key={step.n}>
              {step.href ? (
                <a href={step.href} className={className} aria-current={active ? "step" : undefined}>
                  {body}
                </a>
              ) : (
                <span className={className} aria-current={active ? "step" : undefined}>
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ActiveView({ route }: { route: RouteId }) {
  switch (route) {
    case "board":
      return <BoardView />;
    case "pool":
      return <PoolView />;
    case "tendencies":
      return <TendencyView />;
    case "whatif":
      return <WhatIfView />;
    case "edge":
      return <EdgeView />;
    case "report":
      return <ReportView />;
    case "data":
      return <DataImportView />;
  }
}

function Shell({ routeOverride }: { routeOverride?: RouteId }) {
  const hashRoute = useHashRoute();
  const route = routeOverride ?? hashRoute;
  const { state, dispatch } = useStore();
  const { game, blueTeam, redTeam } = currentTeams(state);
  const mainRef = useRef<HTMLElement>(null);
  const firstRoute = useRef(true);
  // True while the last interaction was a pointer (mouse/touch/pen); any key press switches it back to false.
  const pointerNav = useRef(false);
  const [announcement, setAnnouncement] = useState("");
  const routeLabel = ROUTES.find((r) => r.id === route)?.label ?? "Series Board";

  useEffect(() => {
    const onPointer = () => {
      pointerNav.current = true;
    };
    const onKey = () => {
      pointerNav.current = false;
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("mousedown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("mousedown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // Route change: update the document title and announce the new view. Focus moves to the content only when the
  // navigation did not come from a pointer (keyboard, assistive tech, history), and with preventScroll so the
  // scroll position is preserved. A mouse/touch click never has its focus or scroll taken. The very first render
  // only sets the title so it does not steal focus on page load.
  useEffect(() => {
    document.title = `${routeLabel} - DraftForge`;
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    setAnnouncement(`${routeLabel} view`);
    if (!pointerNav.current) mainRef.current?.focus({ preventScroll: true });
  }, [routeLabel]);

  // A scrolled nav link still intersects the viewport, so a sliver under 44px fails the mobile tap target.
  useLayoutEffect(() => {
    const nav = document.querySelector<HTMLElement>(".topbar nav");
    if (!nav) return;
    const linksOf = () => [...nav.querySelectorAll<HTMLElement>(".nav-link")];
    const fit = (revealActive: boolean) => {
      const links = linksOf();
      links.forEach((link) => {
        link.style.visibility = "";
        link.style.marginLeft = "";
      });
      nav.style.removeProperty("width");
      nav.style.removeProperty("max-width");
      nav.style.removeProperty("margin-left");
      if (window.innerWidth > 600) return;
      const active = nav.querySelector<HTMLElement>(".nav-link.active") ?? links[0];
      if (!active || !links.length) return;
      if (revealActive) {
        const navLeft = nav.getBoundingClientRect().left;
        const activeRect = active.getBoundingClientRect();
        if (activeRect.right <= 44 || activeRect.left > window.innerWidth - 44) {
          nav.scrollLeft += activeRect.left - navLeft;
        }
      }
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        for (const link of links) {
          const r = link.getBoundingClientRect();
          const vis = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
          if (!(vis > 0 && vis < 44)) continue;
          if (r.left < 0) {
            nav.scrollLeft += Math.ceil(r.right);
            moved = true;
          } else if (r.left < window.innerWidth) {
            link.style.marginLeft = `${Math.ceil(window.innerWidth - r.left)}px`;
            moved = true;
          }
        }
        if (!moved) break;
      }
      for (const link of links) {
        const r = link.getBoundingClientRect();
        const vis = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
        if (vis > 0 && vis < 44) link.style.visibility = "hidden";
      }
    };
    const align = () => fit(true);
    const onScrollEnd = () => fit(false);
    align();
    void document.fonts?.ready.then(align);
    nav.addEventListener("scrollend", onScrollEnd);
    window.addEventListener("resize", align);
    return () => {
      nav.removeEventListener("scrollend", onScrollEnd);
      window.removeEventListener("resize", align);
    };
  }, [route]);

  // A real button, not <a href="#main">: a fragment link would overwrite the hash used by the router (#/route).
  const skipToContent = () => mainRef.current?.focus();

  return (
    <div className="app">
      <button type="button" className="skip" onClick={skipToContent}>
        Skip to content
      </button>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div className="brand-copy">
            <h1>DraftForge</h1>
            <p className="brand-tagline">Fearless draft series planner. Evidence first: every number carries its n.</p>
          </div>
        </div>
        <nav aria-label="Views">
          <ul className="nav">
            {ROUTES.map((r) => (
              <li key={r.id}>
                <a href={`#/${r.id}`} className={r.id === route ? "nav-link active" : "nav-link"} aria-current={r.id === route ? "page" : undefined}>
                  {r.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <div className="top-band">
        <PrepPath route={route} />
        <div className="context">
          <Badge tone={state.dataset.kind === "synthetic" ? "cyan" : "amber"}>{state.dataset.kind === "synthetic" ? "synthetic data" : "imported data"}</Badge>
          <span>
            {state.series.config.format.toUpperCase()} - Fearless {state.series.config.fearlessMode} - Game {game.gameNumber}: <strong>{blueTeam.name}</strong> (Blue) vs <strong>{redTeam.name}</strong> (Red) - {seriesScoreLine(state)}
          </span>
        </div>
      </div>
      {state.notice && (
        <div className={`notice notice-${state.notice.kind}`} role={state.notice.kind === "error" ? "alert" : "status"}>
          <span>{state.notice.text}</span>
          <button type="button" className="btn btn-small" onClick={() => dispatch({ type: "notice", notice: null })}>
            Dismiss
          </button>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="route-announcer">
        {announcement}
      </div>
      <main id="main" ref={mainRef} tabIndex={-1} className="main" data-route={route} aria-label={routeLabel}>
        <ActiveView route={route} />
      </main>
      <LegalFooter />
    </div>
  );
}

export function App({ initialState, route }: { initialState?: AppState; route?: RouteId }) {
  return (
    <StoreProvider {...(initialState ? { initial: initialState } : {})}>
      <Shell {...(route ? { routeOverride: route } : {})} />
    </StoreProvider>
  );
}
