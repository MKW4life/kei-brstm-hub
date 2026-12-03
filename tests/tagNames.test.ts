import test from "node:test";
import assert from "node:assert/strict";
import { buildTagAliases, buildTagSuggestions, normalizeTag, tagSearchText } from "../lib/tagNames.ts";

test("Japanese, English and abbreviations resolve to the original stored tags", () => {
  const tags = buildTagSuggestions(["BW, Pokemon, ポケモン不思議のダンジョン, PokéPark 2", "BW"]);
  const aliases = buildTagAliases(tags);
  assert.equal(tags.length, 4);
  assert.equal(tags[0].name, "BW");
  assert.equal(tags[0].name_ja, "ポケットモンスター ブラック・ホワイト");
  assert.equal(tags[0].name_en, "Pokémon Black and White");
  assert.equal(aliases.get(normalizeTag("#ポケモンBW")), "bw");
  assert.equal(aliases.get(normalizeTag("Pokémon")), "pokemon");
  assert.equal(aliases.get(normalizeTag("PMD")), "ポケモン不思議のダンジョン");
  assert.equal(aliases.get(normalizeTag("PokePark 2")), normalizeTag("PokéPark 2"));
  assert.match(tagSearchText("BW", new Map(tags.map(tag => [normalizeTag(tag.name), tag]))), /black and white/);
});

test("custom definitions can override English while blank values use the existing translation", () => {
  const [custom, original, renamed] = buildTagSuggestions(["自由タグ", "Pokemon", "仮面ライダー"], [
    { name: "自由タグ", name_en: "Custom" },
    { name: "Pokemon", name_en: "" },
  ]);
  assert.equal(custom.name_en, "Custom");
  assert.equal(original.name_en, "Pokémon");
  assert.equal(renamed.name_en, "Kamen Rider");
  assert.equal(renamed.name_ja, "仮面ライダー");
});
