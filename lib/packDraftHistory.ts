export type Lap3Override = { trackId: number; version: "normal" | "lap3" };
export type PackDraft = {
  assignments: Record<string, number>;
  lap3Overrides: Record<string, Lap3Override>;
};

export function getUsedTrackIds({ assignments, lap3Overrides }: PackDraft, excludeSlotKey?: string) {
  const used = new Set<number>();
  for (const [key, trackId] of Object.entries(assignments)) {
    if (key === excludeSlotKey || trackId == null) continue;
    used.add(trackId);
    const override = lap3Overrides[key];
    if (override) used.add(override.trackId);
  }
  return used;
}

const historyLimit = 40;
const emptyDraft: PackDraft = { assignments: {}, lap3Overrides: {} };

type History = { current: PackDraft; past: PackDraft[]; future: PackDraft[] };
type Action = { type: "restore"; history: History }
  | { type: "edit"; update: (draft: PackDraft) => PackDraft }
  | { type: "undo" | "redo" };

function isDraft(value: unknown): value is PackDraft {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<PackDraft>;
  return [item.assignments, item.lap3Overrides].every(part => part && typeof part === "object" && !Array.isArray(part));
}

export function createPackDraftHistory(current = emptyDraft, past?: unknown, future?: unknown): History {
  return {
    current: isDraft(current) ? current : emptyDraft,
    past: Array.isArray(past) ? past.filter(isDraft).slice(-historyLimit) : [],
    future: Array.isArray(future) ? future.filter(isDraft).slice(0, historyLimit) : [],
  };
}

export function packDraftReducer(state: History, action: Action): History {
  if (action.type === "restore") return action.history;
  if (action.type === "edit") {
    const current = action.update(state.current);
    if (current === state.current) return state;
    return { current, past: [...state.past, state.current].slice(-historyLimit), future: [] };
  }
  if (action.type === "undo") {
    if (!state.past.length) return state;
    return { current: state.past.at(-1)!, past: state.past.slice(0, -1), future: [state.current, ...state.future].slice(0, historyLimit) };
  }
  if (!state.future.length) return state;
  return { current: state.future[0], past: [...state.past, state.current].slice(-historyLimit), future: state.future.slice(1) };
}
