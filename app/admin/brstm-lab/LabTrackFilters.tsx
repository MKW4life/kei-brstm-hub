"use client";

import { useState } from "react";
import type { LabTrack } from "@/lib/brstmLabTypes";
import styles from "./lab.module.css";

export function useLabTrackFilters(tracks: LabTrack[], disabled = false) {
  const [query, setQuery] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const [matchAny, setMatchAny] = useState(false);
  const [sort, setSort] = useState("title");
  const [loopOnly, setLoopOnly] = useState(false);
  const [bothVersions, setBothVersions] = useState(false);
  const keyword = query.trim().toLowerCase();
  const tags = tagQuery.split(",").map(tag => tag.trim().replace(/^#/, "").toLowerCase()).filter(Boolean);
  const filtered = tracks.filter(track => {
    const ownTags = (track.tags ?? []).map(tag => tag.toLowerCase());
    return (!keyword || [track.title, track.titleEn, track.category, ...ownTags].some(value => value?.toLowerCase().includes(keyword)))
      && (!tags.length || (matchAny ? tags.some(tag => ownTags.includes(tag)) : tags.every(tag => ownTags.includes(tag))))
      && (!loopOnly || track.versions.some(audio => audio.variant === "normal" && audio.loopStart !== null))
      && (!bothVersions || ["normal", "lap3"].every(variant => track.versions.some(audio => audio.variant === variant)));
  }).sort((left, right) => {
    if (sort === "title") return left.title.localeCompare(right.title, "ja");
    const date = (left.createdAt ?? "").localeCompare(right.createdAt ?? "") || left.id - right.id;
    return sort === "new" ? -date : date;
  });

  const controls = <fieldset className={styles.trackFilters} aria-label="曲の絞り込み" disabled={disabled}>
    <input type="search" aria-label="曲を検索" placeholder="曲を検索" value={query} onChange={event => setQuery(event.target.value)} />
    <input type="search" aria-label="タグで絞り込み" placeholder="タグで絞り込み" value={tagQuery} onChange={event => setTagQuery(event.target.value)} />
    {tags.length > 1 && <select aria-label="タグの一致条件" value={matchAny ? "any" : "all"} onChange={event => setMatchAny(event.target.value === "any")}>
      <option value="all">すべて含む</option><option value="any">いずれかを含む</option>
    </select>}
    <select aria-label="曲の並び順" value={sort} onChange={event => setSort(event.target.value)}>
      <option value="title">曲名順</option><option value="new">新しい順</option><option value="old">古い順</option>
    </select>
    <label><input type="checkbox" checked={loopOnly} onChange={event => setLoopOnly(event.target.checked)} /> ループあり</label>
    <label><input type="checkbox" checked={bothVersions} onChange={event => setBothVersions(event.target.checked)} /> Lap 3あり</label>
  </fieldset>;
  return { controls, filtered };
}
