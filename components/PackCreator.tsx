"use client";

import { useEffect, useMemo, useReducer, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { packFiles, lap3OutputName } from "@/lib/packFiles";
import { assignmentKey, battleGroups, optionGroups, raceGroups, type Slot, type SlotGroup } from "@/lib/packSlots";
import { extraSceneGroups, labPackGroups as allGroups } from "@/lib/brstmLabSlots";
import { getHubOggSource, type HubOggCatalog } from "@/lib/hubOgg";
import { getHubBrstm } from "@/lib/hubOggClient";
import { createPackDraftHistory, getUsedTrackIds, packDraftReducer, type Lap3Override, type PackDraft } from "@/lib/packDraftHistory";
import { createStoredZip, type ZipEntry } from "@/lib/simpleZip";
import TagSearchInput from "@/components/TagSearchInput";
import HelpTip from "@/components/HelpTip";
import { buildTagAliases, buildTagSuggestions, normalizeTag, type TagDefinition } from "@/lib/tagNames";
import styles from "./PackCreator.module.css";

type PackTrack = {
  id: number;
  title: string;
  title_en: string;
  category: string;
  tags: string;
  loop_type: string;
  brstm_url: string;
  preview_url: string;
  brstm_lap3_url: string;
  preview_lap3_url: string;
  created_at: string;
};

const trackSortLabels = {
  newest: { ja: "新しい順", en: "Newest first" },
  oldest: { ja: "古い順", en: "Oldest first" },
  titleAsc: { ja: "曲名の昇順", en: "Title ascending" },
  titleDesc: { ja: "曲名の降順", en: "Title descending" },
};
type TrackSort = keyof typeof trackSortLabels;

type Lap3Version = "normal" | "lap3";

function brstmForVersion(track: PackTrack, version: Lap3Version) {
  return version === "lap3" ? track.brstm_lap3_url : track.brstm_url;
}

function previewForVersion(track: PackTrack, version: Lap3Version, catalog: HubOggCatalog) {
  const original = brstmForVersion(track, version);
  return getHubOggSource(catalog, original)?.url ?? (version === "lap3" ? track.preview_lap3_url : track.preview_url);
}

function displayTrackTitle(track: PackTrack, language: "ja" | "en") {
  return language === "en" ? track.title_en || track.title : track.title;
}

function hasLoop(track: PackTrack) {
  return track.loop_type === "loop" || track.loop_type === "perfect_loop";
}

function parseTagSearch(
  value: string,
  aliasMap?: ReadonlyMap<string, string>
) {
  const seen = new Set<string>();

  return value
    .split(",")
    .map(normalizeTag)
    .filter(Boolean)
    .map((tag) => aliasMap?.get(tag) ?? tag)
    .filter((tag) => {
      if (seen.has(tag)) return false;
      seen.add(tag);
      return true;
    });
}

function matchesTagSearch(
  tagsValue: string,
  searchValue: string,
  mode: "all" | "any",
  aliasMap?: ReadonlyMap<string, string>
) {
  const requested = parseTagSearch(searchValue, aliasMap);
  if (requested.length === 0) return true;

  const tags = new Set(
    (tagsValue || "No tag")
      .split(",")
      .map(normalizeTag)
      .filter(Boolean)
  );

  return mode === "all"
    ? requested.every((tag) => tags.has(tag))
    : requested.some((tag) => tags.has(tag));
}

export default function PackCreator({
  tracks,
  tagDefinitions,
  language,
  volume,
  oggCatalog,
  playingKey,
  onPreview,
}: {
  tracks: PackTrack[];
  tagDefinitions: TagDefinition[];
  language: "ja" | "en";
  volume: number;
  oggCatalog: HubOggCatalog;
  playingKey: string | null;
  onPreview: (
    track: PackTrack,
    version: Lap3Version,
    label: string
  ) => void;
}) {
  const [history, dispatch] = useReducer(packDraftReducer, undefined, () => createPackDraftHistory());
  const draft = history.current;
  const { assignments, lap3Overrides } = draft;
  const [lap3EditorSlot, setLap3EditorSlot] = useState<Slot | null>(null);
  const [lap3DraftTrackId, setLap3DraftTrackId] = useState<number | null>(null);
  const [lap3DraftVersion, setLap3DraftVersion] = useState<Lap3Version>("normal");
  const [lap3Query, setLap3Query] = useState("");
  const [lap3TagQuery,setLap3TagQuery]=useState("");
  const [lap3TagMode,setLap3TagMode]=useState<"all"|"any">("all");
  const [query, setQuery] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const [tagMatchMode, setTagMatchMode] = useState<"all" | "any">("all");
  const [loopOnly, setLoopOnly] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [bothVersionsOnly, setBothVersionsOnly] = useState(false);
  const [hideUsedTracks, setHideUsedTracks] = useState(false);
  const [trackSort, setTrackSort] = useState<TrackSort>("titleAsc");
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [draftStatus, setDraftStatus] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const draftKey = "kei-brstm-pack-draft-v1";

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const draft = JSON.parse(raw) as PackDraft & { version: number; past?: unknown; future?: unknown };
        if (draft.version === 1) {
          dispatch({ type: "restore", history: createPackDraftHistory({ assignments: draft.assignments, lap3Overrides: draft.lap3Overrides }, draft.past, draft.future) });
        }
      }
    } catch {
      setDraftStatus("保存済みの編集データを復元できませんでした");
    }
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ version: 1, ...history.current, past: history.past, future: history.future }));
    } catch {
      setDraftStatus("自動保存に失敗しました");
    }
  }, [history, draftReady]);

  function editDraft(update: (draft: PackDraft) => PackDraft) {
    dispatch({ type: "edit", update });
    setErrorMessage("");
    setDraftStatus("");
  }

  function moveHistory(type: "undo" | "redo") {
    dispatch({ type });
    setLap3EditorSlot(null);
    setErrorMessage("");
    setDraftStatus("");
  }

  function exportDraft() {
    const data = JSON.stringify({version: 1, assignments, lap3Overrides}, null, 2);
    const url = URL.createObjectURL(new Blob([data], {type:"application/json"}));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "Kei_BRSTM_Pack_Draft.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importDraft(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 1048576) throw new Error("Too large");
      const draft = JSON.parse(await file.text()) as {version?:number;assignments?:Record<string,number>;lap3Overrides?:Record<string,Lap3Override>};
      if (draft.version !== 1 || !draft.assignments || !draft.lap3Overrides ||
          Array.isArray(draft.assignments) || Array.isArray(draft.lap3Overrides)) throw new Error("Invalid draft");
      const validKeys = new Set(allGroups.flatMap(group => group.slots.map(assignmentKey)));
      const nextAssignments: Record<string, number> = {};
      for (const [key, id] of Object.entries(draft.assignments)) {
        if (validKeys.has(key) && Number.isSafeInteger(id) && trackMap.has(id)) nextAssignments[key] = id;
      }
      const nextOverrides: Record<string, Lap3Override> = {};
      for (const [key, override] of Object.entries(draft.lap3Overrides)) {
        if (validKeys.has(key) && override && Number.isSafeInteger(override.trackId) &&
            trackMap.has(override.trackId) && ["normal", "lap3"].includes(override.version)) nextOverrides[key] = override;
      }
      editDraft(() => ({ assignments: nextAssignments, lap3Overrides: nextOverrides }));
      setDraftStatus(language === "ja" ? "編集データを読み込みました" : "Draft imported");
    } catch {
      setDraftStatus(language === "ja" ? "編集データを読み込めませんでした" : "Invalid draft file");
    } finally {
      event.target.value = "";
    }
  }


  const trackMap = useMemo(
    () => new Map(tracks.map((track) => [track.id, track])),
    [tracks]
  );

  const tagSearchSuggestions = useMemo(() => buildTagSuggestions(
    tracks.map(track => track.tags || "No tag"), tagDefinitions,
  ).sort((a, b) => a.name.localeCompare(b.name)), [tracks, tagDefinitions]);
  const tagAliasMap = useMemo(() => buildTagAliases(tagSearchSuggestions), [tagSearchSuggestions]);

  const usedTrackIds = useMemo(() => getUsedTrackIds(draft), [draft]);
  const lap3SlotKey = lap3EditorSlot ? assignmentKey(lap3EditorSlot) : undefined;
  const lap3UsedTrackIds = useMemo(
    () => getUsedTrackIds(draft, lap3SlotKey),
    [draft, lap3SlotKey]
  );

  const compareTracks = useMemo(() => {
    const titleOrder = new Intl.Collator(language, { numeric: true });

    return (a: PackTrack, b: PackTrack) => {
      if (trackSort === "newest" || trackSort === "oldest") {
        const aDate = Date.parse(a.created_at);
        const bDate = Date.parse(b.created_at);
        // Undated tracks stay at the end in both date orders.
        if (Number.isFinite(aDate) !== Number.isFinite(bDate)) {
          return Number.isFinite(aDate) ? -1 : 1;
        }
        if (Number.isFinite(aDate) && aDate !== bDate) {
          return trackSort === "newest" ? bDate - aDate : aDate - bDate;
        }
      }
      const byTitle = titleOrder.compare(displayTrackTitle(a, language), displayTrackTitle(b, language));
      return (trackSort === "titleDesc" ? -byTitle : byTitle) || a.id - b.id;
    };
  }, [language, trackSort]);

  const sortControl = (
    <label className={styles.trackSort}>
      {language === "ja" ? "並び順" : "Sort by"}
      <select value={trackSort} onChange={(event) => setTrackSort(event.target.value as TrackSort)}>
        {Object.entries(trackSortLabels).map(([value, labels]) => (
          <option key={value} value={value}>{labels[language]}</option>
        ))}
      </select>
    </label>
  );

  const usedTracksFilter = (
    <button
      type="button"
      aria-pressed={hideUsedTracks}
      onClick={() => setHideUsedTracks((current) => !current)}
    >
      {language === "ja" ? "未使用のみ" : "Unused"}
    </button>
  );

  const filteredTracks = useMemo(() => {
    const keyword = query.trim().toLowerCase();

    return tracks
      .filter((track) => !hideUsedTracks || !usedTrackIds.has(track.id))
      .filter((track) =>
        [
          track.title,
          track.title_en,
          track.category,
        ]
          .join(" ")
          .toLowerCase()
          .includes(keyword)
      )
      .filter((track) =>
        matchesTagSearch(track.tags, tagQuery, tagMatchMode, tagAliasMap)
      )
      .filter((track) => !loopOnly || hasLoop(track))
      .filter((track) =>
        !bothVersionsOnly || (track.brstm_url?.trim() && track.brstm_lap3_url?.trim())
      )
      .sort(compareTracks);
  }, [tracks, hideUsedTracks, usedTrackIds, query, tagQuery, tagMatchMode, tagAliasMap, loopOnly, bothVersionsOnly, compareTracks]);

  const lap3Candidates = useMemo(() => {
    const keyword = lap3Query.trim().toLocaleLowerCase();
    return tracks
      .filter((track) => !hideUsedTracks || !lap3UsedTrackIds.has(track.id))
      .filter((track) => track.brstm_url || track.brstm_lap3_url)
      .filter((track) =>
        [track.title, track.title_en, track.category].join(" ").toLocaleLowerCase().includes(keyword)
      )
      .filter(track=>matchesTagSearch(track.tags,lap3TagQuery,lap3TagMode,tagAliasMap))
      .sort(compareTracks);
  }, [tracks, hideUsedTracks, lap3UsedTrackIds, lap3Query, lap3TagQuery, lap3TagMode, tagAliasMap, compareTracks]);

  const lap3DraftTrack = lap3DraftTrackId != null ? trackMap.get(lap3DraftTrackId) : null;
  const lap3DraftValid = Boolean(lap3DraftTrack && brstmForVersion(lap3DraftTrack, lap3DraftVersion));

  function openLap3Editor(slot: Slot) {
    const existing = lap3Overrides[assignmentKey(slot)];
    setLap3EditorSlot(slot);
    setLap3DraftTrackId(existing?.trackId ?? null);
    setLap3DraftVersion(existing?.version ?? "normal");
    setLap3Query("");
    setLap3TagQuery(tagQuery);setLap3TagMode(tagMatchMode);
  }

  function chooseLap3Track(track: PackTrack) {
    const version = brstmForVersion(track, lap3DraftVersion)
      ? lap3DraftVersion
      : track.brstm_url ? "normal" : "lap3";
    setLap3DraftTrackId(track.id);
    setLap3DraftVersion(version);
  }

  function saveLap3Editor() {
    if (!lap3EditorSlot || !lap3DraftTrack || !lap3DraftValid) return;
    const key = assignmentKey(lap3EditorSlot);
    editDraft(current => {
      const existing = current.lap3Overrides[key];
      if (existing?.trackId === lap3DraftTrack.id && existing.version === lap3DraftVersion) return current;
      return { ...current, lap3Overrides: { ...current.lap3Overrides, [key]: { trackId: lap3DraftTrack.id, version: lap3DraftVersion } } };
    });
    setLap3EditorSlot(null);
  }

  function clearLap3Override(slot: Slot) {
    const key = assignmentKey(slot);
    editDraft(current => {
      if (!(key in current.lap3Overrides)) return current;
      const next = { ...current.lap3Overrides };
      delete next[key];
      return { ...current, lap3Overrides: next };
    });
  }

  const assignedKeys = Object.keys(assignments).filter(
    (key) => assignments[key] != null
  );

  const packIssues = useMemo(() => {
    const issues: string[] = [];
    const seen = new Set<string>();
    for (const group of allGroups) for (const slot of group.slots) {
      const key = assignmentKey(slot);
      if (seen.has(key) || assignments[key] == null) continue;
      seen.add(key);
      const track = trackMap.get(assignments[key]);
      const name = language === "ja" ? slot.ja : slot.en;
      if (!track) { issues.push(name + ": track missing"); continue; }
      if (!track.brstm_url?.trim()) issues.push(name + ": Normal BRSTM missing");
      if (slot.supportsLap3) {
        const override = lap3Overrides[key];
        const source = override ? trackMap.get(override.trackId) : track;
        const url = override?.version === "normal" ? source?.brstm_url : source?.brstm_lap3_url;
        if (!url?.trim()) issues.push(name + ": Lap 3 BRSTM missing");
      }
    }
    return issues;
  }, [assignments, lap3Overrides, language, trackMap]);

  function assignTrack(slot: Slot, trackId: number) {
    const key = assignmentKey(slot);
    editDraft(current => current.assignments[key] === trackId ? current : {
      ...current, assignments: { ...current.assignments, [key]: trackId },
    });
    setSelectedTrackId(hideUsedTracks ? null : trackId);
  }

  function clearSlot(slot: Slot) {
    const key = assignmentKey(slot);

    editDraft(current => {
      if (!(key in current.assignments) && !(key in current.lap3Overrides)) return current;
      const next = { ...current.assignments };
      const nextOverrides = { ...current.lap3Overrides };
      delete next[key];
      delete nextOverrides[key];
      return { assignments: next, lap3Overrides: nextOverrides };
    });
  }

  function handleDrop(slot: Slot, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const id = Number(event.dataTransfer.getData("text/kei-brstm-track-id"));

    if (Number.isFinite(id) && trackMap.has(id)) {
      assignTrack(slot, id);
    }
  }

  function handleSlotClick(slot: Slot) {
    if (selectedTrackId != null && (!hideUsedTracks || !usedTrackIds.has(selectedTrackId))) {
      assignTrack(slot, selectedTrackId);
    }
  }

  async function buildZip() {
    setErrorMessage("");
    if (packIssues.length > 0) {
      setErrorMessage(packIssues.join("\n"));
      return;
    }

    const uniqueSlots = new Map<string, Slot>();

    for (const group of allGroups) {
      for (const slot of group.slots) {
        const key = assignmentKey(slot);

        if (assignments[key] != null && !uniqueSlots.has(key)) {
          uniqueSlots.set(key, slot);
        }
      }
    }

    if (uniqueSlots.size === 0) {
      setErrorMessage(
        language === "ja"
          ? "最低1つのスロットに曲を設定してください。"
          : "Assign at least one track first."
      );
      return;
    }

    setBuilding(true);

    try {
      const downloadJobs: {
        url: string;
        name: string;
        sourceLabel: string;
      }[] = [];
      const outputNames = new Set<string>();

      for (const [key, slot] of uniqueSlots) {
        const track = trackMap.get(assignments[key]);

        if (!track) throw new Error(`${slot.ja}: 選択した曲が見つかりません / Selected track missing`);

        const override=lap3Overrides[key];
        const lap3Track=override?trackMap.get(override.trackId):undefined;
        if(override&&!lap3Track)throw new Error(`${track.title}: Lap3の曲が見つかりません / Lap3 track missing`);
        const files=packFiles(track,slot.outputNormal,slot.supportsLap3,override&&lap3Track?{track:lap3Track,version:override.version}:undefined);
        for(const file of files){
          if(outputNames.has(file.name))continue;
          outputNames.add(file.name);
          downloadJobs.push({...file,sourceLabel:displayTrackTitle(track,language)});
        }
      }

      if (downloadJobs.length === 0) {
        throw new Error("No downloadable BRSTM files were found.");
      }

      const entries: ZipEntry[] = [];
      const prepared = new Map<string, Uint8Array>();

      for (let index = 0; index < downloadJobs.length; index += 1) {
        const job = downloadJobs[index];

        setProgress(
          `${
            language === "ja" ? "取得中" : "Fetching"
          } ${index + 1}/${downloadJobs.length}: ${job.name}`
        );

        let bytes = prepared.get(job.url);
        if (!bytes) {
          try {
            bytes = await getHubBrstm(job.url, oggCatalog, fraction => setProgress(
              `${language === "ja" ? "変換中" : "Converting"} ${index + 1}/${downloadJobs.length}: ${job.name} · ${Math.round(fraction * 100)}%`
            ));
          } catch (error) {
            throw new Error(`${job.sourceLabel}: ${error instanceof Error ? error.message : job.name}`);
          }
          prepared.set(job.url, bytes);
        }
        entries.push({name:job.name,data:bytes});
      }

      setProgress(language === "ja" ? "ZIPを作成中..." : "Building ZIP...");

      const blob = createStoredZip(entries);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);

      anchor.href = url;
      anchor.download = `Kei_BRSTM_Pack_${stamp}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setErrorMessage("");
    } catch (error) {
      console.error(error);
      setErrorMessage(
        `${
          language === "ja"
            ? "Packの作成に失敗しました。"
            : "Failed to build the pack."
        } ${error instanceof Error ? error.message : ""}`
      );
    } finally {
      setBuilding(false);
      setProgress("");
    }
  }

  function renderSlot(slot: Slot) {
    const key = assignmentKey(slot);
    const trackId = assignments[key];
    const track = trackId != null ? trackMap.get(trackId) : undefined;
    const override = slot.supportsLap3 ? lap3Overrides[key] : undefined;
    const lap3Track = override ? trackMap.get(override.trackId) : track;
    const lap3Version = override?.version ?? "lap3";
    const missingLap3 = Boolean(track && slot.supportsLap3 && (!lap3Track || !brstmForVersion(lap3Track, lap3Version)));
    const lap3PreviewUrl = lap3Track ? previewForVersion(lap3Track, lap3Version, oggCatalog) : "";

    return (
      <div
        key={slot.id}
        className={`${styles.slot} ${track ? styles.slotFilled : ""}`}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => handleDrop(slot, event)}
        onClick={() => handleSlotClick(slot)}
      >
        <div className={styles.slotHeader}>
          <div>
            <div className={styles.slotName}>
              {language === "ja" ? slot.ja : slot.en}
            </div>
            <div className={styles.fileName}>
              {slot.outputNormal}.brstm
              {slot.supportsLap3 && (
                <>
                  <br />
                  {lap3OutputName(slot.outputNormal)}.brstm
                </>
              )}
            </div>
          </div>
          {slot.icon && (
            <img className={styles.smallSlotIcon} src={slot.icon} alt="" />
          )}
        </div>

        {track ? (
          <>
            <div className={styles.assignedTrack}>
              <div className={styles.assignedTitleRow}>
                <span
                  className={`${styles.loopIcon} ${hasLoop(track) ? styles.loopOn : styles.loopOff}`}
                  title={hasLoop(track) ? "Loop" : "No Loop"}
                  aria-label={hasLoop(track) ? "Loop" : "No Loop"}
                >
                  ↻
                </span>
                <div className={styles.assignedTitle}>{displayTrackTitle(track, language)}</div>
              </div>
              <div className={styles.assignedActions}>
                {previewForVersion(track, "normal", oggCatalog) && (
                  <button
                    type="button"
                    aria-label={language === "ja" ? "通常版を試聴" : "Preview regular version"}
                    onClick={(event) => {
                      event.stopPropagation();
                      onPreview(track, "normal", `pack-${slot.id}`);
                    }}
                  >
                    {playingKey === `${track.id}-pack-${slot.id}` ? "■" : "▶"}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={language === "ja" ? "割り当てを解除" : "Remove assignment"}
                  onClick={(event) => {
                    event.stopPropagation();
                    clearSlot(slot);
                  }}
                >
                  ×
                </button>
              </div>
            </div>

            {slot.supportsLap3 && (
              <div className={styles.lap3Control}>
                {override && lap3Track ? (
                  <div className={styles.lap3Assigned}>
                    <div className={styles.lap3AssignedText}>
                      <span className={styles.lap3Tag}>L3</span>
                      <span>{displayTrackTitle(lap3Track, language)}</span>
                      <span className={styles.sourceBadge}>{lap3Version === "normal" ? "L1–2" : "L3"}</span>
                    </div>
                    <div className={styles.lap3Actions}>
                      {lap3PreviewUrl && (
                        <button
                          type="button"
                          aria-label={language === "ja" ? "3周目の曲を試聴" : "Preview final lap"}
                          onClick={(event) => {
                            event.stopPropagation();
                            onPreview(lap3Track, lap3Version, `pack-lap3-slot-${key}-${lap3Version}`);
                          }}
                        >
                          {playingKey === `${lap3Track.id}-pack-lap3-slot-${key}-${lap3Version}` ? "■" : "▶"}
                        </button>
                      )}
                      <button type="button" onClick={(event) => { event.stopPropagation(); openLap3Editor(slot); }}>
                        {language === "ja" ? "変更" : "Change"}
                      </button>
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); clearLap3Override(slot); }}
                        aria-label={language === "ja" ? "3周目の別曲設定を解除" : "Remove final lap override"}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    className={styles.lap3ChangeButton}
                    type="button"
                    onClick={(event) => { event.stopPropagation(); openLap3Editor(slot); }}
                  >
                    {language === "ja" ? "3周目で曲を変える" : "Change music on Lap 3"}
                  </button>
                )}
                {missingLap3 && (
                  <div className={styles.warning}>
                    {language === "ja" ? "3周目のBRSTMが未登録" : "Final lap BRSTM missing"}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className={styles.emptySlot}>
            {language === "ja" ? "曲をここへドラッグ" : "Drop a track here"}
          </div>
        )}
      </div>
    );
  }

  const displayedSlots = (group: SlotGroup) => unassignedOnly ? group.slots.filter(slot => assignments[assignmentKey(slot)] == null) : group.slots;
  const visibleGroups = (groups: SlotGroup[]) => unassignedOnly ? groups.filter(group => displayedSlots(group).length) : groups;

  return (
    <section className={`library ${styles.creator}`} data-audition={!!playingKey}>
      <div className={styles.topGrid}>
        <aside className={styles.libraryPanel}>
          <div className={styles.panelHeader}>
            <div className="helpTitle">
              <h2>{language === "ja" ? "曲を選ぶ" : "Choose tracks"}</h2>
              <HelpTip label={language === "ja" ? "曲の割り当て方法" : "How to assign tracks"}>
                {language === "ja"
                  ? "曲をドラッグして右のスロットへ置きます。曲を選んでからスロットをクリックしても設定できます。"
                  : "Drag a track into a slot, or select a track and then click a slot."}
              </HelpTip>
            </div>
            <span>
              {filteredTracks.length}
              {filteredTracks.length !== tracks.length ? ` / ${tracks.length}` : ""}
            </span>
          </div>

          <input
            className={styles.search}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              language === "ja"
                ? "曲名・カテゴリで検索"
                : "Search title or category"
            }
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr) 145px",
              gap: "8px",
              marginTop: "8px",
            }}
          >
            <TagSearchInput
              className={styles.search}
              value={tagQuery}
              onChange={setTagQuery}
              suggestions={tagSearchSuggestions}
              language={language}
              placeholder={
                language === "ja"
                  ? "タグをカンマ区切りで検索"
                  : "Tags separated by commas"
              }
            />

            <select
              value={tagMatchMode}
              onChange={(event) =>
                setTagMatchMode(event.target.value as "all" | "any")
              }
              style={{
                minWidth: 0,
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: "10px",
                background: "#151518",
                color: "inherit",
                padding: "0 8px",
              }}
            >
              <option value="all">
                {language === "ja" ? "完全一致" : "Match all"}
              </option>
              <option value="any">
                {language === "ja" ? "1つでも一致" : "Match any"}
              </option>
            </select>
          </div>

          {sortControl}

          <div className={styles.trackFilters}>
            <button
              type="button"
              aria-pressed={loopOnly}
              onClick={() => setLoopOnly((current) => !current)}
            >
              {language === "ja" ? "Loopのみ" : "Loop only"}
            </button>
            <button
              type="button"
              aria-pressed={bothVersionsOnly}
              onClick={() => setBothVersionsOnly((current) => !current)}
            >
              {language === "ja" ? "Lap 3あり" : "Has Lap 3"}
            </button>
            {usedTracksFilter}
          </div>

          <div className={styles.trackPalette}>
            {filteredTracks.length === 0 && (
              <p className={styles.help} role="status">
                {language === "ja" ? "条件に合う曲がありません" : "No matching tracks"}
              </p>
            )}
            {filteredTracks.map((track) => (
              <div
                key={track.id}
                className={`${styles.paletteTrack} ${
                  selectedTrackId === track.id
                    ? styles.paletteTrackSelected
                    : ""
                }`}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(
                    "text/kei-brstm-track-id",
                    String(track.id)
                  );
                  event.dataTransfer.effectAllowed = "copy";
                  setSelectedTrackId(track.id);
                }}
                onClick={() => setSelectedTrackId(track.id)}
              >
                <div>
                  <div className={styles.paletteTitleRow}>
                    <span
                      className={`${styles.loopIcon} ${
                        hasLoop(track) ? styles.loopOn : styles.loopOff
                      }`}
                      title={hasLoop(track) ? "Loop" : "No Loop"}
                      aria-label={hasLoop(track) ? "Loop" : "No Loop"}
                    >
                      ↻
                    </span>

                    <div className={styles.paletteTitle}>
                      {displayTrackTitle(track, language)}
                    </div>
                  </div>

                  <div className={styles.paletteMeta}>
                    {track.category}
                    {track.brstm_lap3_url
                      ? " · Lap 3 ✓"
                      : " · Lap 3 —"}
                  </div>
                </div>

                {previewForVersion(track, "normal", oggCatalog) && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onPreview(track, "normal", "pack-palette");
                    }}
                  >
                    {playingKey === `${track.id}-pack-palette`
                      ? "■"
                      : "▶"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </aside>

        <div className={styles.workspace}>
          <div className={styles.workspaceHeader}>
            <div>
              <h2>
                {language === "ja"
                  ? "収録先"
                  : "Slots"}
              </h2>
            </div>

            <div className={styles.saveArea}>
              <div className={styles.historyActions} role="group" aria-label={language === "ja" ? "割り当て履歴" : "Assignment history"}>
                <button className={styles.resetButton} type="button" onClick={() => moveHistory("undo")} disabled={building || !history.past.length}>
                  {language === "ja" ? "元に戻す" : "Undo"}
                </button>
                <button className={styles.resetButton} type="button" onClick={() => moveHistory("redo")} disabled={building || !history.future.length}>
                  {language === "ja" ? "進める" : "Redo"}
                </button>
              </div>
              <button className={styles.resetButton} type="button" onClick={() => {
                try {
                  localStorage.setItem(draftKey, JSON.stringify({ version: 1, ...history.current, past: history.past, future: history.future }));
                  setDraftStatus(language === "ja" ? "このブラウザに作業を保存しました。" : "Draft saved in this browser.");
                } catch {
                  setDraftStatus(language === "ja" ? "作業を保存できませんでした。" : "Could not save the draft.");
                }
              }}>{language === "ja" ? "作業を保存" : "Save draft"}</button>
              <input ref={importInput} type="file" accept=".json,application/json" hidden onChange={importDraft} />
              <button className={styles.resetButton} type="button" onClick={exportDraft} disabled={building}>
                {language === "ja" ? "作業ファイルを書き出す" : "Export draft"}
              </button>
              <button className={styles.resetButton} type="button" onClick={() => importInput.current?.click()} disabled={building}>
                {language === "ja" ? "読み込む" : "Import draft"}
              </button>
              <button
                className={styles.resetButton}
                type="button"
                onClick={() => {
                  if (!window.confirm(language === "ja" ? "現在の割り当てをすべてクリアしますか？" : "Clear all assignments?")) return;
                  editDraft(() => ({ assignments: {}, lap3Overrides: {} }));
                  setLap3EditorSlot(null);
                }}
                disabled={building || assignedKeys.length === 0}
              >
                {language === "ja" ? "割り当てをクリア" : "Clear assignments"}
              </button>
              <button
                className={styles.saveButton}
                type="button"
                onClick={buildZip}
                disabled={building || assignedKeys.length === 0}
              >
                {building
                  ? language === "ja"
                    ? "作成中..."
                    : "Building..."
                  : language === "ja"
                  ? "ZIPを作成して保存"
                  : "Create ZIP"}
              </button>
            </div>
          </div>

          <label className={styles.assignedFilter}><input type="checkbox" checked={unassignedOnly}
            onChange={event => setUnassignedOnly(event.target.checked)} />
            {language === "ja" ? "割り当てなしのみ" : "Unassigned only"}
          </label>
          {unassignedOnly && !visibleGroups(allGroups).length && <p role="status">
            {language === "ja" ? "すべての枠に曲が割り当てられています。" : "All slots are assigned."}
          </p>}
          {draftStatus && <p role="status">{draftStatus}</p>}
          {packIssues.length > 0 && (
            <div role="alert" className={styles.error}>
              <strong>{language === "ja" ? "不足・問題" : "Pack issues"} ({packIssues.length})</strong>
              <ul>{packIssues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
            </div>
          )}
          {progress && <div className={styles.progress}>{progress}</div>}
          {errorMessage && (
            <pre className={styles.error}>{errorMessage}</pre>
          )}

          {visibleGroups(raceGroups).length > 0 && <div className={styles.sectionTitle}>
            {language === "ja" ? "レースコース" : "Race Courses"}
          </div>}

          <div className={styles.groups}>
            {visibleGroups(raceGroups).map((group) => (
              <div className={styles.group} key={group.id}>
                <div className={styles.groupLabel}>
                  {group.icon && (
                    <img src={group.icon} alt="" />
                  )}
                  <div>
                    <strong>
                      {language === "ja" ? group.ja : group.en}
                    </strong>
                    <small>
                      {language === "ja" ? group.en : group.ja}
                    </small>
                  </div>
                  {displayedSlots(group).some(slot => slot.assignmentKey) && <span className={styles.sharedBadge}>
                    {language === "ja" ? "ルイージ/マリオ共通" : "Shared Luigi/Mario"}
                  </span>}
                </div>

                <div className={styles.slotGrid}>
                  {displayedSlots(group).map(renderSlot)}
                </div>
              </div>
            ))}
          </div>

          {visibleGroups(battleGroups).length > 0 && <div className={styles.sectionTitle}>
            {language === "ja" ? "バトル" : "Battle"}
          </div>}

          <div className={styles.groups}>
            {visibleGroups(battleGroups).map((group) => (
              <div className={styles.group} key={group.id}>
                <div className={styles.groupLabel}>
                  {group.icon && <img src={group.icon} alt="" />}
                  <div>
                    <strong>
                      {language === "ja" ? group.ja : group.en}
                    </strong>
                    <small>
                      {language === "ja" ? group.en : group.ja}
                    </small>
                  </div>
                </div>

                <div className={styles.slotGrid}>
                  {displayedSlots(group).map(renderSlot)}
                </div>
              </div>
            ))}
          </div>

          {visibleGroups(optionGroups).length > 0 && <div className={styles.sectionTitle}>
            {language === "ja" ? "オプション" : "Options"}
          </div>}

          <div className={styles.groups}>
            {visibleGroups(optionGroups).map((group) => (
              <div className={styles.group} key={group.id}>
                <div className={styles.groupLabel}>
                  <div className={styles.toolIcon}>🔧</div>
                  <div>
                    <strong>
                      {language === "ja" ? group.ja : group.en}
                    </strong>
                    <small>
                      {language === "ja" ? group.en : group.ja}
                    </small>
                  </div>
                </div>

                <div className={styles.slotGrid}>
                  {displayedSlots(group).map(renderSlot)}
                </div>
              </div>
            ))}
          </div>
          {visibleGroups(extraSceneGroups).length > 0 && <div className={styles.sectionTitle}>
            {language === "ja" ? "その他のBGM・ファンファーレ" : "Other music & fanfares"}
          </div>}
          <div className={styles.groups}>
            {visibleGroups(extraSceneGroups).map(group => (
              <div className={styles.group} key={group.id}>
                <div className={styles.groupLabel}><strong>{language === "ja" ? group.ja : group.en}</strong></div>
                <div className={styles.slotGrid}>{displayedSlots(group).map(renderSlot)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {lap3EditorSlot && (
        <div className={styles.lap3Backdrop} onMouseDown={(event) => {
          if (event.target === event.currentTarget) setLap3EditorSlot(null);
        }}>
          <div
            className={styles.lap3Dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="lap3-picker-title"
            onKeyDown={(event) => { if (event.key === "Escape") setLap3EditorSlot(null); }}
          >
            <div className={styles.lap3DialogHeader}>
              <div>
                <div className={styles.eyebrow}>LAP 3 MUSIC</div>
                <h2 id="lap3-picker-title">
                  {language === "ja" ? "3周目で曲を変える" : "Change music on Lap 3"}
                </h2>
                <p>{language === "ja" ? lap3EditorSlot.ja : lap3EditorSlot.en}</p>
              </div>
              <button type="button" onClick={() => setLap3EditorSlot(null)} aria-label={language === "ja" ? "閉じる" : "Close"}>×</button>
            </div>
            <div className={styles.lap3DialogBody}>
              <div className={styles.lap3Library}>
                <input
                  className={styles.search}
                  type="search"
                  value={lap3Query}
                  onChange={(event) => setLap3Query(event.target.value)}
                  placeholder={language === "ja" ? "3周目に使う曲を検索" : "Search final-lap music"}
                  aria-label={language === "ja" ? "曲を検索" : "Search tracks"}
                />
                <div className={styles.lap3TagFilters}>
                  <TagSearchInput className={styles.search} value={lap3TagQuery} onChange={setLap3TagQuery} suggestions={tagSearchSuggestions} language={language} placeholder={language==="ja"?"タグで絞り込み":"Filter by tags"}/>
                  <select aria-label={language==="ja"?"Lap3タグの一致条件":"Lap3 tag matching"} value={lap3TagMode} onChange={event=>setLap3TagMode(event.target.value as "all"|"any")}><option value="all">{language==="ja"?"すべて含む":"Match all"}</option><option value="any">{language==="ja"?"1つでも一致":"Match any"}</option></select>
                </div>
                {sortControl}
                <div className={styles.trackFilters}>{usedTracksFilter}</div>
                <div className={styles.lap3TrackList}>
                  {lap3Candidates.map((track) => (
                    <div
                      key={track.id}
                      className={`${styles.lap3TrackRow} ${lap3DraftTrackId === track.id ? styles.lap3TrackSelected : ""}`}
                    >
                      <button className={styles.lap3TrackSelect} type="button" onClick={() => chooseLap3Track(track)} aria-pressed={lap3DraftTrackId === track.id}>
                        <strong>{displayTrackTitle(track, language)}</strong>
                        <small>{[track.brstm_url && "L1–2", track.brstm_lap3_url && "L3"].filter(Boolean).join(" / ")}</small>
                      </button>
                      <div className={styles.lap3TrackPreviews}>
                        {(["normal", "lap3"] as const).map((version) => {
                          const url = previewForVersion(track, version, oggCatalog);
                          const key = `${track.id}-pack-lap3-picker-${version}`;
                          return (
                            <button
                              key={version}
                              type="button"
                              disabled={!url}
                              title={url ? (language === "ja" ? "試聴" : "Preview") : (language === "ja" ? "試聴なし" : "No preview")}
                              onClick={() => { if (url) onPreview(track, version, `pack-lap3-picker-${version}`); }}
                            >
                              {playingKey === key ? "■" : "▶"} {version === "normal" ? "1–2" : "L3"}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {lap3Candidates.length === 0 && (
                    <p className={styles.lap3Empty}>{language === "ja" ? "該当する曲はありません" : "No matching tracks"}</p>
                  )}
                </div>
              </div>
              <div className={styles.lap3Detail}>
                {lap3DraftTrack ? (
                  <>
                    <strong className={styles.lap3DetailTitle}>{displayTrackTitle(lap3DraftTrack, language)}</strong>
                    <div className={styles.lap3VersionList}>
                      {(["normal", "lap3"] as const).map((version) => {
                        const available = Boolean(brstmForVersion(lap3DraftTrack, version));
                        const selected = lap3DraftVersion === version;
                        const previewUrl = previewForVersion(lap3DraftTrack, version, oggCatalog);
                        const previewLabel = `pack-lap3-picker-${version}`;
                        return (
                          <div className={`${styles.lap3VersionRow} ${selected ? styles.lap3VersionSelected : ""}`} key={version}>
                            <button
                              className={styles.lap3VersionSelect}
                              type="button"
                              disabled={!available}
                              aria-pressed={selected}
                              onClick={() => setLap3DraftVersion(version)}
                            >
                              <span aria-hidden="true">{selected ? "◉" : "○"}</span>
                              <span>{version === "normal"
                                ? (language === "ja" ? "この曲のL1–2を使用" : "Use this track's L1–2")
                                : (language === "ja" ? "この曲のL3を使用" : "Use this track's L3")}</span>
                            </button>
                            <button
                              type="button"
                              className={styles.lap3PreviewButton}
                              disabled={!previewUrl}
                              onClick={() => { if (previewUrl) onPreview(lap3DraftTrack, version, previewLabel); }}
                            >
                              {playingKey === `${lap3DraftTrack.id}-${previewLabel}` ? "■" : "▶"} {language === "ja" ? "試聴" : "Preview"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className={styles.lap3Empty}>{language === "ja" ? "左から3周目の曲を選択" : "Select the final-lap track"}</p>
                )}
                <div className={styles.lap3DialogActions}>
                  <button type="button" onClick={() => setLap3EditorSlot(null)}>{language === "ja" ? "キャンセル" : "Cancel"}</button>
                  <button type="button" className={styles.saveButton} disabled={!lap3DraftValid} onClick={saveLap3Editor}>
                    {language === "ja" ? "3周目に割り当てる" : "Assign to Lap 3"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
