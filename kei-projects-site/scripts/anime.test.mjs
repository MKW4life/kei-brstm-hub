import test from "node:test";
import assert from "node:assert/strict";
import { getEntry, groupByTier, sortSchedule } from "../public/anime/model.mjs";

const shows = [
  { id: "a", title: "A", installments: [{ id: "s1", title: "第1期" }] },
  { id: "b", title: "B", collection: "memo", installments: [] },
  { id: "c", title: "C", installments: [] },
];

test("only an overall rating places a series into a numbered tier", () => {
  const tiers = groupByTier(shows, { a: { seasons: { s1: 5 } }, b: { score: 3 } });
  assert.deepEqual(tiers.get(3).map(show => show.id), ["b"]);
  assert.deepEqual(tiers.get(0).map(show => show.id), ["a", "c"]);
  assert.equal(tiers.get(5).length, 0);
});

test("watch schedule places dated plans first, then undated plans and memo candidates", () => {
  const rows = sortSchedule(shows, {
    a: { status: "planned" },
    c: { status: "watching", date: "2026-12-21" },
  });
  assert.deepEqual(rows.map(show => show.id), ["c", "a", "b"]);
  assert.deepEqual(sortSchedule(shows, { b: { status: "watched" } }), []);
});

test("saved ratings are bounded and season entries are specific to the series", () => {
  assert.deepEqual(getEntry(shows[0], {
    a: { score: 6, seasons: { s1: 4, stray: 5 }, status: "bad", date: "2026-02-31" },
  }), { score: 0, seasons: { s1: 4 }, status: "", date: "" });
});
