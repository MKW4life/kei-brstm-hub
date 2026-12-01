"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import KeiProjectRail from "@/components/KeiProjectRail";
import AdminTagPicker from "@/components/AdminTagPicker";
import AdminBulkDelete from "@/components/AdminBulkDelete";
import AdminStorageUsage from "@/components/AdminStorageUsage";
import SiteBackdrop from "@/components/SiteBackdrop";
import { parseUploadFilename } from "@/lib/uploadFilename";
import { isPreviewExtension, uploadContentType } from "@/lib/audioFiles";
import { validateBrstm } from "@/lib/packFiles";
import { decodeLabOgg } from "@/lib/brstmLabConvert";
import { createDirectHubOggUrl, getDirectHubOggSource, getHubOggSource, withHubLoopType, type HubOggCatalog } from "@/lib/hubOgg";
import { getHubOggCatalog } from "@/lib/hubOggClient";
import { checkLoopForgeOggHeader, pairLoopForgeFiles, type LoopForgeMetadata } from "@/lib/loopForgeImport";
import TagSearchInput, { type TagSuggestion } from "@/components/TagSearchInput";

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
  is_published: boolean;
  created_at: string;
};

type MusicPack = {
  id: number;
  title: string;
  tags: string;
  youtube_url: string;
  zip_url: string;
  is_published: boolean;
  created_at: string;
};

type BulkRole =
  | "ignore"
  | "normalBrstm"
  | "lap3Brstm"
  | "normalPreview"
  | "lap3Preview";

const bulkRoleDisplayOrder: Record<BulkRole, number> = {
  normalBrstm: 0,
  normalPreview: 1,
  lap3Brstm: 2,
  lap3Preview: 3,
  ignore: 4,
};

type BulkGroupFile = {
  id: string;
  name: string;
  extension: "brstm" | "mp3" | "ogg";
  role: BulkRole;
  file: File;
  hubMetadata?: LoopForgeMetadata;
};

type BulkGroup = {
  key: string;
  title: string;
  titleEn: string;
  category: string;
  tags: string;
  loopType: "loop" | "no";
  isPublished: boolean;
  files: BulkGroupFile[];
  status: "ready" | "uploading" | "done" | "error" | "skipped";
};

type BulkTitleSuggestion = {
  title: string;
  titleEn: string;
  source: "filename" | "registered";
  score: number;
  trackId?: number;
  previewUrl?: string;
  previewLap3Url?: string;
  loopType?: string;
  hasLap3Brstm?: boolean;
};

/** Preview availability follows the assigned file roles, not the original file names. */
function getMissingBulkPreviews(group: BulkGroup): string[] {
  const roles = new Set(group.files.flatMap((file) =>
    file.hubMetadata && file.role === "normalBrstm" ? ["normalBrstm", "normalPreview"]
      : file.hubMetadata && file.role === "lap3Brstm" ? ["lap3Brstm", "lap3Preview"] : [file.role]
  ));
  const missing: string[] = [];
  if (roles.has("normalBrstm") && !roles.has("normalPreview")) {
    missing.push("通常プレビュー音源");
  }
  if (roles.has("lap3Brstm") && !roles.has("lap3Preview")) {
    missing.push("Lap 3プレビュー音源");
  }
  return missing;
}

const audioSlots = [
  { role: "normalBrstm", column: "brstm_url", bucket: "brstm-files" },
  { role: "lap3Brstm", column: "brstm_lap3_url", bucket: "brstm-files" },
  { role: "normalPreview", column: "preview_url", bucket: "previews" },
  { role: "lap3Preview", column: "preview_lap3_url", bucket: "previews" },
] as const;
type AudioColumn = (typeof audioSlots)[number]["column"];
type TrackAudioFiles = Partial<Record<AudioColumn, string>>;

function getMissingTrackPreviews(track: Track): string[] {
  const missing: string[] = [];
  if (track.brstm_url && !track.preview_url) missing.push("通常プレビュー音源");
  if (track.brstm_lap3_url && !track.preview_lap3_url) {
    missing.push("Lap 3プレビュー音源");
  }
  return missing;
}

type DuplicateMatch = {
  id: number;
  title: string;
  titleEn: string;
  score: number;
  loopType: string;
  hasLap3Brstm: boolean;
  previewUrl: string;
  previewLap3Url: string;
};

type DuplicateReviewItem = {
  groupKey: string;
  incomingTitle: string;
  matches: DuplicateMatch[];
};

type TagDefinition = {
  name: string;
  name_en: string;
};

const categories = ["コースBGM", "その他BGM"];
const loopTypes = [
  { value: "no", label: "No" },
  { value: "loop", label: "Loop" },
];

