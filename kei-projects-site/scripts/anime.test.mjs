import test from "node:test";
import assert from "node:assert/strict";
import { decodeTier, encodeTier, getEntry, groupByTier, sortSchedule } from "../public/anime/model.mjs";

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

test("plans and in-progress titles appear in separate lists", () => {
  const entries = {
    a: { status: "planned" },
    c: { status: "watching", date: "2026-12-21" },
  };
  assert.deepEqual(sortSchedule(shows, entries).map(show => show.id), ["a", "b"]);
  assert.deepEqual(sortSchedule(shows, entries, ["watching"]).map(show => show.id), ["c"]);
  assert.deepEqual(sortSchedule(shows, { b: { status: "watched" } }), []);
});

test("an overall rating marks the title watched even with an older plan, while season-only ratings preserve progress", () => {
  const entries = {
    a: { score: 4, status: "planned", date: "2026-12-22", seasons: { s1: 5 } },
    c: { status: "watching" },
  };
  assert.deepEqual(getEntry(shows[0], entries), { score: 4, characterScore: 0, status: "watched", date: "", seasons: { s1: 5 } });
  assert.deepEqual(sortSchedule(shows, entries, ["watched"]).map(show => show.id), ["a"]);
  assert.deepEqual(getEntry(shows[0], { a: { status: "watching", seasons: { s1: 5 } } }).status, "watching");
});

test("saved ratings are bounded and season entries are specific to the series", () => {
  assert.deepEqual(getEntry(shows[0], {
    a: { score: 6, seasons: { s1: 4, stray: 5 }, status: "bad", date: "2026-02-31" },
  }), { score: 0, characterScore: 0, seasons: { s1: 4 }, status: "", date: "" });
});

test("the tier share link round-trips ratings without leaking dates or watch-list entries", () => {
  const entries = {
    a: { score: 3, characterScore: 5, seasons: { s1: 4 }, status: "watched", date: "2026-12-23" },
    b: { characterScore: 3, status: "planned", date: "2027-01-02" },
  };
  const shared = encodeTier(shows, entries);
  assert.equal(shared, "a:35.s1:4");
  assert.deepEqual(decodeTier(shows, shared), { a: { score: 3, characterScore: 5, seasons: { s1: 4 } } });
  assert.equal(decodeTier(shows, "a:67.fake:5,unknown:45"), null);
});
