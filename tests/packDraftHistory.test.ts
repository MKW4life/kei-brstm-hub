import assert from "node:assert/strict";
import test from "node:test";
import { createPackDraftHistory, packDraftReducer } from "../lib/packDraftHistory.ts";

test("undo and redo restore a cleared draft with all normal assignments and Lap 3 overrides", () => {
  const original = { assignments: { "shared-n-circuit32": 12, moo: 32 }, lap3Overrides: { moo: { trackId: 14, version: "normal" as const } } };
  const start = createPackDraftHistory(original);
  const cleared = packDraftReducer(start, { type: "edit", update: () => ({ assignments: {}, lap3Overrides: {} }) });
  assert.deepEqual(cleared.current, { assignments: {}, lap3Overrides: {} });
  const undone = packDraftReducer(cleared, { type: "undo" });
  assert.deepEqual(undone.current, original);
  assert.deepEqual(packDraftReducer(undone, { type: "redo" }).current, cleared.current);
});

test("a new edit after undo replaces the redo history while a no-op preserves it", () => {
  const start = createPackDraftHistory();
  const first = packDraftReducer(start, { type: "edit", update: draft => ({ ...draft, assignments: { luigi: 1 } }) });
  const back = packDraftReducer(first, { type: "undo" });
  assert.equal(packDraftReducer(back, { type: "edit", update: draft => draft }), back);
  const next = packDraftReducer(back, { type: "edit", update: draft => ({ ...draft, assignments: { moo: 2 } }) });
  assert.equal(next.future.length, 0);
  assert.deepEqual(next.current.assignments, { moo: 2 });
});
