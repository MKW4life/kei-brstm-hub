import assert from "node:assert/strict";
import test from "node:test";
import { createPackDraftHistory, getUsedTrackIds, packDraftReducer } from "../lib/packDraftHistory.ts";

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

test("the used-track filter counts normal assignments and active Lap 3 overrides", () => {
  const draft = {
    assignments: { "shared-n-circuit32": 12, moo: 32, mushroom: 32 },
    lap3Overrides: {
      "shared-n-circuit32": { trackId: 32, version: "normal" as const },
      moo: { trackId: 14, version: "lap3" as const },
      empty: { trackId: 99, version: "normal" as const },
    },
  };

  assert.deepEqual(getUsedTrackIds(draft), new Set([12, 32, 14]));
  assert.deepEqual(getUsedTrackIds(draft, "shared-n-circuit32"), new Set([32, 14]));
  assert.deepEqual(getUsedTrackIds(draft, "moo"), new Set([12, 32]));
});
