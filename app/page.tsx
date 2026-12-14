"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import KeiProjectRail from "@/components/KeiProjectRail";
import PackCreator from "@/components/PackCreator";
import VolumeControl from "@/components/VolumeControl";
import TagSearchInput from "@/components/TagSearchInput";
import { buildTagAliases, buildTagSuggestions, normalizeTag, tagSearchText, type TagDefinition } from "@/lib/tagNames";
import SiteBackdrop from "@/components/SiteBackdrop";
import BrstmAudioPlayer from "@/components/BrstmAudioPlayer";
import { convertHubOgg, getHubOggCatalog } from "@/lib/hubOggClient";
import { getHubOggSource, isDirectHubOggUrl, withHubLoopType, type HubOggCatalog, type HubOggSource } from "@/lib/hubOgg";
import { saveLabBlob } from "@/lib/brstmLabClient";

type Track = {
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
  download_count: number;
  created_at: string;
};

type MusicPack = {
  id: number;
  title: string;
  tags: string;
  youtube_url: string;
  zip_url: string;
  created_at: string;
};

type CategoryFilter = "favorites" | "すべて" | "コースBGM" | "その他BGM" | "Music Pack" | "Pack作成";
type Version = "normal" | "lap3";
type PublicPreview = {
  track: Track;
  version: Version;
  key: string;
  url: string;
  source?: HubOggSource;
  fallback?: string;
};

const translations = {
  ja: {
    subtitle:
      "Mario Kart Wii / CTGP-R 向けミュージックハックを検索・試聴・ダウンロード",
    searchTracks: "曲名・タグで検索",
    searchPacks: "パック名・タグで検索",
    all: "すべて",
    courseBgm: "コースBGM",
    otherBgm: "その他BGM",
    musicPack: "Music Pack",
    packCreator: "Pack作成",
    newest: "新着順",
    name: "曲名順",
    ascending: "昇順",
    descending: "降順",
    loopOnly: "Loopのみ",
    tagSearch: "タグを検索",
    selectedTags: "選択中のタグ",
    tagAll: "完全一致（すべて含む）",
    tagAny: "1つでも一致",
    random: "ランダム選曲",
    clearRandom: "ランダム解除",
    published: "公開中のBRSTM",
    publishedPacks: "公開中のMusic Packs",
    packDownload: "ZIPをダウンロード",
    normal: "通常",
    lap3: "Lap 3",
    download: "ダウンロード",
    admin: "管理者ログイン",
    empty: "公開中の音源がありません。",
    emptyPacks: "公開中のMusic Packがありません。",
    loading: "読み込み中...",
    error: "曲データを読み込めませんでした。",
    noPreview: "この曲にはプレビュー音源が登録されていません。",
    previewError: "プレビュー音源を再生できませんでした。",
    noDownload: "ダウンロードファイルが未登録です。",
    conversionError: "BRSTMの変換に失敗しました。もう一度お試しください。",
    footer: "掲載音源は管理者が確認して公開しています。",
  },
  en: {
    subtitle:
      "Search, preview, and download music hacks for Mario Kart Wii / CTGP-R",
    searchTracks: "Search by title or tags",
    searchPacks: "Search packs by title or tags",
    all: "All",
    courseBgm: "Course BGM",
    otherBgm: "Other BGM",
    musicPack: "Music Pack",
    packCreator: "Pack Creator",
    newest: "Newest",
    name: "Title A-Z",
    ascending: "Ascending",
    descending: "Descending",
    loopOnly: "Loop only",
    tagSearch: "Search tags",
    selectedTags: "Selected tags",
    tagAll: "Match all",
    tagAny: "Match any",
    random: "Random Pick",
    clearRandom: "Clear Random",
    published: "Available BRSTMs",
    publishedPacks: "Available Music Packs",
    packDownload: "Download ZIP",
    normal: "Normal",
    lap3: "Lap 3",
    download: "Download",
    admin: "Admin Login",
    empty: "No published audio found.",
    emptyPacks: "No published music packs.",
    loading: "Loading...",
    error: "Failed to load track data.",
    noPreview: "No preview audio has been registered for this track.",
    previewError: "The preview audio could not be played.",
    noDownload: "No download file has been registered.",
    conversionError: "BRSTM conversion failed. Please try again.",
    footer: "All hosted audio is reviewed by the administrator.",
  },
};

