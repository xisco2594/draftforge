import { currentTeams, seriesScoreLine } from "./app/selectors.ts";
import type { AppState } from "./app/state.ts";
import { Badge, LegalFooter } from "./ui/kit.tsx";
import { ROUTES, StoreProvider, useHashRoute, useStore, type RouteId } from "./ui/store.tsx";
import { BoardView } from "./ui/views/BoardView.tsx";
import { DataView } from "./ui/views/DataView.tsx";
import { EdgeView } from "./ui/views/EdgeView.tsx";
import { PoolView } from "./ui/views/PoolView.tsx";
import { ReportView } from "./ui/views/ReportView.tsx";
import { TendencyView } from "./ui/views/TendencyView.tsx";
import { WhatIfView } from "./ui/views/WhatIfView.tsx";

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
      return <DataView />;
  }
}

function Shell({ routeOverride }: { routeOverride?: RouteId }) {
  const hashRoute = useHashRoute();
  const route = routeOverride ?? hashRoute;
  const { state, dispatch } = useStore();
  const { game, blueTeam, redTeam } = currentTeams(state);
  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <h1>DraftForge</h1>
            <p>Fearless draft series planner. Evidence first: every number carries its n.</p>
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
      <div className="context" aria-label="Context">
        <Badge tone={state.dataset.kind === "synthetic" ? "cyan" : "amber"}>{state.dataset.kind === "synthetic" ? "synthetic data" : "imported data"}</Badge>
        <span>
          {state.series.config.format.toUpperCase()} - Fearless {state.series.config.fearlessMode} - Game {game.gameNumber}: <strong>{blueTeam.name}</strong> (Blue) vs <strong>{redTeam.name}</strong> (Red) - {seriesScoreLine(state)}
        </span>
      </div>
      {state.notice && (
        <div className={`notice notice-${state.notice.kind}`} role={state.notice.kind === "error" ? "alert" : "status"}>
          <span>{state.notice.text}</span>
          <button type="button" className="btn btn-small" onClick={() => dispatch({ type: "notice", notice: null })}>
            Dismiss
          </button>
        </div>
      )}
      <main id="main" className="main" data-route={route}>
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