function safeFileName(fileName: string) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const baseName = fileName
    .replace(/\.[^/.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${
    baseName || "file"
  }.${extension}`;
}

function getLoopValue(loopType: string) {
  return loopType === "loop" || loopType === "perfect_loop" ? "Loop" : "No";
}

function normalizeLoopForSave(loopType: string) {
  return loopType === "loop" || loopType === "perfect_loop" ? "loop" : "no";
}


function normalizeTitleForSimilarity(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(?:\blap\s*3\b|\bfinal\s*lap\b|\bfinal\b)/gi, " ")
    .replace(/[\s\-_–—:：!！?？'"“”‘’()（）\[\]【】{}・,.，。/\\]+/g, "")
    .trim();
}

function levenshteinDistance(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;

    for (let j = 1; j <= b.length; j += 1) {
      const oldAbove = previous[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;

      previous[j] = Math.min(
        previous[j] + 1,
        previous[j - 1] + 1,
        diagonal + cost
      );

      diagonal = oldAbove;
    }
  }

  return previous[b.length];
}

function titleSimilarity(a: string, b: string) {
  const left = normalizeTitleForSimilarity(a);
  const right = normalizeTitleForSimilarity(b);

  if (!left || !right) return 0;
  if (left === right) return 1;

  const maxLength = Math.max(left.length, right.length);
  const editScore = 1 - levenshteinDistance(left, right) / maxLength;

  const shorter = left.length <= right.length ? left : right;
  const longer = left.length > right.length ? left : right;
  const containmentScore =
    shorter.length >= 7 && longer.includes(shorter)
      ? shorter.length / longer.length
      : 0;

  return Math.max(editScore, containmentScore);
}

function stripExtension(fileName: string) {
  return fileName.replace(/\.[^/.]+$/, "");
}

function cleanBaseName(value: string) {
  return value
    .replace(/[\s_.-]+$/g, "")
    .replace(/^[\s_.-]+/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lap 3 name detection.
 *
 * Supported examples:
 * Song 3
 * Song Lap3
 * Song Lap 3
 * Song final
 * Song 3 (Game OST)
 * Song Lap3 (Game OST)
 *
 * This makes:
 * Encounter! PokéManiac (Pokémon Omega Ruby & Alpha Sapphire OST)
 * Encounter! PokéManiac 3 (Pokémon Omega Ruby & Alpha Sapphire OST)
 *
 * resolve to the same song group.
 */
function normalizeCompareName(value: string) {
  return cleanBaseName(value)
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"');
}

function removeExplicitLap3Marker(stem: string) {
  const patterns = [
    /(?:^|[\s_.-])lap[\s_-]*3(?:$|[\s_.-])/i,
    /(?:^|[\s_.-])lap3(?:$|[\s_.-])/i,
    /(?:^|[\s_.-])final[\s_-]*lap(?:$|[\s_.-])/i,
    /(?:^|[\s_.-])final(?:$|[\s_.-])/i,
  ];

  for (const pattern of patterns) {
    if (pattern.test(stem)) {
      return {
        matched: true,
        baseName: cleanBaseName(stem.replace(pattern, " ")),
      };
    }
  }

  return {
    matched: false,
    baseName: cleanBaseName(stem),
  };
}

/**
 * Nintendo/Wii BRSTM name pairs like n_circuit32_n (5) and
 * n_circuit32_f (5) describe the same song: n = normal, f = final lap.
 * Do not strip a lone _n/_f marker without its counterpart in the selection.
 */
function getNormalFinalPair(stem: string, names: Set<string>) {
  const matched = stem.match(/^(.+)_([nf])(\s*\(\d+\))?$/i);
  if (!matched) return null;

  const [, name, variant, suffix = ""] = matched;
  const counterpart = `${name}_${variant.toLowerCase() === "f" ? "n" : "f"}${suffix}`;
  if (!names.has(normalizeCompareName(counterpart))) return null;

  return {
    baseName: cleanBaseName(`${name}${suffix}`),
    isLap3: variant.toLowerCase() === "f",
  };
}

/** BRSTM and previews with the same stem move, split and change role together. */
function hasSameBulkStem(a: BulkGroupFile, b: BulkGroupFile) {
  if (a.hubMetadata || b.hubMetadata) return a.id === b.id;
  return normalizeCompareName(stripExtension(a.name)) ===
    normalizeCompareName(stripExtension(b.name));
}

function bulkRoleForFile(role: BulkRole, file: BulkGroupFile): BulkRole {
  if (role === "ignore") return "ignore";
  const isLap3 = role === "lap3Brstm" || role === "lap3Preview";
  if (file.extension === "brstm" || file.hubMetadata) return isLap3 ? "lap3Brstm" : "normalBrstm";
  return isLap3 ? "lap3Preview" : "normalPreview";
}

function buildBulkGroups(files: File[], hubFiles: Map<File, LoopForgeMetadata>): BulkGroup[] {
  const usableFiles = files
    .map((file, index) => {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const stem = stripExtension(file.name);
      const hub = hubFiles.get(file);
      const metadata = parseUploadFilename(hub?.title ? hub.title + ".ogg" : file.name);

      return {
        file,
        index,
        extension,
        stem,
        normalizedStem: normalizeCompareName(stem),
        metadata,
        hub,
      };
    })
    .filter((item) => ["brstm", "mp3", "ogg"].includes(item.extension));

  const knownNames = new Set(
    usableFiles.map((item) => item.normalizedStem)
  );

  const prepared = usableFiles.map((item) => {
    if (item.hub) {
      const isLap3 = item.hub.variant === "lap3";
      const baseName = item.metadata ? `${item.metadata.title} __ ${item.metadata.titleEn}`
        : item.hub.title || (isLap3 ? removeExplicitLap3Marker(item.stem).baseName : item.stem);
      return { ...item, isLap3, baseName };
    }
    if (item.metadata) {
      return {
        ...item,
        isLap3: item.metadata.isLap3,
        baseName: `${item.metadata.title} __ ${item.metadata.titleEn}`,
      };
    }
    // Treat _n and _f as a single track only if both filename variants
    // exist, including matching numeric suffixes such as " (5)".
    const normalFinalPair = getNormalFinalPair(item.stem, knownNames);
    if (normalFinalPair) {
      return { ...item, ...normalFinalPair };
    }

    // First handle explicit Lap 3 markers such as "_lap3" or " final".
    const explicit = removeExplicitLap3Marker(item.stem);

    if (explicit.matched) {
      return {
        ...item,
        isLap3: true,
        baseName: explicit.baseName,
      };
    }

    // A fullwidth trailing ３ is an explicit Lap 3 suffix, even without
    // its normal-lap companion in the selected files.
    if (item.stem.endsWith("３")) {
      const baseName = cleanBaseName(item.stem.slice(0, -1));
      if (baseName) {
        return { ...item, isLap3: true, baseName };
      }
    }

    // Then try removing a standalone "3" or "３" from ANY position.
    // It is treated as Lap 3 only when the resulting name actually exists
    // among the files selected at the same time.
    //
    // Example:
    // Encounter! PokéManiac (Pokémon Omega Ruby & Alpha Sapphire OST)
    // Encounter! PokéManiac 3 (Pokémon Omega Ruby & Alpha Sapphire OST)
    //
    // Removing the standalone 3 from the second name produces the first one,
    // so they are safely grouped together.
    const standaloneThreePattern = /(^|[\s_.-])[3３](?=$|[\s_.-]|\(|（|\[|【)/g;

    const candidates: string[] = [];
    let match: RegExpExecArray | null;

    while ((match = standaloneThreePattern.exec(item.stem)) !== null) {
      const start = match.index;
      const fullMatch = match[0];
      const prefixLength = match[1]?.length ?? 0;
      const threeIndex = start + prefixLength;

      const candidate = cleanBaseName(
        item.stem.slice(0, threeIndex) + item.stem.slice(threeIndex + 1)
      );

      candidates.push(candidate);

      if (fullMatch.length === 0) {
        standaloneThreePattern.lastIndex += 1;
      }
    }

    // Also handle names where the Lap 3 marker is attached directly
    // to the very end with no separator.
    //
    // Example:
    // t+pazolite Oshama Scramble! (Uncut Edition)
    // t+pazolite Oshama Scramble! (Uncut Edition)3
    //
    // As with standalone "3", this is treated as Lap 3 ONLY when
    // removing the final 3 produces another selected filename.
    if (item.stem.endsWith("3")) {
      const attachedTrailingThreeCandidate = cleanBaseName(
        item.stem.slice(0, -1)
      );

      if (attachedTrailingThreeCandidate) {
        candidates.push(attachedTrailingThreeCandidate);
      }
    }

    const matchingCandidate = candidates.find((candidate) =>
      knownNames.has(normalizeCompareName(candidate))
    );

    if (matchingCandidate) {
      return {
        ...item,
        isLap3: true,
        baseName: matchingCandidate,
      };
    }

    return {
      ...item,
      isLap3: false,
      baseName: cleanBaseName(item.stem),
    };
  });

  const map = new Map<string, BulkGroup>();

  for (const item of prepared) {
    const key = normalizeCompareName(item.baseName);

    const existing =
      map.get(key) ||
      ({
        key,
        title: item.metadata?.title ?? item.baseName,
        titleEn: item.metadata?.titleEn ?? "",
        category: "その他BGM",
        tags: "No tag",
        loopType: "loop",
        isPublished: true,
        files: [],
        status: "ready",
      } satisfies BulkGroup);

    const role: BulkRole =
      item.extension === "brstm" || item.hub
        ? item.isLap3
          ? "lap3Brstm"
          : "normalBrstm"
        : item.isLap3
        ? "lap3Preview"
        : "normalPreview";

    existing.files.push({
      id: `${key}-${item.index}-${item.file.name}`,
      name: item.file.name,
      extension: item.extension as "brstm" | "mp3" | "ogg",
      role,
      file: item.file,
      hubMetadata: item.hub,
    });

    map.set(key, existing);
  }

  // Only initial grouping sets category. Changing file roles later must not
  // override a category the user selected manually.
  for (const group of map.values()) {
    const hubNormal = group.files.find(file => file.role === "normalBrstm" && file.hubMetadata)?.hubMetadata;
    group.category = hubNormal && categories.includes(hubNormal.category) ? hubNormal.category : group.files.some((item) =>
      item.role === "lap3Brstm" || item.role === "lap3Preview"
    ) ? "コースBGM" : "その他BGM";
    if (hubNormal) group.loopType = hubNormal.stream.loopStart !== null && !hubNormal.fullLengthLoop ? "loop" : "no";
  }

  return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title));
}

const japaneseCharacters = /[\u3040-\u30ff\u3400-\u9fff]/u;
const latinCharacters = /[A-Za-z]/;
const soundtrackLabel = /\b(?:ost|bgm|soundtrack|remix|version|instrumental|cover|karaoke|loop|lap ?3)\b/i;

function removeSoundtrackSuffix(value: string) {
  return value.replace(/\s*[[(（【][^\])）】]*(?:OST|BGM|soundtrack)[^\])）】]*[\])）】]\s*$/i, "").trim();
}

/** Only accept bilingual segments when the script boundary is unambiguous. */
function extractBilingualFilenameTitle(value: string) {
  const explicit = parseUploadFilename(value);
  if (explicit) return { title: explicit.title, titleEn: explicit.titleEn };
  const parts = value.split(/\s+(?:\/|\||｜|[-–—])\s+|\s*／\s*/).map((part) => part.trim());

  let pair: string[] | null = parts.length === 2 ? parts : null;
  if (!pair) {
    const parenthesized = value.match(/^(.+?)\s*[（(]([^()（）]+)[)）]$/);
    if (parenthesized) pair = [parenthesized[1].trim(), parenthesized[2].trim()];
  }
  if (!pair) return null;

  const [left, right] = pair;
  const leftJa = japaneseCharacters.test(left);
  const rightJa = japaneseCharacters.test(right);
  if (leftJa === rightJa || soundtrackLabel.test(left) || soundtrackLabel.test(right)) {
    return null;
  }

  const japanese = leftJa ? left : right;
  const english = leftJa ? right : left;
  return latinCharacters.test(english) && japanese.length > 1 && english.length > 1
    ? { title: japanese, titleEn: english }
    : null;
}

/** Suggestions are never saved until selected by the user. */
function buildBulkTitleSuggestions(group: BulkGroup, tracks: Track[]): BulkTitleSuggestion[] {
  const sourceFiles = [
    ...group.files.filter((item) => item.role === "normalBrstm"),
    ...group.files,
  ];
  const names = Array.from(new Set(
    sourceFiles.flatMap((item) => {
      const explicit = parseUploadFilename(item.name);
      if (explicit) return [explicit.title, explicit.titleEn];
      const stem = cleanBaseName(removeExplicitLap3Marker(stripExtension(item.name)).baseName);
      return [stem, removeSoundtrackSuffix(stem)];
    }).filter(Boolean)
  ));
  const suggestions: BulkTitleSuggestion[] = [];
  const add = (candidate: BulkTitleSuggestion) => {
    if (!candidate.title.trim() || !candidate.titleEn.trim()) return;
    if (candidate.source === "filename" && candidate.title === group.title &&
      candidate.titleEn === group.titleEn) return;
    const existingIndex = suggestions.findIndex((item) =>
      normalizeCompareName(item.title) === normalizeCompareName(candidate.title) &&
      normalizeCompareName(item.titleEn) === normalizeCompareName(candidate.titleEn)
    );
    if (existingIndex !== -1) {
      // A registered match is more useful than a filename-only suggestion,
      // because its existing preview can be auditioned.
      if (candidate.source === "registered" &&
        suggestions[existingIndex].source === "filename") {
        suggestions[existingIndex] = candidate;
      }
      return;
    }
    suggestions.push(candidate);
  };

  const primaryFiles = group.files.filter((item) => item.role === "normalBrstm");
  for (const file of primaryFiles.length > 0 ? primaryFiles : group.files) {
    // Inspect raw filenames so a bilingual " - " separator is not lost
    // to grouping normalization.
    const pair = extractBilingualFilenameTitle(stripExtension(file.name));
    if (pair) {
      add({ ...pair, source: "filename", score: 1 });
    }
  }

  for (const track of tracks) {
    if (!track.title?.trim()) continue;
    const knownNames = [track.title, track.title_en].filter(Boolean);
    const matchedScore = Math.max(0, ...names.flatMap((name) =>
      knownNames.map((known) => titleSimilarity(name, known))
    ));
    if (matchedScore >= 0.88) {
      add({
        title: track.title.trim(),
        titleEn: track.title_en?.trim() || track.title.trim(),
        source: "registered",
        score: matchedScore,
        trackId: track.id,
        previewUrl: track.preview_url || "",
        previewLap3Url: track.preview_lap3_url || "",
        loopType: track.loop_type,
        hasLap3Brstm: Boolean(track.brstm_lap3_url),
      });
    }
  }

  // For an English-only filename, offer it as an English-field candidate,
  // not as a fabricated Japanese translation.
  if (suggestions.length === 0) {
    const name = names.find((value) =>
      latinCharacters.test(value) && !japaneseCharacters.test(value)
    );
    if (name) add({ title: group.title, titleEn: name, source: "filename", score: 0.5 });
  }

  return suggestions
    .sort((a, b) =>
      Number(b.source === "registered") - Number(a.source === "registered") ||
      b.score - a.score
    )
    .slice(0, 3);
}

function getStoragePathFromPublicUrl(bucket: string, publicUrl: string) {
  if (!publicUrl) return null;

  try {
    const marker = `/storage/v1/object/public/${bucket}/`;
    const markerIndex = publicUrl.indexOf(marker);
    if (markerIndex === -1) return null;

    const pathWithQuery = publicUrl.slice(markerIndex + marker.length);
    return decodeURIComponent(pathWithQuery.split("?")[0]);
  } catch {
    return null;
  }
}

export default function AdminPage() {
  const router = useRouter();

  const [checking, setChecking] = useState(true);
  const [registeredTracks, setTracks] = useState<Track[]>([]);
  const [oggCatalog, setOggCatalog] = useState<HubOggCatalog>({});
  const tracks = useMemo(() => registeredTracks.map(track => withHubLoopType(oggCatalog, track)), [registeredTracks, oggCatalog]);
  const [selectedDeleteIds,setSelectedDeleteIds]=useState<number[]>([]);
  const [bulkDeleteBusy,setBulkDeleteBusy]=useState(false);
  const [packs, setPacks] = useState<MusicPack[]>([]);
  const [message, setMessage] = useState("");
  const [bulkGroups, setBulkGroups] = useState<BulkGroup[]>([]);
  const [bulkCommonTags, setBulkCommonTags] = useState("");
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkReading, setBulkReading] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<number | null>(null);

  const [editTitle, setEditTitle] = useState("");
  const [editTitleEn, setEditTitleEn] = useState("");
  const [editCategory, setEditCategory] = useState("コースBGM");
  const [editLoopType, setEditLoopType] = useState<"loop" | "no">("no");
  const [editTags, setEditTags] = useState("No tag");
  const [editIsPublished, setEditIsPublished] = useState(true);

  const [editBrstmFile, setEditBrstmFile] = useState<File | null>(null);
  const [editPreviewFile, setEditPreviewFile] = useState<File | null>(null);
  const [editBrstmLap3File, setEditBrstmLap3File] = useState<File | null>(null);
  const [editPreviewLap3File, setEditPreviewLap3File] =
    useState<File | null>(null);

  const [packTitle, setPackTitle] = useState("");
  const [packTags, setPackTags] = useState("No tag");
  const [packYoutubeUrl, setPackYoutubeUrl] = useState("");
  const [packZipUrl, setPackZipUrl] = useState("");
  const [packPublished, setPackPublished] = useState(true);
  const [packSubmitting, setPackSubmitting] = useState(false);
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [tagEnglishDrafts, setTagEnglishDrafts] = useState<Record<string, string>>({});
  const [tagDefinitions, setTagDefinitions] = useState<TagDefinition[]>([]);
  const [adminPlayingKey, setAdminPlayingKey] = useState<string | null>(null);
  const adminAudioRef = useRef<HTMLAudioElement | null>(null);
  const adminPlayingKeyRef = useRef<string | null>(null);
  const adminObjectUrlRef = useRef<string | null>(null);
  const [tagSortMode, setTagSortMode] = useState<"alphabetical" | "newest" | "count">("alphabetical");
  const [tagSortDirection, setTagSortDirection] = useState<"asc" | "desc">("asc");
  const [duplicateReview, setDuplicateReview] = useState<DuplicateReviewItem[]>([]);
  const [showDuplicateReview, setShowDuplicateReview] = useState(false);
  const [duplicateSkippedGroupKeys, setDuplicateSkippedGroupKeys] = useState<string[]>([]);
  const [adminTrackQuery, setAdminTrackQuery] = useState("");
  const [showAllAdminTracks, setShowAllAdminTracks] = useState(false);
  const [adminTrackTagQuery, setAdminTrackTagQuery] = useState("");
  const [adminTrackTagMode, setAdminTrackTagMode] = useState<"all" | "any">("all");
  const [bulkTagName, setBulkTagName] = useState("");
  const [bulkTagTrackQuery, setBulkTagTrackQuery] = useState("");
  const [bulkTagFilterQuery, setBulkTagFilterQuery] = useState("");
  const [bulkTagFilterMode, setBulkTagFilterMode] = useState<"all" | "any">("all");
  const [bulkTagSelectedTrackIds, setBulkTagSelectedTrackIds] = useState<number[]>([]);
  const [bulkTagApplying, setBulkTagApplying] = useState(false);
  const [pendingUploadGroupKeys, setPendingUploadGroupKeys] = useState<string[]>([]);
  const [hideCompletedBulkGroups, setHideCompletedBulkGroups] = useState(true);
  const [missingPreviewQuery, setMissingPreviewQuery] = useState("");
  const [missingPreviewLimit, setMissingPreviewLimit] = useState(50);

  const tagSuggestions = useMemo(() => {
    const allTags = [
      ...tracks.flatMap((track) =>
        (track.tags || "")
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean)
      ),
      ...packs.flatMap((pack) =>
        (pack.tags || "")
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean)
      ),
    ];

    const uniqueTags = new Map<string, string>();

    for (const tag of allTags) {
      const normalized = tag.toLowerCase();
      if (!uniqueTags.has(normalized)) {
        uniqueTags.set(normalized, tag);
      }
    }

    return Array.from(uniqueTags.values()).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [tracks, packs]);

  // "Newest" means the newest track/pack registration containing this tag.
  // The tag_definitions table does not currently expose a tag creation date.
  const tagManagementStats = useMemo(() => {
    const stats = new Map<string, { count: number; lastUsedAt: number; trackCount: number; packCount: number }>();
    const add = (tags: string, createdAt: string, kind: "track" | "pack") => {
      const timestamp = Date.parse(createdAt);
      for (const name of new Set(splitTagList(tags).map((tag) => tag.toLowerCase()))) {
        const current = stats.get(name) ?? { count: 0, lastUsedAt: 0, trackCount: 0, packCount: 0 };
        current.count++;
        if (kind === "track") current.trackCount++;
        else current.packCount++;
        if (Number.isFinite(timestamp)) current.lastUsedAt = Math.max(current.lastUsedAt, timestamp);
        stats.set(name, current);
      }
    };
    for (const track of tracks) add(track.tags || "", track.created_at, "track");
    for (const pack of packs) add(pack.tags || "", pack.created_at, "pack");
    return stats;
  }, [tracks, packs]);

  const sortedManagementTags = useMemo(() => {
    const nameOrder = (a: string, b: string) =>
      a.localeCompare(b, "en", { sensitivity: "base", numeric: true });
    const direction = tagSortDirection === "asc" ? 1 : -1;
    return [...tagSuggestions].sort((a, b) => {
      const left = tagManagementStats.get(a.toLowerCase());
      const right = tagManagementStats.get(b.toLowerCase());
      if (tagSortMode === "alphabetical") return direction * nameOrder(a, b);
      const valueA = tagSortMode === "count" ? (left?.count ?? 0) : (left?.lastUsedAt ?? 0);
      const valueB = tagSortMode === "count" ? (right?.count ?? 0) : (right?.lastUsedAt ?? 0);
      return direction * (valueA - valueB) || nameOrder(a, b);
    });
  }, [tagSuggestions, tagManagementStats, tagSortMode, tagSortDirection]);

  const tagSearchSuggestions = useMemo<TagSuggestion[]>(() => {
    const definitionMap = new Map(
      tagDefinitions.map((definition) => [
        definition.name.toLowerCase(),
        definition.name_en || "",
      ])
    );

    return tagSuggestions.map((name) => ({
      name,
      name_en: definitionMap.get(name.toLowerCase()) || "",
    }));
  }, [tagSuggestions, tagDefinitions]);

  const tagAliasMap = useMemo(() => {
    const map = new Map<string, string>();

    for (const suggestion of tagSearchSuggestions) {
      const canonical = suggestion.name.toLowerCase();
      map.set(canonical, canonical);

      const english = suggestion.name_en?.trim().toLowerCase();
      if (english) map.set(english, canonical);
    }

    return map;
  }, [tagSearchSuggestions]);

  const tagPickerSuggestions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();

    const addTags = (value: string) => {
      for (const tag of splitTagList(value)) {
        const normalized = tag.toLowerCase();
        const current = counts.get(normalized);

        if (current) {
          current.count += 1;
        } else {
          counts.set(normalized, { label: tag, count: 1 });
        }
      }
    };

    tracks.forEach((track) => addTags(track.tags || ""));
    packs.forEach((pack) => addTags(pack.tags || ""));

    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((item) => item.label);
  }, [tracks, packs]);

  const tagCompanions = useMemo(() => {
    const pairs = new Map<string, Map<string, number>>();
    const names = new Map(
      tagPickerSuggestions.map((tag) => [
        tagAliasMap.get(tag.toLowerCase()) ?? tag.toLowerCase(),
        tag,
      ])
    );

    for (const entry of [...tracks, ...packs]) {
      const keys = [...new Set(splitTagList(entry.tags || "")
        .map((tag) => tagAliasMap.get(tag.toLowerCase()) ?? tag.toLowerCase())
        .filter((key) => key !== "no tag"))];

      // Each track/pack counts only once for each pair of tags.
      for (const base of keys) {
        const related = pairs.get(base) ?? new Map<string, number>();
        for (const candidate of keys) {
          if (candidate === base) continue;
          related.set(candidate, (related.get(candidate) ?? 0) + 1);
        }
        pairs.set(base, related);
      }
    }

    return { pairs, names };
  }, [tracks, packs, tagPickerSuggestions, tagAliasMap]);

  const bulkRelatedTagSuggestions = useMemo(() => new Map(
    bulkGroups.map((group) => {
      const selected = new Set(
        splitTagList(group.tags)
          .map((tag) => tagAliasMap.get(tag.toLowerCase()) ?? tag.toLowerCase())
          .filter((tag) => tag !== "no tag")
      );
      const scores = new Map<string, number>();
      for (const tag of selected) {
        for (const [candidate, count] of tagCompanions.pairs.get(tag) ?? []) {
          if (selected.has(candidate)) continue;
          scores.set(candidate, (scores.get(candidate) ?? 0) + count);
        }
      }
      const related = [...scores]
        .sort((a, b) => b[1] - a[1] ||
          (tagCompanions.names.get(a[0]) ?? a[0]).localeCompare(tagCompanions.names.get(b[0]) ?? b[0]))
        .slice(0, 6)
        .map(([tag]) => tagCompanions.names.get(tag) ?? tag);
      return [group.key, related] as const;
    })
  ), [bulkGroups, tagCompanions, tagAliasMap]);

  const adminTrackMatches = useMemo(() => {
    const keyword = adminTrackQuery
      .trim()
      .toLowerCase()
      .replace(/^#/, "");

    return tracks
      .filter((track) => {
        if (!keyword) return true;

        return [
          track.title,
          track.title_en,
          track.category,
          track.tags,
          getLoopValue(track.loop_type),
        ]
          .join(" ")
          .toLowerCase()
          .includes(keyword);
      })
      .filter((track) =>
        matchesTagSearch(track.tags, adminTrackTagQuery, adminTrackTagMode)
      );
  }, [tracks, adminTrackQuery, adminTrackTagQuery, adminTrackTagMode, tagAliasMap]);

  const missingPreviewTracks = useMemo(
    () => tracks.filter((track) => getMissingTrackPreviews(track).length > 0),
    [tracks]
  );

  const matchingMissingPreviews = useMemo(() => {
    const query = missingPreviewQuery.trim().toLocaleLowerCase();
    if (!query) return missingPreviewTracks;
    return missingPreviewTracks.filter((track) =>
      [track.title, track.title_en, track.category, track.tags]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query)
    );
  }, [missingPreviewTracks, missingPreviewQuery]);

  const hasAdminTrackFilter =
    Boolean(adminTrackQuery.trim()) || Boolean(adminTrackTagQuery.trim());

  const adminTrackDefaultLimit = hasAdminTrackFilter ? 50 : 8;
  const visibleAdminTracks = showAllAdminTracks
    ? adminTrackMatches
    : adminTrackMatches.slice(0, adminTrackDefaultLimit);

  const bulkTagTrackMatches = useMemo(() => {
    const keyword = bulkTagTrackQuery
      .trim()
      .toLowerCase()
      .replace(/^#/, "");

    const hasFilter =
      Boolean(keyword) || Boolean(bulkTagFilterQuery.trim());

    if (!hasFilter) return [];

    return tracks
      .filter((track) => {
        if (!keyword) return true;

        return [
          track.title,
          track.title_en,
          track.category,
          track.tags,
        ]
          .join(" ")
          .toLowerCase()
          .includes(keyword);
      })
      .filter((track) =>
        matchesTagSearch(track.tags, bulkTagFilterQuery, bulkTagFilterMode)
      );
  }, [
    tracks,
    bulkTagTrackQuery,
    bulkTagFilterQuery,
    bulkTagFilterMode,
    tagAliasMap,
  ]);

  const bulkTitleSuggestions = useMemo(() => new Map(
    bulkGroups.map((group) => [
      group.key,
      buildBulkTitleSuggestions(group, tracks),
    ])
  ), [bulkGroups, tracks]);

  const completedBulkGroupCount = bulkGroups.filter(
    (group) => group.status === "done"
  ).length;

  const visibleBulkGroups = hideCompletedBulkGroups
    ? bulkGroups.filter((group) => group.status !== "done")
    : bulkGroups;

  useEffect(() => {
    const controller = new AbortController();
    async function checkLogin() {
      const { data } = await supabase.auth.getUser();
      if (controller.signal.aborted) return;

      if (!data.user) {
        router.push("/admin/login");
        return;
      }

      setChecking(false);
      void getHubOggCatalog(controller.signal).then(catalog => {
        if (!controller.signal.aborted) setOggCatalog(catalog);
      }).catch(() => {});
      await Promise.all([loadTracks(), loadPacks(), loadTagDefinitions()]);
    }

    checkLogin();
    return () => controller.abort();
  }, [router]);

  function storedAudioLabel(url: string) {
    if (!url) return "BRSTMなし";
    if (getDirectHubOggSource(url)) return "OGG＋JSON";
    return getHubOggSource(oggCatalog, url)?.originalRemoved ? "OGG" : "BRSTMあり";
  }

  function stopAdminAudio() {
    // Release the player before pausing, so stale events and play() promises
    // cannot change the state of a newer preview.
    const oldAudio = adminAudioRef.current;
    const oldObjectUrl = adminObjectUrlRef.current;
    adminAudioRef.current = null;
    adminPlayingKeyRef.current = null;
    adminObjectUrlRef.current = null;
    oldAudio?.pause();
    if (oldAudio) oldAudio.currentTime = 0;
    if (oldObjectUrl) URL.revokeObjectURL(oldObjectUrl);
    setAdminPlayingKey(null);
  }

  useEffect(() => {
    return () => {
      adminAudioRef.current?.pause();
      if (adminObjectUrlRef.current) URL.revokeObjectURL(adminObjectUrlRef.current);
      adminAudioRef.current = null;
      adminPlayingKeyRef.current = null;
      adminObjectUrlRef.current = null;
    };
  }, []);

  async function playAdminAudio(key: string, source: string | File) {
    const wasSamePreview = adminPlayingKeyRef.current === key &&
      adminAudioRef.current !== null;
    stopAdminAudio();
    if (wasSamePreview) return;

    let objectUrl: string | null = null;
    let audio: HTMLAudioElement | null = null;
    try {
      if (source instanceof File) objectUrl = URL.createObjectURL(source);
      audio = new Audio(objectUrl ?? (source as string));
      const savedVolume = Number(window.localStorage.getItem("kei-brstm-hub-volume") ?? "0.5");
      audio.volume = Number.isFinite(savedVolume)
        ? Math.min(0.5, Math.max(0, savedVolume))
        : 0.5;

      const clear = () => {
        if (adminAudioRef.current !== audio) return;
        stopAdminAudio();
      };
      audio.addEventListener("ended", clear);
      audio.addEventListener("error", () => {
        if (adminAudioRef.current !== audio) return;
        clear();
        setMessage("プレビューを再生できませんでした。");
      });

      adminAudioRef.current = audio;
      adminPlayingKeyRef.current = key;
      adminObjectUrlRef.current = objectUrl;
      setAdminPlayingKey(key);
      await audio.play();
    } catch (error) {
      // Check Audio identity, not just the key: the same button may have
      // been started again before an older play() promise settles.
      if (!audio) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        console.error("Admin preview initialization failed:", error);
        setMessage("プレビューを再生できませんでした。");
        return;
      }
      if (adminAudioRef.current !== audio) {
        if (objectUrl && adminObjectUrlRef.current !== objectUrl) URL.revokeObjectURL(objectUrl);
        return;
      }
      console.error("Admin preview failed:", error);
      stopAdminAudio();
      setMessage("プレビューを再生できませんでした。");
    }
  }

  function handleAdminPreview(track: Track, previewUrl: string, variant: "normal" | "lap3") {
    if (!previewUrl) {
      setMessage(variant === "normal"
        ? "通常プレビュー音源が登録されていません。"
        : "Lap 3プレビュー音源が登録されていません。");
      return;
    }
    void playAdminAudio(`${track.id}-${variant}`, previewUrl);
  }

  function handleQueuedPreview(file: BulkGroupFile) {
    if (!isPreviewExtension(file.extension)) return;
    void playAdminAudio(`upload-file-${file.id}`, file.file);
  }

  function handleDuplicatePreview(suggestion: BulkTitleSuggestion, variant: "normal" | "lap3") {
    const url = variant === "normal" ? suggestion.previewUrl : suggestion.previewLap3Url;
    if (!url || suggestion.trackId === undefined) return;
    void playAdminAudio(`duplicate-${suggestion.trackId}-${variant}`, url);
  }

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
        is_published,
        created_at
      `
      )
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      setMessage("曲一覧を読み込めませんでした。");
      return;
    }

    const rawTracks = (data as Track[]) ?? [];
    const loadedTracks = rawTracks.map((track) => ({
      ...track,
      tags: track.tags?.trim() || "No tag",
    }));

    const blankIds = rawTracks
      .filter((track) => !track.tags?.trim())
      .map((track) => track.id);

    setTracks(loadedTracks);

    if (blankIds.length > 0) {
      const { error: tagError } = await supabase
        .from("tracks")
        .update({ tags: "No tag" })
        .in("id", blankIds);

      if (tagError) {
        console.warn("No tagの自動付与に失敗しました。", tagError);
      }
    }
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
        is_published,
        created_at
      `
      )
      .order("created_at", { ascending: false });

    if (error) {
      console.warn(error);
      return;
    }

    const rawPacks = (data as MusicPack[]) ?? [];
    const loadedPacks = rawPacks.map((pack) => ({
      ...pack,
      tags: pack.tags?.trim() || "No tag",
    }));

    const blankIds = rawPacks
      .filter((pack) => !pack.tags?.trim())
      .map((pack) => pack.id);

    setPacks(loadedPacks);

    if (blankIds.length > 0) {
      const { error: tagError } = await supabase
        .from("music_packs")
        .update({ tags: "No tag" })
        .in("id", blankIds);

      if (tagError) {
        console.warn("Music PackへのNo tag自動付与に失敗しました。", tagError);
      }
    }
  }

  async function loadTagDefinitions() {
    const { data, error } = await supabase
      .from("tag_definitions")
      .select("name, name_en")
      .order("name", { ascending: true });

    if (error) {
      console.warn("タグ英語名を読み込めませんでした。", error);
      setTagDefinitions([]);
      return;
    }

    const definitions = (data as TagDefinition[]) ?? [];
    setTagDefinitions(definitions);
    setTagEnglishDrafts(
      Object.fromEntries(
        definitions.map((definition) => [
          definition.name,
          definition.name_en || "",
        ])
      )
    );
  }

  async function getAdminAccessToken() {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();

    if (error || !session?.access_token) {
      throw new Error("管理者セッションを取得できませんでした。再ログインしてください。");
    }

    return session.access_token;
  }

  function getR2ObjectKey(bucket: string, publicUrl: string) {
    if (!publicUrl) return null;

    try {
      const parsed = new URL(publicUrl);
      const key = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");

      if (!key.startsWith(`${bucket}/`)) return null;
      return key;
    } catch {
      return null;
    }
  }

  async function uploadFile(bucket: string, file: File) {
    // Validate locally before issuing an upload URL or replacing a stored file.
    // All upload flows (single, bulk and replacement) share this function.
    if (file.size === 0) throw new Error(file.name + ": 空のファイルです");
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (bucket === "brstm-files") {
      if (extension !== "brstm") throw new Error(file.name + ": BRSTMファイルを選択してください");
      try {
        validateBrstm(new Uint8Array(await file.arrayBuffer()));
      } catch {
        throw new Error(file.name + ": BRSTMのヘッダーまたは内部構造が不正です");
      }
    } else if (bucket === "previews") {
      if (extension !== "mp3" && extension !== "ogg") {
        throw new Error(file.name + ": MP3またはOGGを選択してください");
      }
      const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
      const ogg = extension === "ogg" && String.fromCharCode(...header.slice(0, 4)) === "OggS";
      const mp3Id3 = extension === "mp3" && String.fromCharCode(...header.slice(0, 3)) === "ID3";
      const mp3Frame = extension === "mp3" && header.some((byte, i) =>
        i + 1 < header.length && byte === 0xff && (header[i + 1] & 0xe0) === 0xe0
      );
      if (!ogg && !mp3Id3 && !mp3Frame) {
        throw new Error(file.name + ": 音源ファイルの形式を確認してください");
      }
    }
    const filePath = safeFileName(file.name);
    const key = `${bucket}/${filePath}`;
    const contentType = uploadContentType(file.name, file.type);

    const accessToken = await getAdminAccessToken();

    const signResponse = await fetch("/api/r2/upload-url", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        key,
        contentType,
      }),
    });

    const signData = await signResponse.json().catch(() => null);

    if (!signResponse.ok || !signData?.uploadUrl || !signData?.publicUrl) {
      throw new Error(
        signData?.error || "R2アップロードURLの発行に失敗しました。"
      );
    }

    const uploadResponse = await fetch(signData.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
      },
      body: file,
    });

    if (!uploadResponse.ok) {
      throw new Error(
        `R2へのアップロードに失敗しました (${uploadResponse.status})`
      );
    }

    return signData.publicUrl as string;
  }

  async function removeStorageFile(bucket: string, publicUrl: string) {
    if (!publicUrl) return;

    // New files: Cloudflare R2
    const r2Key = getR2ObjectKey(bucket, publicUrl);

    if (r2Key) {
      try {
        const accessToken = await getAdminAccessToken();

        const response = await fetch("/api/r2/delete", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ key: r2Key }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => null);
          console.warn(
            `R2 file delete failed: ${r2Key}`,
            data?.error || response.status
          );
        }
      } catch (error) {
        console.warn(`R2 file delete failed: ${r2Key}`, error);
      }

      return;
    }

    // Legacy fallback: files that still point at Supabase Storage.
    const filePath = getStoragePathFromPublicUrl(bucket, publicUrl);
    if (!filePath) return;

    const { error } = await supabase.storage.from(bucket).remove([filePath]);

    if (error) {
      console.warn(
        `Legacy Supabase Storage file delete failed: ${bucket}/${filePath}`,
        error
      );
    }
  }

  async function removeReplacedAudioFiles(previous: TrackAudioFiles, updates?: TrackAudioFiles) {
    const storedUrl = (url?: string) => getDirectHubOggSource(url)?.url ?? url;
    const retained = new Set(updates ? audioSlots.map(({ column }) => storedUrl(updates[column] ?? previous[column])) : []);
    const obsolete = new Map<string, string>();
    for (const { column, bucket } of audioSlots) {
      const source = previous[column];
      const url = storedUrl(source);
      if (url && !retained.has(url)) obsolete.set(url, getDirectHubOggSource(source) ? "previews" : bucket);
    }
    await Promise.all([...obsolete].map(([url, bucket]) => removeStorageFile(bucket, url)));
  }

  async function uploadBulkAudio(group: BulkGroup, uploaded: TrackAudioFiles) {
    const selections = audioSlots.map((slot) => ({
      ...slot, files: group.files.filter(item => item.role === slot.role),
    }));
    for (const { role, files } of selections) {
      if (files.length > 1 && (files.some(item => item.hubMetadata) || role.endsWith("Brstm"))) {
        throw new Error(`${getRoleLabel(role)}を1つだけ選択してください。`);
      }
      for (const { file, hubMetadata } of files) {
        if (!hubMetadata) continue;
        try {
          checkLoopForgeOggHeader(new Uint8Array(await file.slice(0, 512).arrayBuffer()), hubMetadata.stream);
          await decodeLabOgg(await file.arrayBuffer(), hubMetadata.stream);
        } catch (error) {
          throw new Error(`${file.name}: ${error instanceof Error ? error.message : "OGGを読み込めませんでした。"}`);
        }
      }
    }
    for (const { role, bucket, column, files: [item] } of selections) {
      if (!item || uploaded[column]) continue;
      if (item.hubMetadata) {
        const previewColumn = role === "lap3Brstm" ? "preview_lap3_url" : "preview_url";
        const url = await uploadFile("previews", item.file);
        uploaded[previewColumn] = url;
        uploaded[column] = createDirectHubOggUrl(url, item.hubMetadata.stream, item.file.size);
      } else {
        uploaded[column] = await uploadFile(bucket, item.file);
      }
    }
  }

  async function handleBulkFiles(files: File[]) {
    if (!files.length || bulkReading || bulkUploading) return;
    stopAdminAudio();
    setBulkReading(true);

    try {
      const hubFiles = await pairLoopForgeFiles(files);
      const groups = buildBulkGroups(files, hubFiles);
      setBulkGroups(groups);
      setDuplicateSkippedGroupKeys([]);
      setShowDuplicateReview(false);
      setMessage(groups.length
        ? `${groups.length}曲を読み込みました。${hubFiles.size ? ` OGG＋JSON：${hubFiles.size}組` : ""}`
        : "BRSTM・MP3・OGGファイルを選択してください。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ファイルを読み込めませんでした。");
    } finally {
      setBulkReading(false);
    }
  }

  function applyCommonBulkTags() {
    if (bulkUploading || !splitTagList(bulkCommonTags).length) return;
    const count = bulkGroups.filter((group) => group.status !== "done").length;
    if (!count) return;
    setBulkGroups((current) => current.map((group) => group.status === "done"
      ? group
      : { ...group, tags: normalizeTagsForSave(`${group.tags}, ${bulkCommonTags}`) }));
    setMessage(`${count}曲に共通タグを追加しました。このまま「まとめて登録」できます。`);
  }

  function updateBulkGroup(
    key: string,
    patch: Partial<Omit<BulkGroup, "key" | "files">>
  ) {
    setBulkGroups((current) =>
      current.map((group) =>
        group.key === key ? { ...group, ...patch } : group
      )
    );
  }

  function updateBulkFileRole(
    groupKey: string,
    fileId: string,
    role: BulkRole
  ) {
    setBulkGroups((current) =>
      current.map((group) => {
        if (group.key !== groupKey || group.status === "done") return group;
        const chosen = group.files.find((item) => item.id === fileId);
        if (!chosen) return group;

        return {
          ...group,
          files: group.files.map((item) =>
            hasSameBulkStem(item, chosen)
              ? { ...item, role: bulkRoleForFile(role, item) }
              : item
          ),
        };
      })
    );
  }

  function moveBulkFile(
    sourceGroupKey: string,
    fileId: string,
    targetGroupKey: string
  ) {
    if (sourceGroupKey === targetGroupKey) return;

    setBulkGroups((current) => {
      const source = current.find((group) => group.key === sourceGroupKey);
      const target = current.find((group) => group.key === targetGroupKey);

      if (!source || !target) return current;

      const movingFile = source.files.find((item) => item.id === fileId);
      if (!movingFile || source.status === "done" || target.status === "done") return current;

      const pairedFiles = source.files.filter((item) => hasSameBulkStem(item, movingFile));
      const pairedIds = new Set(pairedFiles.map((item) => item.id));

      const next = current
        .map((group) => {
          if (group.key === sourceGroupKey) {
            return {
              ...group,
              files: group.files.filter((item) => !pairedIds.has(item.id)),
            };
          }

          if (group.key === targetGroupKey) {
            // Moving to another song has always assigned Lap 3; apply it
            // consistently to the BRSTM and previews of the same filename.
            return {
              ...group,
              files: [
                ...group.files,
                ...pairedFiles.map((item) => ({
                  ...item,
                  role: bulkRoleForFile("lap3Brstm", item),
                })),
              ],
            };
          }

          return group;
        })
        .filter((group) => group.files.length > 0);

      return next;
    });
  }

  function splitBulkFile(sourceGroupKey: string, fileId: string) {
    setBulkGroups((current) => {
      const source = current.find((group) => group.key === sourceGroupKey);
      if (!source) return current;

      const selected = source.files.find((item) => item.id === fileId);
      if (!selected) return current;

      const filesToSplit = source.files.filter(
        (item) => hasSameBulkStem(item, selected)
      );

      if (filesToSplit.length === 0) return current;

      const splitIds = new Set(filesToSplit.map((item) => item.id));
      const splitTitle = cleanBaseName(stripExtension(selected.name));
      const splitMetadata = parseUploadFilename(selected.name);
      const splitKey = `${normalizeCompareName(splitTitle)}-split-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;

      const newGroup: BulkGroup = {
        key: splitKey,
        title: splitMetadata?.title ?? splitTitle,
        titleEn: splitMetadata?.titleEn ?? "",
        category: "その他BGM",
        tags: normalizeTagsForSave(source.tags),
        loopType: "loop",
        isPublished: source.isPublished,
        files: filesToSplit.map((item) => ({
          ...item,
          role: bulkRoleForFile("normalBrstm", item),
        })),
        status: "ready",
      };

      const nextSource: BulkGroup = {
        ...source,
        files: source.files.filter((item) => !splitIds.has(item.id)),
        status: "ready",
      };

      return [
        ...current.filter((group) => group.key !== sourceGroupKey),
        ...(nextSource.files.length > 0 ? [nextSource] : []),
        newGroup,
      ].sort((a, b) => a.title.localeCompare(b.title));
    });
  }

  function splitTagList(value: string) {
    return (value || "")
      .split(",")
      .map((item) => item.trim().replace(/^#/, ""))
      .filter(Boolean);
  }

  function normalizeTagsForSave(value: string) {
    const result: string[] = [];
    const seen = new Set<string>();

    for (const tag of splitTagList(value)) {
      const normalized = tag.toLowerCase();

      if (!seen.has(normalized)) {
        seen.add(normalized);
        result.push(tag);
      }
    }

    const realTags = result.filter((tag) => tag.toLowerCase() !== "no tag");
    return realTags.length > 0 ? realTags.join(", ") : "No tag";
  }

  function parseTagSearch(value: string) {
    const seen = new Set<string>();

    return splitTagList(value)
      .map((tag) => tag.toLowerCase())
      .map((tag) => tagAliasMap.get(tag) ?? tag)
      .filter((tag) => {
        if (seen.has(tag)) return false;
        seen.add(tag);
        return true;
      });
  }

  function matchesTagSearch(
    tagsValue: string,
    searchValue: string,
    mode: "all" | "any"
  ) {
    const requested = parseTagSearch(searchValue);
    if (requested.length === 0) return true;

    const trackTags = new Set(
      splitTagList(tagsValue).map((tag) => tag.toLowerCase())
    );

    return mode === "all"
      ? requested.every((tag) => trackTags.has(tag))
      : requested.some((tag) => trackTags.has(tag));
  }

  function buildRenamedTagList(
    value: string,
    oldTag: string,
    newTag: string | null
  ) {
    const oldNormalized = oldTag.toLowerCase();
    const result: string[] = [];
    const seen = new Set<string>();

    for (const tag of splitTagList(value)) {
      let nextTag = tag;

      if (tag.toLowerCase() === oldNormalized) {
        if (newTag === null) {
          continue;
        }

        nextTag = newTag;
      }

      const normalized = nextTag.toLowerCase();

      if (!seen.has(normalized)) {
        seen.add(normalized);
        result.push(nextTag);
      }
    }

    return normalizeTagsForSave(result.join(", "));
  }

  async function updateTagEverywhere(oldTag: string, newTag: string | null) {
    const affectedTracks = tracks.filter((track) =>
      splitTagList(track.tags).some(
        (tag) => tag.toLowerCase() === oldTag.toLowerCase()
      )
    );

    const affectedPacks = packs.filter((pack) =>
      splitTagList(pack.tags).some(
        (tag) => tag.toLowerCase() === oldTag.toLowerCase()
      )
    );

    for (const track of affectedTracks) {
      const nextTags = buildRenamedTagList(track.tags, oldTag, newTag);

      const { error } = await supabase
        .from("tracks")
        .update({ tags: nextTags })
        .eq("id", track.id);

      if (error) {
        throw error;
      }
    }

    for (const pack of affectedPacks) {
      const nextTags = buildRenamedTagList(pack.tags, oldTag, newTag);

      const { error } = await supabase
        .from("music_packs")
        .update({ tags: nextTags })
        .eq("id", pack.id);

      if (error) {
        throw error;
      }
    }
  }

  async function handleSaveTagEnglish(tag: string) {
    const nameEn = (tagEnglishDrafts[tag] ?? tagDefinitions.find(
      (definition) => definition.name.toLowerCase() === tag.toLowerCase()
    )?.name_en ?? "").trim();

    try {
      const { error } = await supabase
        .from("tag_definitions")
        .upsert(
          {
            name: tag,
            name_en: nameEn,
          },
          { onConflict: "name" }
        );

      if (error) throw error;

      setMessage(
        nameEn
          ? `#${tag} の英語名を「${nameEn}」に保存しました。`
          : `#${tag} の英語名を空欄にしました。`
      );
      await loadTagDefinitions();
    } catch (error) {
      console.error(error);
      setMessage("英語名を保存できませんでした。");
    }
  }

  async function handleRenameTag(oldTag: string) {
    const newTag = (tagDrafts[oldTag] ?? oldTag).trim();

    if (!newTag) {
      setMessage("新しいタグ名を入力してください。");
      return;
    }

    if (newTag.toLowerCase() === oldTag.toLowerCase()) {
      setMessage("タグ名は変更されていません。");
      return;
    }

    try {
      setMessage(`#${oldTag} を #${newTag} に変更中...`);

      await updateTagEverywhere(oldTag, newTag);

      const currentEnglish =
        tagEnglishDrafts[oldTag] ??
        tagDefinitions.find(
          (definition) => definition.name.toLowerCase() === oldTag.toLowerCase()
        )?.name_en ??
        "";

      await supabase.from("tag_definitions").delete().eq("name", oldTag);
      const { error: definitionError } = await supabase
        .from("tag_definitions")
        .upsert(
          {
            name: newTag,
            name_en: currentEnglish.trim(),
          },
          { onConflict: "name" }
        );

      if (definitionError) throw definitionError;

      setTagDrafts((current) => {
        const next = { ...current };
        delete next[oldTag];
        return next;
      });

      setTagEnglishDrafts((current) => {
        const next = { ...current };
        delete next[oldTag];
        next[newTag] = currentEnglish;
        return next;
      });

      setMessage(`#${oldTag} を #${newTag} に変更しました。`);
      await Promise.all([loadTracks(), loadPacks(), loadTagDefinitions()]);
    } catch (error) {
      console.error(error);
      setMessage("タグ名の変更に失敗しました。");
    }
  }

  async function handleSaveTag(tag: string) {
    const newTag = (tagDrafts[tag] ?? tag).trim();
    if (!newTag) {
      setMessage("日本語名を入力してください。");
      return;
    }

    const previousEnglish = tagDefinitions.find(
      (definition) => definition.name.toLowerCase() === tag.toLowerCase()
    )?.name_en ?? "";
    const nextEnglish = (tagEnglishDrafts[tag] ?? previousEnglish).trim();

    if (newTag.toLowerCase() !== tag.toLowerCase()) {
      await handleRenameTag(tag);
    } else if (nextEnglish !== previousEnglish.trim()) {
      await handleSaveTagEnglish(tag);
    } else {
      setMessage("変更はありません。");
    }
  }

  async function handleDeleteTag(tag: string) {
    const ok = window.confirm(
      `#${tag} をすべての曲・Music Packから削除しますか？`
    );

    if (!ok) return;

    try {
      setMessage(`#${tag} を削除中...`);

      await updateTagEverywhere(tag, null);
      await supabase.from("tag_definitions").delete().eq("name", tag);

      setTagDrafts((current) => {
        const next = { ...current };
        delete next[tag];
        return next;
      });

      setTagEnglishDrafts((current) => {
        const next = { ...current };
        delete next[tag];
        return next;
      });

      setMessage(`#${tag} をすべての登録から削除しました。`);
      await Promise.all([loadTracks(), loadPacks(), loadTagDefinitions()]);
    } catch (error) {
      console.error(error);
      setMessage("タグの削除に失敗しました。");
    }
  }

  function toggleBulkTagTrackSelection(trackId: number) {
    setBulkTagSelectedTrackIds((current) =>
      current.includes(trackId)
        ? current.filter((id) => id !== trackId)
        : [...current, trackId]
    );
  }

  function selectAllBulkTagMatches() {
    setBulkTagSelectedTrackIds((current) => {
      const next = new Set(current);
      bulkTagTrackMatches.forEach((track) => next.add(track.id));
      return Array.from(next);
    });
  }

  async function handleBulkAddTag() {
    const tag = bulkTagName.trim().replace(/^#/, "");

    if (!tag) {
      setMessage("一括付与するタグ名を入力してください。");
      return;
    }

    if (bulkTagSelectedTrackIds.length === 0) {
      setMessage("タグを追加する曲を選択してください。");
      return;
    }

    const selectedTracks = tracks.filter((track) =>
      bulkTagSelectedTrackIds.includes(track.id)
    );

    setBulkTagApplying(true);
    setMessage(`#${tag} を ${selectedTracks.length}曲に追加中...`);

    try {
      const results = await Promise.all(
        selectedTracks.map(async (track) => {
          const existingTags = splitTagList(track.tags);

          if (
            existingTags.some(
              (existingTag) =>
                existingTag.toLowerCase() === tag.toLowerCase()
            )
          ) {
            return false;
          }

          const nextTags = normalizeTagsForSave([...existingTags, tag].join(", "));

          const { error } = await supabase
            .from("tracks")
            .update({ tags: nextTags })
            .eq("id", track.id);

          if (error) throw error;
          return true;
        })
      );

      const changedCount = results.filter(Boolean).length;

      setMessage(
        `#${tag} を ${changedCount}曲に追加しました。` +
          (changedCount < selectedTracks.length
            ? ` ${selectedTracks.length - changedCount}曲は既に付いていました。`
            : "")
      );
      setBulkTagSelectedTrackIds([]);
      await loadTracks();
    } catch (error) {
      console.error(error);
      setMessage("タグの一括付与に失敗しました。");
    } finally {
      setBulkTagApplying(false);
    }
  }

  function addSuggestedTagToGroup(key: string, tag: string) {
    setBulkGroups((current) =>
      current.map((group) => {
        if (group.key !== key) return group;

        const existing = splitTagList(group.tags).filter(
          (item) => item.toLowerCase() !== "no tag"
        );
        if (existing.some((item) => item.toLowerCase() === tag.toLowerCase())) {
          return group;
        }

        return { ...group, tags: [...existing, tag].join(", ") };
      })
    );
  }

  function getRoleLabel(role: BulkRole, hub = false) {
    switch (role) {
      case "normalBrstm":
        return hub ? "通常 OGG＋JSON" : "通常BRSTM";
      case "lap3Brstm":
        return hub ? "Lap 3 OGG＋JSON" : "Lap 3 BRSTM";
      case "normalPreview":
        return "通常プレビュー";
      case "lap3Preview":
        return "Lap 3プレビュー";
      default:
        return "アップロードしない";
    }
  }

  function findPublishedDuplicateCandidates(groups: BulkGroup[]) {
    const publishedTracks = tracks.filter((track) => track.is_published);
    const reviewItems: DuplicateReviewItem[] = [];

    for (const group of groups) {
      const incomingNames = [group.title, group.titleEn]
        .map((value) => value.trim())
        .filter(Boolean);

      const matches = publishedTracks
        .map((track) => {
          const existingNames = [track.title, track.title_en]
            .map((value) => (value || "").trim())
            .filter(Boolean);

          let bestScore = 0;

          for (const incomingName of incomingNames) {
            for (const existingName of existingNames) {
              bestScore = Math.max(
                bestScore,
                titleSimilarity(incomingName, existingName)
              );
            }
          }

          return {
            id: track.id,
            title: track.title,
            titleEn: track.title_en || track.title,
            score: bestScore,
            loopType: track.loop_type,
            hasLap3Brstm: Boolean(track.brstm_lap3_url),
            previewUrl: track.preview_url || "",
            previewLap3Url: track.preview_lap3_url || "",
          };
        })
        .filter((match) => match.score >= 0.82)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      if (matches.length > 0) {
        reviewItems.push({
          groupKey: group.key,
          incomingTitle: group.title,
          matches,
        });
      }
    }

    return reviewItems;
  }

  async function handleReplaceBulkGroup(groupKey: string, trackId: number) {
    if (bulkUploading) return;
    const group = bulkGroups.find((item) => item.key === groupKey);
    const existing = tracks.find((track) => track.id === trackId);
    if (!group || !existing || group.status === "done") {
      setMessage("置き換え対象が見つかりません。");
      return;
    }

    const replacements = group.files.filter(item => item.role !== "ignore");
    if (!replacements.some((item) => item.role === "normalBrstm")) {
      setMessage("通常版のBRSTMまたはOGG＋JSONを選択してください。");
      return;
    }

    const updatedFields = replacements.map(item => getRoleLabel(item.role, !!item.hubMetadata)).join("・");
    const confirmed = window.confirm(
      `「${existing.title}」を待機中の「${group.title}」のファイルで置き換えますか？\n\n` +
      `更新するファイル：${updatedFields}\n` +
      `ループ：${getLoopValue(existing.loop_type)} → ${getLoopValue(group.loopType)}\n\n` +
      "既存曲のID・曲名・タグ・公開状態と、未選択の音声ファイルは維持します。" +
      "置き換えた古いファイルは削除され、元に戻せません。"
    );
    if (!confirmed) return;

    stopAdminAudio();
    setBulkUploading(true);
    updateBulkGroup(groupKey, { status: "uploading" });
    setMessage(`${existing.title} を置き換え中...`);

    const newUploads: TrackAudioFiles = {};
    let saveStarted = false;

    try {
      // Re-fetch the current DB row; the candidate list may be stale.
      const { data: latest, error: fetchError } = await supabase
        .from("tracks")
        .select("id, title, loop_type, brstm_url, preview_url, brstm_lap3_url, preview_lap3_url")
        .eq("id", trackId)
        .single();
      if (fetchError || !latest) throw fetchError ?? new Error("置き換え先が見つかりません。");

      await uploadBulkAudio(group, newUploads);

      saveStarted = true;
      let update = supabase
        .from("tracks")
        .update({ ...newUploads, loop_type: group.loopType })
        .eq("id", trackId);
      for (const { column } of audioSlots) {
        const value = latest[column];
        update = value == null ? update.is(column, null) : update.eq(column, value);
      }
      const { data: updated, error: saveError } = await update.select("id").maybeSingle();
      if (saveError || !updated) throw saveError ?? new Error("別の画面で音源が更新されました。再読み込みしてください。");

      // Delete old blobs only after the replacement has been committed.
      await removeReplacedAudioFiles(latest, newUploads);
      updateBulkGroup(groupKey, { status: "done" });
      setDuplicateReview((current) => current.filter((item) => item.groupKey !== groupKey));
      setPendingUploadGroupKeys((current) => current.filter((key) => key !== groupKey));
      setDuplicateSkippedGroupKeys((current) => current.filter((key) => key !== groupKey));
      if (!pendingUploadGroupKeys.some((key) => key !== groupKey)) {
        setShowDuplicateReview(false);
      }
      setMessage(`${existing.title} を置き換えました。`);
      await loadTracks();
    } catch (error) {
      console.error("Replace existing track failed:", error);
      if (!saveStarted) await removeReplacedAudioFiles(newUploads);
      updateBulkGroup(groupKey, { status: "error" });
      setMessage(`${existing.title}：${error instanceof Error ? error.message : "置き換えに失敗しました。"}`);
    } finally {
      setBulkUploading(false);
    }
  }

  async function executeBulkUpload(
    skippedGroupKeys: Set<string> = new Set(),
    targetGroupKeys: Set<string> | null = null
  ) {
    skippedGroupKeys.forEach((key) =>
      updateBulkGroup(key, { status: "skipped" })
    );

    const validGroups = bulkGroups.filter(
      (group) =>
        group.status !== "done" &&
        !skippedGroupKeys.has(group.key) &&
        (!targetGroupKeys || targetGroupKeys.has(group.key)) &&
        group.files.some((item) => item.role === "normalBrstm")
    );

    if (validGroups.length === 0) {
      setMessage(
        skippedGroupKeys.size > 0
          ? "対象曲をすべて「アップロードしない」にしました。"
          : "通常版のBRSTMまたはOGG＋JSONがある曲を選択してください。"
      );
      return;
    }

    setBulkUploading(true);
    setMessage(
      validGroups.length === 1
        ? `${validGroups[0].title} をアップロード中...`
        : `${validGroups.length}曲のアップロードを開始しました。`
    );

    let successCount = 0;
    const errors: string[] = [];

    for (const group of validGroups) {
      updateBulkGroup(group.key, { status: "uploading" });
      const newUploads: TrackAudioFiles = {};
      let saveStarted = false;

      try {
        await uploadBulkAudio(group, newUploads);

        saveStarted = true;
        const { error } = await supabase.from("tracks").insert({
          title: group.title.trim(),
          title_en: group.titleEn.trim(),
          source: "",
          category: group.category,
          slot_name: "",
          example_ct: "",
          loop_type: group.loopType,
          description: "",
          tags: normalizeTagsForSave(group.tags),
          brstm_url: newUploads.brstm_url ?? "",
          preview_url: newUploads.preview_url ?? "",
          brstm_lap3_url: newUploads.brstm_lap3_url ?? "",
          preview_lap3_url: newUploads.preview_lap3_url ?? "",
          is_published: group.isPublished,
        });

        if (error) throw error;

        successCount += 1;
        updateBulkGroup(group.key, { status: "done" });
      } catch (error) {
        console.error(`Bulk upload failed: ${group.title}`, error);
        if (!saveStarted) await removeReplacedAudioFiles(newUploads);
        errors.push(`${group.title}：${error instanceof Error ? error.message : "登録できませんでした。"}`);
        updateBulkGroup(group.key, { status: "error" });
      }
    }

    setBulkUploading(false);
    setMessage(
      [`登録完了: ${successCount}曲 / 除外: ${skippedGroupKeys.size}曲 / エラー: ${errors.length}曲。`, ...errors.slice(0, 3)].join(" ")
    );
    await loadTracks();
  }

  async function prepareGroupUpload(groups: BulkGroup[]) {
    if (bulkUploading || bulkReading) return;

    const validGroups = groups.filter(
      (group) =>
        group.status !== "done" &&
        group.files.some((item) => item.role === "normalBrstm")
    );

    if (validGroups.length === 0) {
      setMessage("通常版のBRSTMまたはOGG＋JSONがある曲を選択してください。");
      return;
    }

    const keys = validGroups.map((group) => group.key);
    setPendingUploadGroupKeys(keys);

    const duplicates = findPublishedDuplicateCandidates(validGroups);

    if (duplicates.length > 0) {
      stopAdminAudio();
      setDuplicateReview(duplicates);
      setDuplicateSkippedGroupKeys([]);
      setShowDuplicateReview(true);
      return;
    }

    await executeBulkUpload(new Set(), new Set(keys));
    setPendingUploadGroupKeys([]);
  }

  async function handleBulkUpload() {
    await prepareGroupUpload(bulkGroups);
  }

  async function handleSingleGroupUpload(groupKey: string) {
    const group = bulkGroups.find((item) => item.key === groupKey);
    if (!group) return;

    await prepareGroupUpload([group]);
  }

  async function handleUploadThroughGroup(groupKey: string) {
    // Follow the current on-screen order; completed groups are skipped by
    // prepareGroupUpload, even when the user is showing completed uploads.
    const endIndex = visibleBulkGroups.findIndex((group) => group.key === groupKey);
    if (endIndex === -1) return;

    await prepareGroupUpload(visibleBulkGroups.slice(0, endIndex + 1));
  }

  function handleCancelBulkGroup(groupKey: string) {
    if (bulkUploading) return;
    const group = bulkGroups.find((item) => item.key === groupKey);
    if (!group || group.status === "done") return;
    if (group.files.some((item) => adminPlayingKeyRef.current === `upload-file-${item.id}`)) {
      stopAdminAudio();
    }

    // Remove this local pending group only; uploaded tracks and files are untouched.
    setBulkGroups((current) => current.filter((item) => item.key !== groupKey));
    setPendingUploadGroupKeys((current) => current.filter((key) => key !== groupKey));
    setDuplicateSkippedGroupKeys((current) => current.filter((key) => key !== groupKey));
    setDuplicateReview((current) => current.filter((item) => item.groupKey !== groupKey));
    setMessage(`${group.title} を待機一覧から除外しました。`);
  }

  async function handleConfirmDuplicateUpload() {
    const skipped = new Set<string>(duplicateSkippedGroupKeys);
    const targets = new Set<string>(pendingUploadGroupKeys);

    stopAdminAudio();
    setShowDuplicateReview(false);
    await executeBulkUpload(skipped, targets);
    setPendingUploadGroupKeys([]);
  }

  async function handlePackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!packTitle.trim()) {
      setMessage("ZIPパック名を入力してください。");
      return;
    }

    if (!packZipUrl.trim()) {
      setMessage("ZIP URLを入力してください。");
      return;
    }

    try {
      new URL(packZipUrl.trim());
    } catch {
      setMessage("ZIP URLの形式が正しくありません。");
      return;
    }

    setPackSubmitting(true);
    setMessage("");

    try {
      const { error } = await supabase.from("music_packs").insert({
        title: packTitle.trim(),
        tags: normalizeTagsForSave(packTags),
        youtube_url: packYoutubeUrl.trim(),
        zip_url: packZipUrl.trim(),
        is_published: packPublished,
      });

      if (error) throw error;

      setPackTitle("");
      setPackTags("No tag");
      setPackYoutubeUrl("");
      setPackZipUrl("");
      setPackPublished(true);

      setMessage("ZIPパックを追加しました。");
      await loadPacks();
    } catch (error) {
      console.error(error);
      setMessage(
        "ZIPパックの追加に失敗しました。music_packsテーブルの設定を確認してください。"
      );
    }

    setPackSubmitting(false);
  }

  async function handlePackTogglePublish(pack: MusicPack) {
    const { error } = await supabase
      .from("music_packs")
      .update({ is_published: !pack.is_published })
      .eq("id", pack.id);

    if (error) {
      console.error(error);
      setMessage("ZIPパックの公開状態変更に失敗しました。");
      return;
    }

    await loadPacks();
  }

  async function handlePackDelete(pack: MusicPack) {
    const ok = window.confirm(
      `${pack.title} を一覧から削除しますか？\n外部のZIPファイル自体は削除されません。`
    );

    if (!ok) return;

    const { error } = await supabase
      .from("music_packs")
      .delete()
      .eq("id", pack.id);

    if (error) {
      console.error(error);
      setMessage("ZIPパックの削除に失敗しました。");
      return;
    }

    setMessage("ZIPパックを一覧から削除しました。");
    await loadPacks();
  }

  function navigateToAdminSection(sectionId: string) {
    const section = document.getElementById(sectionId);
    if (section instanceof HTMLDetailsElement) {
      section.open = true;
    }
    requestAnimationFrame(() => {
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function editMissingPreview(track: Track) {
    startEdit(track);
    setAdminTrackQuery(track.title);
    setAdminTrackTagQuery("");
    const section = document.getElementById("admin-tracks");
    if (section instanceof HTMLDetailsElement) section.open = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        (document.getElementById(`admin-track-${track.id}`) || section)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  function startEdit(track: Track) {
    setMessage("");
    setEditingTrackId(track.id);
    setEditTitle(track.title ?? "");
    setEditTitleEn(track.title_en || track.title || "");
    setEditCategory(track.category ?? "コースBGM");
    setEditLoopType(normalizeLoopForSave(track.loop_type) as "loop" | "no");
    setEditTags(track.tags?.trim() || "No tag");
    setEditIsPublished(track.is_published);
    setEditBrstmFile(null);
    setEditPreviewFile(null);
    setEditBrstmLap3File(null);
    setEditPreviewLap3File(null);
  }

  function cancelEdit() {
    setEditingTrackId(null);
    setEditBrstmFile(null);
    setEditPreviewFile(null);
    setEditBrstmLap3File(null);
    setEditPreviewLap3File(null);
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (editingTrackId === null) return;

    const currentTrack = tracks.find((track) => track.id === editingTrackId);
    if (!currentTrack) return;

    setMessage("保存中...");

    try {
      const updateData: Record<string, string | boolean> = {
        title: editTitle.trim(),
        title_en: editTitleEn.trim(),
        source: "",
        category: editCategory,
        slot_name: "",
        example_ct: "",
        loop_type: editLoopType,
        description: "",
        tags: normalizeTagsForSave(editTags),
        is_published: editIsPublished,
      };

      const newUploads: TrackAudioFiles = {};

      if (editBrstmFile) {
        newUploads.brstm_url = await uploadFile("brstm-files", editBrstmFile);
      }

      if (editPreviewFile) {
        newUploads.preview_url = await uploadFile("previews", editPreviewFile);
      }

      if (editBrstmLap3File) {
        newUploads.brstm_lap3_url = await uploadFile(
          "brstm-files",
          editBrstmLap3File
        );
      }

      if (editPreviewLap3File) {
        newUploads.preview_lap3_url = await uploadFile(
          "previews",
          editPreviewLap3File
        );
      }

      const { error } = await supabase
        .from("tracks")
        .update({ ...updateData, ...newUploads })
        .eq("id", editingTrackId);

      if (error) throw error;

      await removeReplacedAudioFiles(currentTrack, newUploads);

      setMessage("編集内容を保存しました。");
      cancelEdit();
      await loadTracks();
    } catch (error) {
      console.error(error);
      setMessage("編集内容の保存に失敗しました。");
    }
  }

  async function handleTogglePublish(track: Track) {
    const { error } = await supabase
      .from("tracks")
      .update({ is_published: !track.is_published })
      .eq("id", track.id);

    if (error) {
      console.error(error);
      setMessage("公開状態の変更に失敗しました。");
      return;
    }

    await loadTracks();
  }

  async function handleDelete(track: Track) {
    const ok = window.confirm(
      `${track.title} を削除しますか？\n関連するStorageファイルも削除されます。`
    );

    if (!ok) return;

    const { error } = await supabase.from("tracks").delete().eq("id", track.id);

    if (error) {
      console.error(error);
      setMessage("削除に失敗しました。");
      return;
    }

    await removeReplacedAudioFiles(track);

    setMessage("曲と関連ファイルを削除しました。");
    await loadTracks();
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/music");
  }

  function renderTags(tags: string) {
    const tagList = tags
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (tagList.length === 0) return null;

    return (
      <div className="trackTags">
        {tagList.map((tag) => (
          <span className="tag" key={tag}>
            #{tag}
          </span>
        ))}
      </div>
    );
  }

  if (checking) {
    return (
      <div className="page hubPage">
        <SiteBackdrop />
        <main className="main">
          <div className="empty">ログイン確認中...</div>
        </main>
      </div>
    );
  }

  return (
    <div className="page hubPage">
      <SiteBackdrop />
      <KeiProjectRail showVolume={false} />

      <header className="header">
        <div className="headerInner">
          <Link className="logoArea linkLogo" href="/music">
            <div className="logo">♫</div>
            <span>Kei BRSTM Hub</span>
          </Link>

          <div className="headerButtons">
            <Link className="secondaryButton linkButton" href="/admin/brstm-lab">
              BRSTM変換テスト
            </Link>
            <Link className="secondaryButton linkButton" href="/music">
              サイトを見る
            </Link>

            <button className="primaryButton" type="button" onClick={handleLogout}>
              ログアウト
            </button>
          </div>
        </div>
      </header>

      <main className="main">
        <AdminStorageUsage />
        <nav className="adminSectionNav" aria-label="管理画面の項目">
          {[
            { id: "admin-bulk", label: "曲を一括追加" },
            { id: "admin-packs", label: "ZIPパック追加" },
            { id: "admin-missing-previews", label: `⚠️ プレビュー未登録 (${missingPreviewTracks.length})` },
            { id: "admin-tracks", label: "登録済みの曲" },
            { id: "admin-tags", label: "タグ管理" },
          ].map((item) => (
            <a
              href={`#${item.id}`}
              key={item.id}
              onClick={() => navigateToAdminSection(item.id)}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <details className="adminPanel wide adminCollapsiblePanel" id="admin-bulk" open>
          <summary className="adminSectionSummary">
            <span className="adminSectionSummaryTitle">
              <span className="label">BULK UPLOAD</span>
              <span className="adminSubTitle">曲をまとめて追加</span>
            </span>
            <span className="adminSectionChevron" aria-hidden="true" />
          </summary>
          <div className="adminSectionBody">

          <p className="formMessage">
            ファイル名の途中に単独の <code>3</code> が入っていても、
            その <code>3</code> を除いた名前のファイルが同時に存在する場合だけ
            Lap 3 として同じ曲にまとめます。
            判定が違う場合は、各ファイルの「所属曲」と「役割」を変更できます。
            別の所属曲へ移動したファイルは、自動的にその曲のLap 3として扱います。
          </p>

          <p className="formMessage">
            日英名の自動入力: <code>日本語曲名 __ English Title.brstm</code>
            <br />Lap 3: <code>日本語曲名 __ English Title [Lap3].brstm</code>（MP3・OGGも同じ名前）
          </p>
          <label className="formLabel">
            BRSTM / OGG＋JSON / プレビュー音源
            <input
              className="formInput"
              type="file"
              accept=".brstm,.mp3,.ogg,.json"
              multiple
              disabled={bulkReading || bulkUploading}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                void handleBulkFiles(files);
              }}
            />
          </label>

          <p className="formMessage">LoopForgeの「BRSTM Hub用」で出力したOGGと同名のJSONを一緒に選択してください。</p>
          {(bulkReading || message) && <p className="formMessage" role="status">{bulkReading ? "JSONを確認中…" : message}</p>}

          {bulkGroups.length > 0 && (
            <>
              <fieldset className="bulkCommonTags" disabled={bulkUploading}>
                <AdminTagPicker
                  label="全曲に付けるタグ"
                  value={bulkCommonTags}
                  onChange={setBulkCommonTags}
                  suggestions={tagPickerSuggestions}
                />
                <div className="adminActions" style={{ marginTop: "12px" }}>
                  <button className="primaryButton" type="button"
                    onClick={applyCommonBulkTags}
                    disabled={!splitTagList(bulkCommonTags).length || !bulkGroups.some((group) => group.status !== "done")}>
                    未登録の全{bulkGroups.filter((group) => group.status !== "done").length}曲に追加
                  </button>
                </div>
              </fieldset>
              <div
                className="adminActions"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "10px",
                }}
              >
                <label
                  className="checkboxLabel"
                  style={{ minHeight: 0, cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={hideCompletedBulkGroups}
                    onChange={(event) =>
                      setHideCompletedBulkGroups(event.target.checked)
                    }
                  />
                  アップロード済みを非表示
                </label>

                <span className="formMessage">
                  {completedBulkGroupCount}曲アップロード済み
                </span>
              </div>

              {visibleBulkGroups.length === 0 ? (
                <div className="empty">
                  すべてアップロード済みです。「アップロード済みを非表示」を外すと確認できます。
                </div>
              ) : (
              <div className="adminTrackList">
                {visibleBulkGroups.map((group) => (
                  <article className="adminTrackCard" key={group.key}>
                    <div className="adminForm">
                      <div className="formGrid">
                        <label className="formLabel">
                          日本語曲名
                          <input
                            className="formInput"
                            value={group.title}
                            onChange={(event) =>
                              updateBulkGroup(group.key, {
                                title: event.target.value,
                              })
                            }
                          />
                        </label>

                        <label className="formLabel">
                          英語曲名
                          <input
                            className="formInput"
                            value={group.titleEn}
                            onChange={(event) =>
                              updateBulkGroup(group.key, {
                                titleEn: event.target.value,
                              })
                            }
                          />
                        </label>

                        {(["registered", "filename"] as const).map((source) => {
                          const suggestions = (bulkTitleSuggestions.get(group.key) ?? [])
                            .filter((item) => item.source === source);
                          if (!suggestions.length) return null;
                          return (
                            <div className="bulkTitleSuggestions" key={source}>
                              <span className="bulkTitleSuggestionHeading">
                                {source === "registered" ? "重複候補" : "ファイル名候補"}
                              </span>
                              {suggestions.map((suggestion, index) => (
                                <div className="bulkTitleCandidate" key={suggestion.trackId ?? index}>
                                  <button
                                    className="secondaryButton bulkTitleSuggestion"
                                    type="button"
                                    title="この曲名を入力欄へ反映"
                                    onClick={() => updateBulkGroup(group.key, {
                                      title: suggestion.title,
                                      titleEn: suggestion.titleEn,
                                    })}
                                  >
                                    <span>{suggestion.title}</span>
                                    <span>{suggestion.titleEn}</span>
                                    <small>名前を適用</small>
                                  </button>
                                  {source === "registered" && (
                                    <span className="bulkDuplicateLoopInfo" title="登録済み曲のループ設定">
                                      {getLoopValue(suggestion.loopType ?? "no")}
                                      {suggestion.hasLap3Brstm ? "・L3あり" : ""}
                                    </span>
                                  )}
                                  {source === "registered" && (
                                    <div className="bulkDuplicatePreviews">
                                      {suggestion.previewUrl && (
                                        <button
                                          className="secondaryButton adminBulkPreviewButton"
                                          type="button"
                                          onClick={() => handleDuplicatePreview(suggestion, "normal")}
                                          title="登録済み曲の通常プレビューを試聴"
                                        >
                                          {adminPlayingKey === `duplicate-${suggestion.trackId}-normal`
                                            ? "■ 停止" : "▶ 通常"}
                                        </button>
                                      )}
                                      {suggestion.previewLap3Url && (
                                        <button
                                          className="secondaryButton adminBulkPreviewButton"
                                          type="button"
                                          onClick={() => handleDuplicatePreview(suggestion, "lap3")}
                                          title="登録済み曲のLap 3プレビューを試聴"
                                        >
                                          {adminPlayingKey === `duplicate-${suggestion.trackId}-lap3`
                                            ? "■ 停止" : "▶ L3"}
                                        </button>
                                      )}
                                      {!suggestion.previewUrl && !suggestion.previewLap3Url && (
                                        <small className="bulkDuplicateNoPreview">プレビュー未登録</small>
                                      )}
                                    </div>
                                  )}
                                  {source === "registered" && suggestion.trackId !== undefined && (
                                    <button
                                      className="dangerButton adminBulkPreviewButton"
                                      type="button"
                                      disabled={
                                        bulkUploading || group.status === "done" ||
                                        !group.files.some((item) => item.role === "normalBrstm")
                                      }
                                      onClick={() => void handleReplaceBulkGroup(group.key, suggestion.trackId!)}
                                      title="既存曲のIDを保持して音声・ループ設定を更新"
                                    >
                                      この曲に置き換える
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          );
                        })}

                        <label className="formLabel">
                          カテゴリ
                          <select
                            className="formInput"
                            value={group.category}
                            onChange={(event) =>
                              updateBulkGroup(group.key, {
                                category: event.target.value,
                              })
                            }
                          >
                            {categories.map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="formLabel">
                          Loop
                          <select
                            className="formInput"
                            value={group.loopType}
                            onChange={(event) =>
                              updateBulkGroup(group.key, {
                                loopType: event.target.value as "loop" | "no",
                              })
                            }
                          >
                            {loopTypes.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="formLabel checkboxLabel">
                          <input
                            type="checkbox"
                            checked={group.isPublished}
                            onChange={(event) =>
                              updateBulkGroup(group.key, {
                                isPublished: event.target.checked,
                              })
                            }
                          />
                          公開する
                        </label>
                      </div>

                      <AdminTagPicker
                        label="タグ"
                        value={group.tags}
                        onChange={(nextTags) => {
                          const tags = splitTagList(nextTags);
                          const selected = tags.length > 1
                            ? tags.filter((tag) => tag.toLowerCase() !== "no tag")
                            : tags;
                          updateBulkGroup(group.key, {
                            tags: selected.length ? selected.join(", ") : "No tag",
                          });
                        }}
                        suggestions={tagPickerSuggestions}
                      />

                      {(bulkRelatedTagSuggestions.get(group.key)?.length ?? 0) > 0 && (
                        <div className="adminBulkRelatedTags">
                          <span className="bulkTitleSuggestionHeading">一緒に使われるタグ</span>
                          {bulkRelatedTagSuggestions.get(group.key)?.map((tag) => (
                            <button
                              type="button"
                              className="secondaryButton adminBulkRelatedTag"
                              key={tag}
                              onClick={() => addSuggestedTagToGroup(group.key, tag)}
                            >
                              + #{tag}
                            </button>
                          ))}
                        </div>
                      )}

                      {getMissingBulkPreviews(group).length > 0 && (
                        <div className="previewMissingNotice" role="status">
                          <span aria-hidden="true">⚠️</span>
                          <span>
                            プレビュー未選択：{getMissingBulkPreviews(group).join("・")}
                          </span>
                        </div>
                      )}

                      <div
                        style={{
                          display: "grid",
                          gap: "8px",
                          marginTop: "12px",
                        }}
                      >
                        {[...group.files]
                          .sort((a, b) => bulkRoleDisplayOrder[a.role] - bulkRoleDisplayOrder[b.role])
                          .map((item) => (
                          <div
                            key={item.id}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "minmax(260px, 1fr) 190px 190px",
                              gap: "10px",
                              alignItems: "center",
                              padding: "10px 12px",
                              borderRadius: "12px",
                              border: "1px solid rgba(255,255,255,0.08)",
                              background: "rgba(255,255,255,0.02)",
                            }}
                          >
                            <div>
                              <div style={{ fontSize: "13px", fontWeight: 700 }}>
                                {item.name}
                              </div>
                              <div style={{ fontSize: "11px", opacity: 0.55 }}>
                                {item.extension.toUpperCase()} / 現在:{" "}
                                {getRoleLabel(item.role, !!item.hubMetadata)}
                                {item.hubMetadata && (item.hubMetadata.stream.loopStart === null
                                  ? " / ループなし" : item.hubMetadata.fullLengthLoop ? " / 全体ループ" : " / 区間ループ")}
                                {group.files.some((paired) =>
                                  paired.id !== item.id &&
                                  paired.extension !== item.extension &&
                                  hasSameBulkStem(paired, item)
                                ) && " / BRSTM・プレビュー音源連動"}
                              </div>

                              <div className="adminBulkFileActions">
                                {isPreviewExtension(item.extension) && (
                                  <button
                                    className="secondaryButton adminBulkPreviewButton"
                                    type="button"
                                    onClick={() => handleQueuedPreview(item)}
                                    title="アップロード待機中のプレビュー音源を試聴"
                                  >
                                    {adminPlayingKey === `upload-file-${item.id}`
                                      ? "■ 停止" : "▶ 試聴"}
                                  </button>
                                )}
                                {group.files.length > 1 && (
                                  <button
                                    className="secondaryButton adminBulkPreviewButton"
                                    type="button"
                                    onClick={() => splitBulkFile(group.key, item.id)}
                                    disabled={bulkUploading || group.status === "done"}
                                  >
                                    別の曲として分離
                                  </button>
                                )}
                              </div>
                            </div>

                            <label className="formLabel">
                              所属曲
                              <select
                                className="formInput"
                                value={group.key}
                                disabled={bulkUploading || group.status === "done"}
                                title="同じファイル名のBRSTM・プレビュー音源もまとめて移動"
                                onChange={(event) =>
                                  moveBulkFile(
                                    group.key,
                                    item.id,
                                    event.target.value
                                  )
                                }
                              >
                                {bulkGroups.map((candidate) => (
                                  <option
                                    key={candidate.key}
                                    value={candidate.key}
                                  >
                                    {candidate.title}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="formLabel">
                              役割
                              <select
                                className="formInput"
                                value={item.role}
                                disabled={bulkUploading || group.status === "done"}
                                title="同じファイル名のBRSTM・プレビュー音源の役割をまとめて変更"
                                onChange={(event) =>
                                  updateBulkFileRole(
                                    group.key,
                                    item.id,
                                    event.target.value as BulkRole
                                  )
                                }
                              >
                                {item.extension === "brstm" || item.hubMetadata ? (
                                  <>
                                    <option value="normalBrstm">{getRoleLabel("normalBrstm", !!item.hubMetadata)}</option>
                                    <option value="lap3Brstm">{getRoleLabel("lap3Brstm", !!item.hubMetadata)}</option>
                                  </>
                                ) : (
                                  <>
                                    <option value="normalPreview">通常プレビュー</option>
                                    <option value="lap3Preview">Lap 3プレビュー</option>
                                  </>
                                )}
                                <option value="ignore">アップロードしない</option>
                              </select>
                            </label>
                          </div>
                        ))}
                      </div>

                      <div
                        className="adminActions"
                        style={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: "10px",
                        }}
                      >
                        <span className="formMessage" style={{ marginRight: "auto" }}>
                          Status: {group.status}
                        </span>

                        <div className="adminActions" style={{ justifyContent: "flex-end" }}>
                          <button
                            className="secondaryButton"
                            type="button"
                            onClick={() => handleSingleGroupUpload(group.key)}
                            disabled={
                              bulkUploading ||
                              group.status === "done" ||
                              !group.files.some((item) => item.role === "normalBrstm")
                            }
                          >
                            {group.status === "done"
                              ? "アップロード済み"
                              : "この曲だけアップロード"}
                          </button>

                          <button
                            className="secondaryButton"
                            type="button"
                            onClick={() => handleUploadThroughGroup(group.key)}
                            disabled={
                              bulkUploading ||
                              group.status === "done" ||
                              !group.files.some((item) => item.role === "normalBrstm")
                            }
                            title="一覧の先頭からこの曲までをアップロード"
                          >
                            この曲までアップロード
                          </button>

                          <button
                            className="secondaryButton"
                            type="button"
                            onClick={() => handleCancelBulkGroup(group.key)}
                            disabled={bulkUploading || group.status === "done"}
                            title="アップロード待機一覧から除外（登録済みデータは削除しません）"
                          >
                            この曲をキャンセル
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              )}

              <button
                className="primaryButton fullButton"
                type="button"
                onClick={handleBulkUpload}
                disabled={bulkUploading || bulkReading}
              >
                {bulkUploading
                  ? "まとめてアップロード中..."
                  : `${bulkGroups.filter(
                      (group) =>
                        group.status !== "done" &&
                        group.files.some(
                          (item) => item.role === "normalBrstm"
                        )
                    ).length}曲をまとめて登録`}
              </button>
            </>
          )}

          <p className="formMessage">
            プレビューはMP3・OGGに対応しています。同じ名前のBRSTMと一緒に選択すると自動で割り当てます。
          </p>
          </div>
        </details>

        <details className="adminPanel wide adminCollapsiblePanel" id="admin-packs" open>
          <summary className="adminSectionSummary">
            <span className="adminSectionSummaryTitle">
              <span className="label">ZIP MUSIC PACK</span>
              <span className="adminTitle">ZIPパックを追加</span>
            </span>
            <span className="adminSectionChevron" aria-hidden="true" />
          </summary>
          <div className="adminSectionBody">

          <form className="adminForm" onSubmit={handlePackSubmit}>
            <div className="formGrid">
              <label className="formLabel">
                パック名
                <input
                  className="formInput"
                  value={packTitle}
                  onChange={(event) => setPackTitle(event.target.value)}
                  required
                />
              </label>

              <label className="formLabel">
                YouTubeプレビューURL
                <input
                  className="formInput"
                  value={packYoutubeUrl}
                  onChange={(event) => setPackYoutubeUrl(event.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                />
              </label>

              <label className="formLabel">
                ZIP URL
                <input
                  className="formInput"
                  type="url"
                  value={packZipUrl}
                  onChange={(event) => setPackZipUrl(event.target.value)}
                  placeholder="https://github.com/.../releases/download/.../pack.zip"
                  required
                />
              </label>

              <label className="formLabel checkboxLabel">
                <input
                  type="checkbox"
                  checked={packPublished}
                  onChange={(event) => setPackPublished(event.target.checked)}
                />
                公開する
              </label>
            </div>

            <AdminTagPicker
              label="タグ"
              value={packTags}
              onChange={setPackTags}
              suggestions={tagPickerSuggestions}
            />

            <button
              className="primaryButton fullButton"
              type="submit"
              disabled={packSubmitting}
            >
              {packSubmitting ? "登録中..." : "ZIPパックを追加"}
            </button>
          </form>

          {packs.length > 0 && (
            <div className="adminTrackList" style={{ marginTop: "24px" }}>
              {packs.map((pack) => (
                <article className="adminTrackCard" key={pack.id}>
                  <div>
                    <h3>{pack.title}</h3>
                    {pack.tags && renderTags(pack.tags)}
                    <p>YouTube: {pack.youtube_url || "未設定"}</p>
                    <p>ZIP URL: {pack.zip_url || "未設定"}</p>
                    <p>{pack.is_published ? "公開中" : "非公開"}</p>
                  </div>

                  <div className="adminActions">
                    <button
                      className="secondaryButton"
                      type="button"
                      onClick={() => handlePackTogglePublish(pack)}
                    >
                      {pack.is_published ? "非公開にする" : "公開する"}
                    </button>

                    <button
                      className="dangerButton"
                      type="button"
                      onClick={() => handlePackDelete(pack)}
                    >
                      削除
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
          </div>
        </details>

        <details className="adminPanel wide adminCollapsiblePanel" id="admin-missing-previews" open>
          <summary className="adminSectionSummary">
            <span className="adminSectionSummaryTitle">
              <span className="label">MISSING PREVIEWS</span>
              <span className="adminSubTitle">
                プレビュー未登録の曲
                <span className="adminSectionCount">{missingPreviewTracks.length}</span>
              </span>
            </span>
            <span className="adminSectionChevron" aria-hidden="true" />
          </summary>
          <div className="adminSectionBody">
            <input
              className="formInput adminMissingPreviewSearch"
              type="search"
              value={missingPreviewQuery}
              onChange={(event) => {
                setMissingPreviewQuery(event.target.value);
                setMissingPreviewLimit(50);
              }}
              placeholder="曲名・英語名・タグで検索"
              aria-label="プレビュー未登録の曲を検索"
            />

            {matchingMissingPreviews.length === 0 ? (
              <div className="empty">
                {missingPreviewQuery.trim()
                  ? "検索に一致する曲はありません。"
                  : "プレビュー未登録の曲はありません。"}
              </div>
            ) : (
              <>
                <div className="adminMissingPreviewList">
                  {matchingMissingPreviews.slice(0, missingPreviewLimit).map((track) => (
                    <div key={track.id} className="adminMissingPreviewRow">
                      <div className="adminMissingPreviewInfo">
                        <strong>{track.title}</strong>
                        {track.title_en && track.title_en !== track.title && (
                          <small>{track.title_en}</small>
                        )}
                        <div className="adminMissingPreviewStatus">
                          {getMissingTrackPreviews(track).map((item) => (
                            <span key={item} className="adminMissingPreviewTag">⚠️ {item}</span>
                          ))}
                        </div>
                      </div>
                      <button
                        className="secondaryButton"
                        type="button"
                        onClick={() => editMissingPreview(track)}
                      >
                        プレビューを登録
                      </button>
                    </div>
                  ))}
                </div>
                {matchingMissingPreviews.length > missingPreviewLimit && (
                  <button
                    className="secondaryButton adminMissingPreviewMore"
                    type="button"
                    onClick={() => setMissingPreviewLimit((count) => count + 50)}
                  >
                    さらに表示（{Math.min(missingPreviewLimit, matchingMissingPreviews.length)} / {matchingMissingPreviews.length}曲）
                  </button>
                )}
              </>
            )}
          </div>
        </details>

        <details className="adminPanel wide adminCollapsiblePanel" id="admin-tracks" open>
          <summary className="adminSectionSummary">
            <span className="adminSectionSummaryTitle">
              <span className="label">TRACK LIBRARY</span>
              <span className="adminSubTitle">登録済みの曲</span>
            </span>
            <span className="adminSectionChevron" aria-hidden="true" />
          </summary>
          <div className="adminSectionBody">

          <div
            style={{
              display: "grid",
              gap: "10px",
              marginBottom: "10px",
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) auto",
                gap: "10px",
                alignItems: "center",
              }}
            >
              <input
                className="formInput"
                value={adminTrackQuery}
                onChange={(event) => setAdminTrackQuery(event.target.value)}
                placeholder="曲名・英語名・カテゴリ・Loopなどで検索"
              />

              {(adminTrackQuery || adminTrackTagQuery) && (
                <button
                  className="secondaryButton"
                  type="button"
                  onClick={() => {
                    setAdminTrackQuery("");
                    setAdminTrackTagQuery("");
                  }}
                >
                  クリア
                </button>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) 220px",
                gap: "10px",
              }}
            >
              <TagSearchInput
                className="formInput"
                value={adminTrackTagQuery}
                onChange={setAdminTrackTagQuery}
                suggestions={tagSearchSuggestions}
                language="ja"
                placeholder="タグをカンマ区切りで検索 例: Pokémon, ORAS"
              />

              <select
                className="formInput"
                value={adminTrackTagMode}
                onChange={(event) =>
                  setAdminTrackTagMode(event.target.value as "all" | "any")
                }
              >
                <option value="all">完全一致（すべて含む）</option>
                <option value="any">1つでも一致</option>
              </select>
            </div>
          </div>

          <p className="formMessage" style={{ marginBottom: "14px" }}>
            {hasAdminTrackFilter
              ? `${adminTrackMatches.length}件ヒット（${visibleAdminTracks.length}曲表示）`
              : `全${tracks.length}曲中${visibleAdminTracks.length}曲表示`}
          </p>
          {adminTrackMatches.length > adminTrackDefaultLimit && (
            <button type="button" className="secondaryButton" style={{ marginBottom: "14px" }}
              aria-pressed={showAllAdminTracks}
              onClick={() => setShowAllAdminTracks(current => !current)}>
              {showAllAdminTracks
                ? `${adminTrackDefaultLimit}件表示に戻す`
                : `すべて表示（${adminTrackMatches.length}曲）`}
            </button>
          )}

          <div className="adminTrackList">
            <AdminBulkDelete tracks={tracks} matches={adminTrackMatches} visibleIds={visibleAdminTracks.map(track=>track.id)} selectedIds={selectedDeleteIds} onSelection={setSelectedDeleteIds} onDeleted={loadTracks} onBusyChange={setBulkDeleteBusy}/>
            {visibleAdminTracks.map((track) => (
              <article className="adminTrackCard" key={track.id} id={`admin-track-${track.id}`}>
                <label className="checkboxLabel bulkTrackCheck"><input type="checkbox" aria-label={`${track.title}を一括削除対象に選択`} disabled={bulkDeleteBusy} checked={selectedDeleteIds.includes(track.id)} onChange={event=>setSelectedDeleteIds(current=>event.target.checked?[...new Set([...current,track.id])]:current.filter(id=>id!==track.id))}/>選択</label>
                {editingTrackId === track.id ? (
                  <form className="adminForm" onSubmit={handleEditSubmit}>
                    <div className="formGrid">
                      <label className="formLabel">
                        日本語曲名
                        <input
                          className="formInput"
                          value={editTitle}
                          onChange={(event) => setEditTitle(event.target.value)}
                          required
                        />
                      </label>

                      <label className="formLabel">
                        英語曲名
                        <input
                          className="formInput"
                          value={editTitleEn}
                          onChange={(event) => setEditTitleEn(event.target.value)}
                        />
                      </label>

                      <label className="formLabel">
                        カテゴリ
                        <select
                          className="formInput"
                          value={editCategory}
                          onChange={(event) => setEditCategory(event.target.value)}
                        >
                          {categories.map((item) => (
                            <option key={item} value={item}>
                              {item}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="formLabel">
                        Loop
                        <select
                          className="formInput"
                          value={editLoopType}
                          onChange={(event) =>
                            setEditLoopType(event.target.value as "loop" | "no")
                          }
                        >
                          {loopTypes.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="formLabel checkboxLabel">
                        <input
                          type="checkbox"
                          checked={editIsPublished}
                          onChange={(event) =>
                            setEditIsPublished(event.target.checked)
                          }
                        />
                        公開する
                      </label>
                    </div>

                    <AdminTagPicker
                      label="タグ"
                      value={editTags}
                      onChange={setEditTags}
                      suggestions={tagPickerSuggestions}
                    />

                    <div className="formGrid">
                      <label className="formLabel">
                        通常用BRSTMを差し替え
                        <input
                          className="formInput"
                          type="file"
                          accept=".brstm"
                          onChange={(event) =>
                            setEditBrstmFile(event.target.files?.[0] ?? null)
                          }
                        />
                      </label>

                      <label className="formLabel">
                        通常用プレビュー音源を差し替え
                        {!track.preview_url && !editPreviewFile && (
                          <span className="previewMissingInline" title="通常プレビュー音源未登録">⚠️ 未登録</span>
                        )}
                        <input
                          className="formInput"
                          type="file"
                          accept=".mp3,.ogg"
                          onChange={(event) =>
                            setEditPreviewFile(event.target.files?.[0] ?? null)
                          }
                        />
                      </label>

                      <label className="formLabel">
                        Lap 3用BRSTMを差し替え
                        <input
                          className="formInput"
                          type="file"
                          accept=".brstm"
                          onChange={(event) =>
                            setEditBrstmLap3File(
                              event.target.files?.[0] ?? null
                            )
                          }
                        />
                      </label>

                      <label className="formLabel">
                        Lap 3用プレビュー音源を差し替え
                        {track.brstm_lap3_url && !track.preview_lap3_url && !editPreviewLap3File && (
                          <span className="previewMissingInline" title="Lap 3プレビュー音源未登録">⚠️ 未登録</span>
                        )}
                        <input
                          className="formInput"
                          type="file"
                          accept=".mp3,.ogg"
                          onChange={(event) =>
                            setEditPreviewLap3File(
                              event.target.files?.[0] ?? null
                            )
                          }
                        />
                      </label>
                    </div>

                    <div className="adminActions">
                      <button className="primaryButton" type="submit">
                        保存する
                      </button>

                      <button
                        className="secondaryButton"
                        type="button"
                        onClick={cancelEdit}
                      >
                        キャンセル
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div>
                      <h3>
                        {track.title}
                        {getMissingTrackPreviews(track).length > 0 && (
                          <span
                            className="previewMissingInline"
                            role="img"
                            aria-label={getMissingTrackPreviews(track).join("・") + "が未登録"}
                            title={getMissingTrackPreviews(track).join("・") + "が未登録"}
                          >
                            ⚠️
                          </span>
                        )}
                      </h3>
                      <p>英語名: {track.title_en || track.title}</p>
                      <p>
                        {track.category} / {getLoopValue(track.loop_type)}
                      </p>
                      {track.tags && renderTags(track.tags)}
                      <p>
                        通常: {storedAudioLabel(track.brstm_url)} / 通常プレビュー:{" "}
                        {track.preview_url ? "音源あり" : track.brstm_url ? "⚠️ 音源なし" : "音源なし"}
                      </p>
                      <p>
                        Lap 3: {storedAudioLabel(track.brstm_lap3_url)} / Lap 3プレビュー:{" "}
                        {track.preview_lap3_url ? "音源あり" : track.brstm_lap3_url ? "⚠️ 音源なし" : "音源なし"}
                      </p>
                      <p>{track.is_published ? "公開中" : "非公開"}</p>

                      <div
                        className="adminActions"
                        style={{ marginTop: "10px" }}
                      >
                        <button
                          className="secondaryButton"
                          type="button"
                          disabled={!track.preview_url}
                          onClick={() =>
                            handleAdminPreview(
                              track,
                              track.preview_url,
                              "normal"
                            )
                          }
                        >
                          {adminPlayingKey === `${track.id}-normal`
                            ? "■ 通常を停止"
                            : "▶ 通常を試聴"}
                        </button>

                        <button
                          className="secondaryButton"
                          type="button"
                          disabled={!track.preview_lap3_url}
                          onClick={() =>
                            handleAdminPreview(
                              track,
                              track.preview_lap3_url,
                              "lap3"
                            )
                          }
                        >
                          {adminPlayingKey === `${track.id}-lap3`
                            ? "■ Lap 3を停止"
                            : "▶ Lap 3を試聴"}
                        </button>
                      </div>
                    </div>

                    <div className="adminActions">
                      <button
                        className="secondaryButton"
                        type="button"
                        onClick={() => startEdit(track)}
                      >
                        編集
                      </button>

                      <button
                        className="secondaryButton"
                        type="button"
                        onClick={() => handleTogglePublish(track)}
                      >
                        {track.is_published ? "非公開にする" : "公開する"}
                      </button>

                      <button
                        className="dangerButton"
                        type="button"
                        onClick={() => handleDelete(track)}
                      >
                        削除
                      </button>
                    </div>
                  </>
                )}
              </article>
            ))}

            {visibleAdminTracks.length === 0 && (
              <div className="empty">
                {hasAdminTrackFilter
                  ? "条件に一致する登録済み曲はありません."
                  : "登録済みの曲はありません。"}
              </div>
            )}
          </div>
          </div>
        </details>

        <details className="adminPanel wide adminCollapsiblePanel" id="admin-tags" open>
          <summary className="adminSectionSummary">
            <span className="adminSectionSummaryTitle">
              <span className="adminSubTitle">タグ管理</span>
            </span>
            <span className="adminSectionChevron" aria-hidden="true" />
          </summary>
          <div className="adminSectionBody">

          <p className="formMessage">タグの変更・削除は、すべての曲とPackに反映されます。</p>

          <div
            style={{
              margin: "18px 0 24px",
              padding: "16px",
              border: "1px solid rgba(255,255,255,0.10)",
              borderRadius: "14px",
              background: "rgba(255,255,255,0.02)",
            }}
          >
            <h3 style={{ margin: "0 0 6px" }}>タグを複数曲へ一括追加</h3>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(220px, 0.7fr) minmax(280px, 1fr)",
                gap: "10px",
              }}
            >
              <label className="formLabel">
                追加するタグ
                <input
                  className="formInput"
                  value={bulkTagName}
                  onChange={(event) => setBulkTagName(event.target.value)}
                  placeholder="例: Pokémon"
                />
              </label>

              <label className="formLabel">
                対象曲を検索
                <input
                  className="formInput"
                  value={bulkTagTrackQuery}
                  onChange={(event) => {
                    setBulkTagTrackQuery(event.target.value);
                    setBulkTagSelectedTrackIds([]);
                  }}
                  placeholder="曲名・英語名・カテゴリ"
                />
              </label>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) 220px",
                gap: "10px",
                marginTop: "10px",
              }}
            >
              <TagSearchInput
                className="formInput"
                value={bulkTagFilterQuery}
                onChange={setBulkTagFilterQuery}
                onAfterChange={() => setBulkTagSelectedTrackIds([])}
                suggestions={tagSearchSuggestions}
                language="ja"
                placeholder="既存タグをカンマ区切りで絞り込み"
              />

              <select
                className="formInput"
                value={bulkTagFilterMode}
                onChange={(event) => {
                  setBulkTagFilterMode(event.target.value as "all" | "any");
                  setBulkTagSelectedTrackIds([]);
                }}
              >
                <option value="all">完全一致（すべて含む）</option>
                <option value="any">1つでも一致</option>
              </select>
            </div>

            {(bulkTagTrackQuery.trim() || bulkTagFilterQuery.trim()) ? (
              <>
                <div
                  className="adminActions"
                  style={{
                    justifyContent: "flex-start",
                    margin: "12px 0 8px",
                  }}
                >
                  <button
                    className="secondaryButton"
                    type="button"
                    onClick={selectAllBulkTagMatches}
                    disabled={bulkTagTrackMatches.length === 0}
                  >
                    検索結果{bulkTagTrackMatches.length}件を全選択
                  </button>

                  <button
                    className="secondaryButton"
                    type="button"
                    onClick={() => setBulkTagSelectedTrackIds([])}
                    disabled={bulkTagSelectedTrackIds.length === 0}
                  >
                    選択解除
                  </button>

                  <span className="formMessage">
                    {bulkTagSelectedTrackIds.length}曲選択中
                  </span>
                </div>

                <div
                  style={{
                    display: "grid",
                    gap: "6px",
                    maxHeight: "280px",
                    overflowY: "auto",
                    paddingRight: "4px",
                  }}
                >
                  {bulkTagTrackMatches.map((track) => (
                    <label
                      key={`bulk-tag-${track.id}`}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "auto minmax(0, 1fr)",
                        gap: "10px",
                        alignItems: "center",
                        padding: "9px 10px",
                        border: "1px solid rgba(255,255,255,0.08)",
                        borderRadius: "10px",
                        background: bulkTagSelectedTrackIds.includes(track.id)
                          ? "rgba(255,255,255,0.06)"
                          : "rgba(255,255,255,0.015)",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={bulkTagSelectedTrackIds.includes(track.id)}
                        onChange={() => toggleBulkTagTrackSelection(track.id)}
                      />
                      <span style={{ minWidth: 0 }}>
                        <strong>{track.title}</strong>
                        {track.title_en && track.title_en !== track.title
                          ? ` / ${track.title_en}`
                          : ""}
                        <span
                          style={{
                            display: "block",
                            marginTop: "2px",
                            fontSize: "11px",
                            opacity: 0.55,
                          }}
                        >
                          {track.tags || "タグなし"}
                        </span>
                      </span>
                    </label>
                  ))}

                  {bulkTagTrackMatches.length === 0 && (
                    <div className="empty">
                      条件に一致する曲はありません。
                    </div>
                  )}
                </div>

                <button
                  className="primaryButton fullButton"
                  type="button"
                  style={{ marginTop: "12px" }}
                  onClick={handleBulkAddTag}
                  disabled={
                    bulkTagApplying ||
                    bulkTagSelectedTrackIds.length === 0 ||
                    !bulkTagName.trim()
                  }
                >
                  {bulkTagApplying
                    ? "タグを追加中..."
                    : `選択した${bulkTagSelectedTrackIds.length}曲にタグを追加`}
                </button>
              </>
            ) : null}
          </div>

          <div className="adminTagSortBar">
            <label className="formLabel">
              並べ替え
              <select
                className="formInput"
                value={tagSortMode}
                onChange={(event) => {
                  const mode = event.target.value as "alphabetical" | "newest" | "count";
                  setTagSortMode(mode);
                  setTagSortDirection(mode === "alphabetical" ? "asc" : "desc");
                }}
              >
                <option value="alphabetical">アルファベット順</option>
                <option value="newest">新しい順</option>
                <option value="count">登録が多い順</option>
              </select>
            </label>
            <label className="formLabel">
              順序
              <select
                className="formInput"
                value={tagSortDirection}
                onChange={(event) => setTagSortDirection(event.target.value as "asc" | "desc")}
              >
                <option value="asc">昇順</option>
                <option value="desc">降順</option>
              </select>
            </label>
            <span className="adminTagSortNote" title="新しい順の基準は、そのタグが付いた曲またはMusic Packの最新登録日時です。">
              {tagSortMode === "newest" ? "曲・Packの最新登録日を基準" : `${tagSuggestions.length}タグ`}
            </span>
          </div>

          <div className="adminTagList">
              {sortedManagementTags.map((tag) => (
                <div className="adminTagRow" key={tag}>
                  <label className="formLabel adminTagField">
                    日本語名
                    <input
                      className="formInput"
                      value={tagDrafts[tag] ?? tag}
                      onChange={(event) =>
                        setTagDrafts((current) => ({
                          ...current,
                          [tag]: event.target.value,
                        }))
                      }
                    />
                  </label>

                  <label className="formLabel adminTagField">
                    英語名
                    <input
                      className="formInput"
                      value={
                        tagEnglishDrafts[tag] ??
                        tagDefinitions.find(
                          (definition) =>
                            definition.name.toLowerCase() === tag.toLowerCase()
                        )?.name_en ??
                        ""
                      }
                      onChange={(event) =>
                        setTagEnglishDrafts((current) => ({
                          ...current,
                          [tag]: event.target.value,
                        }))
                      }
                      title="空欄の場合は日本語名を表示"
                    />
                  </label>

                  <div className="adminTagUsageCount">
                    {(() => {
                      const stats = tagManagementStats.get(tag.toLowerCase());
                      return stats
                        ? `${stats.count}件（曲 ${stats.trackCount}・Pack ${stats.packCount}）`
                        : "0件";
                    })()}
                  </div>
                  <button
                    className="secondaryButton adminTagButton"
                    type="button"
                    onClick={() => handleSaveTag(tag)}
                    title="日本語名・英語名を保存"
                  >
                    保存
                  </button>
                  <button
                    className="dangerButton adminTagButton"
                    type="button"
                    onClick={() => handleDeleteTag(tag)}
                    title="このタグをすべての曲とPackから削除"
                  >
                    削除
                  </button>
                </div>
              ))}
          </div>
          </div>
        </details>
      </main>

      {showDuplicateReview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="類似タイトルの確認"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2000,
            display: "grid",
            placeItems: "center",
            padding: "20px",
            background: "rgba(0,0,0,0.72)",
            backdropFilter: "blur(6px)",
          }}
        >
          <div
            style={{
              width: "min(760px, 96vw)",
              maxHeight: "82vh",
              overflowY: "auto",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: "16px",
              padding: "20px",
              background: "#0c0c0f",
              boxShadow: "0 24px 80px rgba(0,0,0,0.55)",
            }}
          >
            <p className="label">DUPLICATE CHECK</p>
            <h2 className="adminSubTitle">
              {duplicateReview.length > 0 ? "似たタイトルの公開曲があります" : "残りの曲を登録"}
            </h2>
            {duplicateReview.length > 0 && (
              <p className="formMessage">
                置き換えでは既存の曲名・タグを維持し、選択した音声とループ設定だけを更新します。
              </p>
            )}

            <div style={{ display: "grid", gap: "10px", marginTop: "14px" }}>
              {duplicateReview.map((item) => (
                <div
                  key={item.groupKey}
                  style={{
                    padding: "12px",
                    border: "1px solid rgba(255,255,255,0.09)",
                    borderRadius: "12px",
                    background: "rgba(255,255,255,0.025)",
                  }}
                >
                  <div style={{ fontWeight: 800, marginBottom: "8px" }}>
                    新規: {item.incomingTitle}
                  </div>

                  {(() => {
                    const group = bulkGroups.find((candidate) => candidate.key === item.groupKey);
                    const pendingPreviews = group?.files.filter((file) =>
                      isPreviewExtension(file.extension) &&
                      (file.role === "normalPreview" || file.role === "lap3Preview" || (file.hubMetadata && file.role !== "ignore"))
                    ) ?? [];
                    return (
                      <div className="adminDuplicateReviewPreviewRow">
                        <span className="adminDuplicateReviewPreviewLabel">新規プレビュー</span>
                        {pendingPreviews.length > 0 ? pendingPreviews.map((file) => (
                          <button
                            key={file.id}
                            className="secondaryButton adminBulkPreviewButton"
                            type="button"
                            onClick={() => handleQueuedPreview(file)}
                            title={file.name}
                          >
                            {adminPlayingKey === `upload-file-${file.id}`
                              ? "■ 停止"
                              : file.role === "lap3Preview" || file.role === "lap3Brstm" ? "▶ L3" : "▶ 通常"}
                          </button>
                        )) : (
                          <span className="bulkDuplicateNoPreview">プレビュー未選択</span>
                        )}
                      </div>
                    );
                  })()}

                  <div style={{ display: "grid", gap: "6px" }}>
                    {item.matches.map((match) => (
                      <div
                        key={`${item.groupKey}-${match.id}`}
                        className="adminDuplicateReviewMatch"
                      >
                        <div className="adminDuplicateReviewMatchInfo">
                          <span>
                            既存: {match.title}
                            {match.titleEn !== match.title ? ` / ${match.titleEn}` : ""}
                          </span>
                          <span className="bulkDuplicateLoopInfo">
                            既存 {getLoopValue(match.loopType)}
                            {match.hasLap3Brstm ? "・L3あり" : ""}
                            {(() => {
                              const waiting = bulkGroups.find((group) => group.key === item.groupKey);
                              return waiting ? ` / 新規 ${getLoopValue(waiting.loopType)}` : "";
                            })()}
                          </span>
                          <div className="adminDuplicateReviewPreviewRow">
                            <span className="adminDuplicateReviewPreviewLabel">既存プレビュー</span>
                            {match.previewUrl && (
                              <button
                                className="secondaryButton adminBulkPreviewButton"
                                type="button"
                                onClick={() => void playAdminAudio(`duplicate-${match.id}-normal`, match.previewUrl)}
                                title="登録済みの通常プレビューを試聴"
                              >
                                {adminPlayingKey === `duplicate-${match.id}-normal` ? "■ 停止" : "▶ 通常"}
                              </button>
                            )}
                            {match.previewLap3Url && (
                              <button
                                className="secondaryButton adminBulkPreviewButton"
                                type="button"
                                onClick={() => void playAdminAudio(`duplicate-${match.id}-lap3`, match.previewLap3Url)}
                                title="登録済みのLap 3プレビューを試聴"
                              >
                                {adminPlayingKey === `duplicate-${match.id}-lap3` ? "■ 停止" : "▶ L3"}
                              </button>
                            )}
                            {!match.previewUrl && !match.previewLap3Url && (
                              <span className="bulkDuplicateNoPreview">プレビュー未登録</span>
                            )}
                          </div>
                        </div>
                        <strong style={{ whiteSpace: "nowrap" }}>
                          {Math.round(match.score * 100)}%
                        </strong>
                        <button
                          className="dangerButton adminBulkPreviewButton"
                          type="button"
                          disabled={bulkUploading}
                          onClick={() => void handleReplaceBulkGroup(item.groupKey, match.id)}
                        >
                          この曲に置き換える
                        </button>
                      </div>
                    ))}
                  </div>

                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "9px",
                      marginTop: "10px",
                      padding: "9px 10px",
                      borderRadius: "9px",
                      border: duplicateSkippedGroupKeys.includes(item.groupKey)
                        ? "1px solid rgba(248,113,113,0.52)"
                        : "1px solid rgba(255,255,255,0.09)",
                      background: duplicateSkippedGroupKeys.includes(item.groupKey)
                        ? "rgba(248,113,113,0.08)"
                        : "rgba(255,255,255,0.02)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={duplicateSkippedGroupKeys.includes(item.groupKey)}
                      onChange={(event) =>
                        setDuplicateSkippedGroupKeys((current) =>
                          event.target.checked
                            ? [...current, item.groupKey]
                            : current.filter((key) => key !== item.groupKey)
                        )
                      }
                    />
                    この曲はアップロードしない
                  </label>
                </div>
              ))}
            </div>

            <div
              className="adminActions"
              style={{ justifyContent: "flex-end", marginTop: "18px" }}
            >
              <button
                className="secondaryButton"
                type="button"
                onClick={() => {
                  stopAdminAudio();
                  setShowDuplicateReview(false);
                  setPendingUploadGroupKeys([]);
                }}
              >
                戻って確認する
              </button>

              <button
                className="primaryButton"
                type="button"
                onClick={handleConfirmDuplicateUpload}
                disabled={bulkUploading}
              >
                {duplicateSkippedGroupKeys.length > 0
                  ? `${duplicateSkippedGroupKeys.length}曲を除外して登録`
                  : "このまま登録する"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
