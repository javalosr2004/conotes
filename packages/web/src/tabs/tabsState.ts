export interface TabsState {
  open: readonly string[];
  active: string | null;
  recent: readonly string[];
}

export const noTabs: TabsState = { open: [], active: null, recent: [] };

const recentLimit = 20;

function withRecent(recent: readonly string[], id: string): string[] {
  return [id, ...recent.filter((other) => other !== id)].slice(0, recentLimit);
}

export function openTab(state: TabsState, id: string): TabsState {
  if (state.active === id) return state;
  const recent = withRecent(state.recent, id);
  if (state.open.includes(id)) return { ...state, active: id, recent };
  const at = state.active === null ? -1 : state.open.indexOf(state.active);
  const open = [...state.open];
  open.splice(at === -1 ? open.length : at + 1, 0, id);
  return { open, active: id, recent };
}

export function closeTab(state: TabsState, id: string): TabsState {
  const at = state.open.indexOf(id);
  if (at === -1) return state;
  const open = state.open.filter((other) => other !== id);
  if (state.active !== id) return { ...state, open };
  const active = open[Math.min(at, open.length - 1)] ?? null;
  const recent = state.recent.filter((other) => other !== id);
  return {
    open,
    active,
    recent: active === null ? recent : withRecent(recent, active),
  };
}

export function forgetTabs(
  state: TabsState,
  isKnown: (id: string) => boolean,
): TabsState {
  if (state.open.every(isKnown)) return state;
  return state.open
    .filter((id) => !isKnown(id))
    .reduce((next, id) => closeTab(next, id), state);
}
