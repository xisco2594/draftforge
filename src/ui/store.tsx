import { createContext, useContext, useReducer, useSyncExternalStore, type Dispatch, type ReactNode } from "react";
import { buildSyntheticActiveDataset } from "../app/dataset.ts";
import { buildDemoState, parseDemoScenario } from "../app/demo.ts";
import { createInitialState, reducer, type Action, type AppState } from "../app/state.ts";

interface Store {
  readonly state: AppState;
  readonly dispatch: Dispatch<Action>;
}
const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ initial, children }: { initial?: AppState; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial, (i) => {
    if (i) return i;
    const base = createInitialState(buildSyntheticActiveDataset());
    const scenario = typeof window === "undefined" ? null : parseDemoScenario(window.location.search);
    return scenario ? buildDemoState(base, scenario) : base;
  });
  return <StoreContext.Provider value={{ state, dispatch }}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}

export const ROUTES = [
  { id: "board", label: "Series Board" },
  { id: "pool", label: "Pool Pressure" },
  { id: "tendencies", label: "Tendencies" },
  { id: "whatif", label: "What-if Ban" },
  { id: "edge", label: "Draft Edge" },
  { id: "report", label: "Match-Prep Report" },
  { id: "data", label: "Data & Import" },
] as const;
export type RouteId = (typeof ROUTES)[number]["id"];

export function routeFromHash(hash: string): RouteId {
  const id = hash.replace(/^#\/?/, "").split(/[?/]/)[0] ?? "";
  return ROUTES.find((r) => r.id === id)?.id ?? "board";
}

function subscribeHash(cb: () => void): () => void {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export function useHashRoute(): RouteId {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => ""
  );
  return routeFromHash(hash);
}