function createDownloadUrl(url: string) {
  if (!url) return "";
  return url.includes("?") ? `${url}&download=` : `${url}?download=`;
}

function getLoopValue(loopType: string) {
  return loopType === "loop" || loopType === "perfect_loop" ? "Loop" : "No";
}

function hasLoop(loopType: string) {
  return loopType === "loop" || loopType === "perfect_loop";
}

function getYouTubeEmbedUrl(url: string) {
  if (!url) return "";

  try {
    const parsed = new URL(url);
    let id = "";

    if (parsed.hostname === "youtu.be") {
      id = parsed.pathname.replace(/^\/+/, "").split("/")[0];
    } else if (
      parsed.hostname.includes("youtube.com") ||
      parsed.hostname.includes("youtube-nocookie.com")
    ) {
      id = parsed.searchParams.get("v") || "";

      if (!id) {
        const parts = parsed.pathname.split("/").filter(Boolean);
        const markerIndex = parts.findIndex((part) =>
          ["embed", "shorts", "live"].includes(part)
        );

        if (markerIndex >= 0 && parts[markerIndex + 1]) {
          id = parts[markerIndex + 1];
        }
      }
    }

    if (!id) return "";
    return `https://www.youtube-nocookie.com/embed/${id}`;
  } catch {
    return "";
  }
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

export default function Home() {
  const [language, setLanguage] = useState<"ja" | "en">("ja");
  const [query, setQuery] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const tagQuery = selectedTags.join(", ");
  const [tagMatchMode, setTagMatchMode] = useState<"all" | "any">("all");
  const [category, setCategory] = useState<CategoryFilter>("すべて");
  const [sort, setSort] = useState<"newest" | "name">("newest");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [favorites, setFavorites] = useState<number[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const stored = JSON.parse(localStorage.getItem("kei-music-favorites-v1") || "[]");
      return Array.isArray(stored) ? stored.filter(Number.isInteger) : [];
    } catch { return []; }
  });
  const [saveFailed, setSaveFailed] = useState(false);
  function toggleFavorite(id: number) {
    const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id];
    setFavorites(next);
    setRandomTrackId(null);
    try {
      localStorage.setItem("kei-music-favorites-v1", JSON.stringify(next));
      setSaveFailed(false);
    } catch { setSaveFailed(true); }
  }
  const [loopOnly, setLoopOnly] = useState(false);
  const [randomTrackId, setRandomTrackId] = useState<number | null>(null);
  const [registeredTracks, setTracks] = useState<Track[]>([]);
  const [packs, setPacks] = useState<MusicPack[]>([]);
  const [tagDefinitions, setTagDefinitions] = useState<TagDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [preview, setPreview] = useState<PublicPreview | null>(null);
  const [oggCatalog, setOggCatalog] = useState<HubOggCatalog>({});
  const [oggCatalogReady, setOggCatalogReady] = useState(false);
  const tracks = useMemo(() => registeredTracks.map(track => withHubLoopType(oggCatalog, track)), [registeredTracks, oggCatalog]);
  const [converting, setConverting] = useState<{ key: string; progress: number } | null>(null);
  const [volume, setVolume] = useState(0.25);
  useEffect(() => {
    // Restore after hydration so the server and first client render agree.
    const frame = requestAnimationFrame(() => {
      try {
        const value = Number(localStorage.getItem("kei-brstm-hub-volume") ?? 0.25);
        if (Number.isFinite(value)) setVolume(Math.min(0.5, Math.max(0, value)));
      } catch { /* storage is unavailable */ }
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  function changeVolume(value: number) {
    setVolume(value);
    try { localStorage.setItem("kei-brstm-hub-volume", String(value)); } catch { /* session only */ }
  }
  const playingKey = preview?.key ?? null;
  const t = translations[language];

  useEffect(() => {
    document.documentElement.lang = language;
    return () => { document.documentElement.lang = "ja"; };
  }, [language]);

  useEffect(() => {
    const controller = new AbortController();
    void getHubOggCatalog(controller.signal).then(items => {
      if (controller.signal.aborted) return;
      setOggCatalog(items);
      setOggCatalogReady(true);
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  async function loadTracks() {

    const { data, error } = await supabase
      .from("tracks")
      .select(
        `
        id,
        title,
        title_en,
        category,
        tags,
        loop_type,
        brstm_url,
        preview_url,
        brstm_lap3_url,
        preview_lap3_url,
        download_count,
        created_at
      `
      )
      .eq("is_published", true)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Failed to load tracks:", error);
      setLoadError(true);
      setLoading(false);
      return;
    }

    setTracks(
      ((data as Track[]) ?? []).map((track) => ({
        ...track,
        tags: track.tags?.trim() || "No tag",
      }))
    );
    setLoading(false);
  }

  async function loadPacks() {
    const { data, error } = await supabase
      .from("music_packs")
      .select(
        `
        id,
        title,
        tags,
        youtube_url,
        zip_url,
        created_at
      `
      )
      .eq("is_published", true)
      .order("created_at", { ascending: false });

    if (error) {
      console.warn("Music packs could not be loaded.", error);
      setPacks([]);
      return;
    }

    setPacks(
      ((data as MusicPack[]) ?? []).map((pack) => ({
        ...pack,
        tags: pack.tags?.trim() || "No tag",
      }))
    );
  }

  async function loadTagDefinitions() {
    const { data, error } = await supabase
      .from("tag_definitions")
      .select("name, name_en")
      .order("name", { ascending: true });

    if (error) {
      console.warn("Tag definitions could not be loaded.", error);
      setTagDefinitions([]);
      return;
    }

    setTagDefinitions((data as TagDefinition[]) ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void Promise.all([loadTracks(), loadPacks(), loadTagDefinitions()]);
    });
    return () => { cancelled = true; };
  }, []);

  function getDisplayTitle(track: Track) {
    return language === "en" ? track.title_en || track.title : track.title;
  }

  const tagSearchSuggestions = useMemo(() => buildTagSuggestions(
    [...tracks, ...packs].map(item => item.tags || "No tag"), tagDefinitions,
  ).sort((a, b) => a.name.localeCompare(b.name)), [tracks, packs, tagDefinitions]);
  const tagAliasMap = useMemo(() => buildTagAliases(tagSearchSuggestions), [tagSearchSuggestions]);
  const tagByName = useMemo(() => new Map(
    tagSearchSuggestions.map(tag => [normalizeTag(tag.name), tag]),
  ), [tagSearchSuggestions]);

  function getDisplayTagName(tag: string) {
    const labels = tagByName.get(normalizeTag(tag));
    return (language === "en" ? labels?.name_en : labels?.name_ja) || tag;
  }

  const filteredTracks = useMemo(() => {
    const keyword = normalizeTag(query);

    const direction = sortDirection === "asc" ? 1 : -1;

    return [...tracks]
      .filter((track) => category === "favorites" ? favorites.includes(track.id) :
        category === "すべて" || track.category === category)
      .filter((track) => !loopOnly || hasLoop(track.loop_type))
      .filter((track) =>
        matchesTagSearch(track.tags, tagQuery, tagMatchMode, tagAliasMap)
      )
      .filter((track) => {
        const searchableText = [
          track.title,
          track.title_en,
          track.category,
          tagSearchText(track.tags, tagByName),
          getLoopValue(track.loop_type),
        ]
          .join(" ")
          .toLowerCase();

        return normalizeTag(searchableText).includes(keyword);
      })
      .sort((a, b) => {
        if (sort === "name") {
          const titleA = language === "en" ? a.title_en || a.title : a.title;
          const titleB = language === "en" ? b.title_en || b.title : b.title;
          return titleA.localeCompare(titleB) * direction;
        }

        return a.created_at.localeCompare(b.created_at) * direction;
      });
  }, [
    tracks,
    query,
    category,
    favorites,
    sort,
    sortDirection,
    loopOnly,
    tagQuery,
    tagMatchMode,
    tagAliasMap,
    tagByName,
    language,
  ]);

  const visibleTracks = useMemo(() => {
    if (randomTrackId === null) return filteredTracks;
    return filteredTracks.filter((track) => track.id === randomTrackId);
  }, [filteredTracks, randomTrackId]);

  const visiblePacks = useMemo(() => {
    const keyword = normalizeTag(query);
    const direction = sortDirection === "asc" ? 1 : -1;

    return [...packs]
      .filter((pack) =>
        normalizeTag([pack.title, tagSearchText(pack.tags, tagByName)].join(" ")).includes(keyword)
      )
      .filter((pack) =>
        matchesTagSearch(pack.tags, tagQuery, tagMatchMode, tagAliasMap)
      )
      .sort((a, b) => {
        if (sort === "name") {
          return a.title.localeCompare(b.title) * direction;
        }

        return a.created_at.localeCompare(b.created_at) * direction;
      });
  }, [packs, query, tagQuery, tagMatchMode, tagAliasMap, tagByName, sort, sortDirection]);

  const categories = [
    { value: "すべて" as CategoryFilter, label: t.all },
    { value: "コースBGM" as CategoryFilter, label: t.courseBgm },
    { value: "その他BGM" as CategoryFilter, label: t.otherBgm },
    { value: "favorites" as CategoryFilter, label: language === "ja" ? "♥ お気に入り" : "♥ Favorites" },
    { value: "Music Pack" as CategoryFilter, label: t.musicPack },
    { value: "Pack作成" as CategoryFilter, label: t.packCreator },
  ];

  function addTagFilters(tags: string[]) {
    const additions = tags.map((raw) => {
      const key = normalizeTag(raw);
      const canonical = tagAliasMap.get(key) ?? key;
      return tagSearchSuggestions.find((suggestion) => normalizeTag(suggestion.name) === canonical)?.name
        ?? raw.trim().replace(/^#+/, "");
    }).filter(Boolean);
    setSelectedTags((current) => Array.from(new Map(
      [...current, ...additions].map((tag) => [normalizeTag(tag), tag])
    ).values()));
    setRandomTrackId(null);
  }

  function removeTagFilter(tag: string) {
    setSelectedTags(current => current.filter(item => item !== tag));
    setRandomTrackId(null);
  }

  function changeTagDraft(value: string) {
    const terms = value.split(",");
    setTagDraft(terms.pop()?.trimStart() ?? "");
    if (terms.length) addTagFilters(terms);
  }

  function handleTagClick(tag: string) {
    addTagFilters([tag]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleRandomPick() {
    if (filteredTracks.length === 0) return;
    const randomIndex = Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * filteredTracks.length);
    setRandomTrackId(filteredTracks[randomIndex].id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function previewFor(track: Track, version: Version, key: string): PublicPreview | null {
    const normal = version === "normal";
    const source = getHubOggSource(oggCatalog, normal ? track.brstm_url : track.brstm_lap3_url);
    const fallback = normal ? track.preview_url : track.preview_lap3_url;
    const url = source?.url ?? fallback;
    return url ? { track, version, key, url, fallback,
      source: source && !hasLoop(track.loop_type) ? { ...source, loopStart: null } : source } : null;
  }

  function handlePreview(track: Track, version: Version, label: string) {
    const key = `${track.id}-${label}`;
    if (preview?.key === key && preview.version === version) {
      setPreview(null);
      return;
    }
    const next = previewFor(track, version, key);
    if (next) setPreview(next);
    else window.alert(t.noPreview);
  }

  async function downloadConverted(track: Track, version: Version, brstmUrl: string, source: HubOggSource, key: string) {
    if (converting) return;
    const direct = isDirectHubOggUrl(brstmUrl);
    setConverting({ key, progress: 0 });
    try {
      const bytes = await convertHubOgg(source, progress => setConverting({ key, progress }));
      const title = (language === "en" ? track.title_en || track.title : track.title).replace(/[<>:"/\\|?*]/g, "_");
      const filename = direct ? `${title || "audio"}${version === "lap3" ? " Lap 3" : ""}.brstm`
        : decodeURIComponent(new URL(brstmUrl).pathname.split("/").pop() || "audio.brstm");
      saveLabBlob(new Blob([bytes], { type: "application/octet-stream" }), filename);
    } catch {
      if (direct || source.originalRemoved) {
        window.alert(t.conversionError);
        return;
      }
      window.location.assign(createDownloadUrl(brstmUrl));
    } finally {
      setConverting(null);
    }
    void handleDownload(track);
  }

  async function handleDownload(track: Track) {
    const { error } = await supabase.rpc("increment_download_count", {
      track_id: track.id,
    });

    if (error) {
      console.error("Failed to increment download count:", error);
      return;
    }

    setTracks((currentTracks) =>
      currentTracks.map((item) =>
        item.id === track.id
          ? { ...item, download_count: item.download_count + 1 }
          : item
      )
    );
  }

  async function downloadWithCatalog(track: Track, version: Version, url: string, key: string) {
    try {
      const catalog = await getHubOggCatalog(AbortSignal.timeout(8000));
      setOggCatalog(catalog);
      setOggCatalogReady(true);
      const source = getHubOggSource(catalog, url);
      if (source && !source.previewOnly) await downloadConverted(track, version, url, source, key);
      else {
        void handleDownload(track);
        window.location.assign(createDownloadUrl(url));
      }
    } catch {
      window.alert(t.conversionError);
    }
  }

  function renderTrackFileButtons(track: Track, version: Version) {
    const label = version === "normal" ? t.normal : t.lap3;
    const brstmUrl = version === "normal" ? track.brstm_url : track.brstm_lap3_url;
    const key = `${track.id}-${version}`;
    const source = getHubOggSource(oggCatalog, brstmUrl);
    const hasPreview = !!previewFor(track, version, key);

    return (
      <div className="fileButtonGroup">
        <span className="fileLabel">{label}</span>

        <button
          className={
            playingKey === key ? "playButton small playing" : "playButton small"
          }
          type="button"
          aria-label={`${label} ${language === "ja" ? "試聴" : "Preview"}`}
          disabled={!hasPreview}
          onClick={() => handlePreview(track, version, version)}
        >
          {playingKey === key ? "■" : "▶"}
        </button>

        {source && !source.previewOnly && brstmUrl ? (
          <button className="downloadButton" type="button" disabled={!!converting}
            onClick={() => void downloadConverted(track, version, brstmUrl, source, key)}>
            {converting?.key === key ? `${Math.round(converting.progress * 100)}%` : t.download}
          </button>
        ) : brstmUrl && !isDirectHubOggUrl(brstmUrl) && !oggCatalogReady ? (
          <button className="downloadButton" type="button" disabled={!!converting}
            onClick={() => void downloadWithCatalog(track, version, brstmUrl, key)}>
            {t.download}
          </button>
        ) : brstmUrl && !isDirectHubOggUrl(brstmUrl) ? (
          <a
            className="downloadButton"
            href={createDownloadUrl(brstmUrl)}
            onClick={() => handleDownload(track)}
          >
            {t.download}
          </a>
        ) : (
          <button
            className="downloadButton"
            type="button"
            disabled
            title={t.noDownload}
          >
            {t.download}
          </button>
        )}
      </div>
    );
  }

  function renderTags(tags: string, clickable = false) {
    const tagList = tags
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (tagList.length === 0) return null;

    return (
      <div className="trackTags">
        {tagList.map((tag) =>
          clickable ? (
            <button
              className="tag clickableTag"
              key={tag}
              type="button"
              onClick={() => handleTagClick(tag)}
            >
              #{getDisplayTagName(tag)}
            </button>
          ) : (
            <span className="tag" key={tag}>
              #{getDisplayTagName(tag)}
            </span>
          )
        )}
      </div>
    );
  }

  const isPackView = category === "Music Pack";
  const isPackCreatorView = category === "Pack作成";

  const otherPreview = preview && previewFor(preview.track, preview.version === "normal" ? "lap3" : "normal", preview.key);
  return (
    <div className="page hubPage musicLibrary">
      <SiteBackdrop />


      <header className="header">
        <div className="headerInner">
          <KeiProjectRail inline />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
              minWidth: 0,
            }}
          >
            <Link className="logoArea linkLogo" href="/music">
              <span>Kei BRSTM Hub</span>
            </Link>

            <VolumeControl volume={volume} onVolumeChange={changeVolume} />
          </div>

          <div className="headerButtons">
            <button
              className="secondaryButton"
              type="button"
              onClick={() => setLanguage(language === "ja" ? "en" : "ja")}
            >
              {language === "ja" ? "EN" : "JP"}
            </button>

            <Link className="primaryButton linkButton" href="/admin/login">
              {t.admin}
            </Link>
          </div>
        </div>
      </header>

      <main
        className={`main${!isPackCreatorView && !isPackView ? " publicTrackMain" : ""}`}
        style={
          isPackCreatorView
            ? {
                width: "100%",
                maxWidth: "none",
                paddingLeft: "24px",
                paddingRight: "24px",
                boxSizing: "border-box",
              }
            : undefined
        }
      >
        <section
          className="hero"
          style={
            isPackCreatorView
              ? {
                  width: "100%",
                  maxWidth: "940px",
                  marginLeft: "auto",
                  marginRight: "auto",
                }
              : undefined
          }
        >
          <div>
            <div className="studioLabel">MUSIC LIBRARY</div>
            <h1>Kei BRSTM Hub</h1>
          </div>
          <div aria-hidden="true" className="recordArt"><span /></div>
        </section>

        <section
          className="controls"
          style={
            isPackCreatorView
              ? {
                  width: "100%",
                  maxWidth: "940px",
                  marginLeft: "auto",
                  marginRight: "auto",
                }
              : undefined
          }
        >
          {!isPackCreatorView && (
            <div className="controlTop" style={{ flexWrap: "wrap" }}>
              <input
                className="search"
                type="text"
                placeholder={isPackView ? t.searchPacks : t.searchTracks}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setRandomTrackId(null);
                }}
              />

              <select
                className="sort"
                value={sort}
                onChange={(event) => {
                  const nextSort = event.target.value as "newest" | "name";
                  setSort(nextSort);
                  setSortDirection(nextSort === "name" ? "asc" : "desc");
                  setRandomTrackId(null);
                }}
                aria-label={t.newest}
              >
                <option value="newest">{t.newest}</option>
                <option value="name">{t.name}</option>
              </select>

              <select
                className="sort"
                style={{ minWidth: "120px" }}
                value={sortDirection}
                onChange={(event) => {
                  setSortDirection(event.target.value as "asc" | "desc");
                  setRandomTrackId(null);
                }}
                aria-label={sortDirection === "asc" ? t.ascending : t.descending}
              >
                <option value="asc">{t.ascending}</option>
                <option value="desc">{t.descending}</option>
              </select>

              {!isPackView && (
                <button
                  className="secondaryButton"
                  type="button"
                  aria-pressed={loopOnly}
                  onClick={() => {
                    setLoopOnly((current) => !current);
                    setRandomTrackId(null);
                  }}
                  style={
                    loopOnly
                      ? {
                          background: "#ffffff",
                          color: "#09090b",
                          borderColor: "#ffffff",
                        }
                      : undefined
                  }
                >
                  ↻ {t.loopOnly}
                </button>
              )}

              {!isPackView &&
                (randomTrackId === null ? (
                  <button
                    className="secondaryButton"
                    type="button"
                    onClick={handleRandomPick}
                    disabled={filteredTracks.length === 0}
                  >
                    {t.random}
                  </button>
                ) : (
                  <button
                    className="secondaryButton"
                    type="button"
                    onClick={() => setRandomTrackId(null)}
                  >
                    {t.clearRandom}
                  </button>
                ))}
            </div>
          )}

          {!isPackCreatorView && (
            <div className="tagFilterRow">
              <TagSearchInput
                className="search tagFilterInput"
                placeholder={t.tagSearch}
                value={tagDraft}
                onChange={changeTagDraft}
                selectedTags={selectedTags}
                onSelectTag={(tag) => {
                  addTagFilters([tag]);
                  setTagDraft("");
                }}
                suggestions={tagSearchSuggestions}
                language={language}
              />

              <ul className="selectedTagFilters" aria-label={t.selectedTags}>
                {selectedTags.map((tag) => {
                  const label = getDisplayTagName(tag);
                  return (
                    <li key={tag}>
                      <button type="button" className="selectedTagFilter" onClick={() => removeTagFilter(tag)}
                        aria-label={language === "ja" ? `#${label} を外す` : `Remove #${label}`}>
                        <span>#{label}</span><span aria-hidden="true">×</span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <select
                className="sort"
                value={tagMatchMode}
                onChange={(event) => {
                  setTagMatchMode(event.target.value as "all" | "any");
                  setRandomTrackId(null);
                }}
              >
                <option value="all">{t.tagAll}</option>
                <option value="any">{t.tagAny}</option>
              </select>
            </div>
          )}

          {saveFailed && <p role="status">{language === "ja" ? "この端末にお気に入りを保存できません" : "Favorites cannot be saved on this device"}</p>}
          <div className="categories">
            {categories.map((item) => (
              <button
                key={item.value}
                type="button"
                className={
                  category === item.value ? "category active" : "category"
                }
                onClick={() => {
                  setCategory(item.value);
                  setRandomTrackId(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {preview && <section className="publicPreviewDock" aria-label={language === "ja" ? "試聴プレーヤー" : "Preview player"}>
          <div className="publicPreviewTitle">
            <strong>{getDisplayTitle(preview.track)}</strong>
            <button type="button" className="secondaryButton" aria-label={language === "ja" ? "試聴を閉じる" : "Close preview"}
              onClick={() => setPreview(null)}>×</button>
          </div>
          <BrstmAudioPlayer key={`${preview.key}-${preview.version}`} url={preview.url} fallbackUrl={preview.fallback}
            source={preview.source} track={{ title: getDisplayTitle(preview.track), category: preview.track.category,
              tags: preview.track.tags.split(",").map(tag => getDisplayTagName(tag.trim().replace(/^#/, ""))).filter(Boolean) }}
            onToggleLap3={otherPreview ? () => setPreview(otherPreview) : undefined}
            lap3={preview.version === "lap3"} volume={volume} language={language} autoPlay compact />
        </section>}
        {isPackCreatorView ? (
          <PackCreator
            tracks={tracks}
            tagDefinitions={tagDefinitions}
            language={language}
            volume={volume}
            oggCatalog={oggCatalog}
            playingKey={playingKey}
            onPreview={(track, version, label) => {
              const fullTrack = tracks.find((item) => item.id === track.id);

              if (fullTrack) {
                handlePreview(fullTrack, version, label);
              }
            }}
          />
        ) : !isPackView ? (
          <section className="library">
            <div className="sectionHeader">
              <h2>{t.published}</h2>
              <span>{visibleTracks.length} tracks</span>
            </div>

            {loading && <div className="empty">{t.loading}</div>}
            {loadError && <div className="empty">{t.error}</div>}

            {!loading && !loadError && (
              <div className="trackList">
                {visibleTracks.map((track) => (
                  <article className="trackCard" key={track.id} data-preview={preview?.track.id === track.id}>
                    <button className="favoriteToggle" type="button" aria-pressed={favorites.includes(track.id)}
                      title={language === "ja" ? "お気に入り" : "Favorite"}
                      aria-label={(language === "ja" ? "お気に入り " : "Favorite ") + getDisplayTitle(track)}
                      onClick={() => toggleFavorite(track.id)}>
                      <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                        <path d="M12 21 3.8 13C-2 7 5 0 10 5l2 2 2-2c5-5 12 2 6.2 8Z" />
                      </svg>
                    </button>
                    <div className="trackInfo">
                      <div className="trackTitleRow">
                        <h3>{getDisplayTitle(track)}</h3>
                        <span className="tag">{track.category}</span>
                        <span
                          aria-label={hasLoop(track.loop_type) ? "Loop" : "No Loop"}
                          title={hasLoop(track.loop_type) ? "Loop" : "No Loop"}
                          style={{
                            width: "22px",
                            height: "22px",
                            display: "inline-grid",
                            placeItems: "center",
                            borderRadius: "999px",
                            border: hasLoop(track.loop_type)
                              ? "1px solid rgba(110, 231, 183, 0.68)"
                              : "1px solid rgba(255, 255, 255, 0.14)",
                            background: hasLoop(track.loop_type)
                              ? "rgba(110, 231, 183, 0.12)"
                              : "transparent",
                            color: hasLoop(track.loop_type)
                              ? "rgb(110, 231, 183)"
                              : "rgba(255, 255, 255, 0.22)",
                            fontSize: "14px",
                            fontWeight: 800,
                            lineHeight: 1,
                            flex: "0 0 auto",
                          }}
                        >
                          ↻
                        </span>
                      </div>

                      {language === "en" &&
                        track.title_en &&
                        track.title_en !== track.title && (
                          <p className="source">{track.title}</p>
                        )}

                      {track.tags && renderTags(track.tags, true)}
                    </div>

                    <div className="trackActions">
                      {renderTrackFileButtons(track, "normal")}
                      {(track.brstm_lap3_url || track.preview_lap3_url) && renderTrackFileButtons(track, "lap3")}
                    </div>
                  </article>
                ))}

                {visibleTracks.length === 0 && (
                  <div className="empty">{category === "favorites" && !favorites.length
                    ? (language === "ja" ? "曲のハートを押すと、ここに表示されます。" : "Select a heart to add a track here.")
                    : t.empty}</div>
                )}
              </div>
            )}
          </section>
        ) : (
          <section className="library">
            <div className="sectionHeader">
              <h2>{t.publishedPacks}</h2>
              <span>{visiblePacks.length} packs</span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
                gap: "18px",
              }}
            >
              {visiblePacks.map((pack) => {
                const embedUrl = getYouTubeEmbedUrl(pack.youtube_url);

                return (
                  <article
                    key={pack.id}
                    style={{
                      overflow: "hidden",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "16px",
                      background: "rgba(255,255,255,0.018)",
                    }}
                  >
                    <div
                      style={{
                        aspectRatio: "16 / 9",
                        background: "rgba(255,255,255,0.03)",
                      }}
                    >
                      {embedUrl ? (
                        <iframe
                          src={embedUrl}
                          title={`${pack.title} preview`}
                          style={{ width: "100%", height: "100%", border: 0 }}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          allowFullScreen
                        />
                      ) : (
                        <div
                          style={{
                            width: "100%",
                            height: "100%",
                            display: "grid",
                            placeItems: "center",
                            opacity: 0.45,
                            fontSize: "12px",
                          }}
                        >
                          YouTube preview not set
                        </div>
                      )}
                    </div>

                    <div style={{ padding: "16px" }}>
                      <h3 style={{ margin: 0 }}>{pack.title}</h3>
                      {pack.tags && (
                        <div style={{ marginTop: "12px" }}>
                          {renderTags(pack.tags, false)}
                        </div>
                      )}

                      <div style={{ marginTop: "16px" }}>
                        {pack.zip_url ? (
                          <a
                            className="primaryButton linkButton"
                            href={createDownloadUrl(pack.zip_url)}
                          >
                            {t.packDownload}
                          </a>
                        ) : (
                          <button className="primaryButton" type="button" disabled>
                            {t.packDownload}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {visiblePacks.length === 0 && (
              <div className="empty" style={{ marginTop: "18px" }}>
                {t.emptyPacks}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="footer">
        <p>© 2026 Kei BRSTM Hub</p>
      </footer>
    </div>
  );
}
