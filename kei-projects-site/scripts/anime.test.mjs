import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeTier, encodeTier, getEntry, groupByTier, sortSchedule } from "../public/anime/model.mjs";
import * as preferences from "../public/anime/preferences.mjs";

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

test("an explicit watch status can change a rated series back to in progress", () => {
  const entries = { a: { score: 4, characterScore: 3, seasons: { s1: 5 }, status: "watching", statusOverride: true } };
  assert.deepEqual(sortSchedule(shows, entries, ["watching"]).map(show => show.id), ["a"]);
  assert.deepEqual(getEntry(shows[0], entries), { ...entries.a, date: "" });
  assert.equal(encodeTier(shows, entries), "a:43.s1:5");
});

test("a planned title is unwatched, clears its overall tier, and keeps its related ratings", () => {
  const entries = {
    a: { score: 4, characterScore: 3, seasons: { s1: 5 }, status: "planned", statusOverride: true, date: "2027-01-03" },
  };
  assert.deepEqual(getEntry(shows[0], entries), {
    score: 0, characterScore: 3, seasons: { s1: 5 }, status: "planned", date: "2027-01-03",
  });
  assert.ok(!groupByTier(shows, entries).get(0).includes(shows[0]));
  assert.ok(sortSchedule(shows, entries).includes(shows[0]));
  assert.equal(encodeTier(shows, entries), "");
});

test("an explicitly unwatched title is separate from an unrated title", () => {
  const entries = { a: { status: "unwatched", statusOverride: true, score: 4, date: "2027-01-03" } };
  assert.deepEqual(getEntry(shows[0], entries), { score: 0, characterScore: 0, seasons: {}, status: "unwatched", date: "" });
  assert.deepEqual(groupByTier(shows, entries).get(0).map(show => show.id), ["b", "c"]);
  assert.deepEqual(sortSchedule(shows, entries, ["unwatched", "planned"]).map(show => show.id), ["a"]);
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

test("related works have independent rating IDs and old title IDs still load", () => {
  const catalog = JSON.parse(readFileSync(new URL("../public/anime/catalog.json", import.meta.url), "utf8"));
  const ids = catalog.flatMap(show => [show.id, ...show.installments.map(item => item.id)]);
  assert.equal(new Set(ids).size, ids.length);
  const kaito = catalog.find(show => show.id === "magic-kaito-1412");
  assert.equal(kaito.title, "まじっく快斗");
  assert.deepEqual(kaito.installments.map(item => item.title), ["まじっく快斗（2010〜2012年版）", "まじっく快斗1412"]);
  assert.equal(decodeTier(catalog, "magic-kaito-1412:50.magic-kaito-1412-s1:4")[kaito.id].seasons["magic-kaito-1412-s1"], 4);
  const shinchan = catalog.find(show => show.id === "crayon-shin-chan");
  assert.equal(shinchan.installments.filter(item => /^(映画 |しん次元)/.test(item.title)).length, 34);
});

test("editing a title, cover, and a season keeps the original rating IDs", () => {
  const edits = {
    a: {
      title: "A revised",
      description: "A series note",
      posterUrl: "https://example.com/cover.png",
      localCover: "data:image/jpeg;base64,AAAA",
      installments: [{ id: "s1", title: "New season name" }, { id: "a-user-1", title: "Movie" }],
    },
  };
  const local = preferences.parsePreferences(JSON.stringify({ edits }));
  const [show] = preferences.applyShowEdits(shows, local.edits);
  assert.equal(show.title, "A revised");
  assert.equal(show.description, "A series note");
  assert.equal(show.poster.url, edits.a.localCover);
  assert.deepEqual(show.installments, [{ id: "s1", title: "New season name" }, { id: "a-user-1", title: "Movie" }]);
  assert.deepEqual(getEntry(show, { a: { score: 4, seasons: { s1: 5 } } }).seasons, { s1: 5 });
  const shared = preferences.parsePreferences(JSON.stringify({ edits }), { shared: true });
  assert.equal(preferences.applyShowEdits(shows, shared.edits)[0].poster.url, edits.a.posterUrl);
  assert.equal(shared.edits.a.description, undefined);
});
