"use client";

import { useState } from "react";
import { saveLabBlob } from "@/lib/brstmLabClient";
import { getHubOggSource, isDirectHubOggUrl, type HubOggCatalog } from "@/lib/hubOgg";
import { convertHubOgg, getHubOggCatalog } from "@/lib/hubOggClient";
import { validateBrstm } from "@/lib/packFiles";

type Props = {
  title: string;
  lap3?: boolean;
  preview?: boolean;
  brstmUrl: string;
  previewUrl?: string;
  catalog: HubOggCatalog;
  replacement: File | null;
  onSelect: (file: File | null) => void;
};

type DownloadKind = "BRSTM" | "OGG" | "preview";

export default function AdminAudioFileField({
  title, lap3, preview, brstmUrl, previewUrl, catalog, replacement, onSelect,
}: Props) {
  const [busy, setBusy] = useState<DownloadKind | null>(null);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  const source = getHubOggSource(catalog, brstmUrl);
  const oggOnly = isDirectHubOggUrl(brstmUrl ?? "") || source?.originalRemoved === true;
  const previewSource = previewUrl?.trim() || source?.url;
  const variant = lap3 ? "Lap 3" : "通常";
  const fileStem = (title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "") || "audio") +
    (lap3 ? " lap3" : "");

  async function download(kind: DownloadKind) {
    if (busy) return;
    setError("");
    setBusy(kind);
    setProgress(undefined);
    try {
      if (kind === "BRSTM") {
        if (!oggOnly) {
          const response = await fetch(brstmUrl, { signal: AbortSignal.timeout(120_000) });
          if (response.ok) {
            const blob = await response.blob();
            validateBrstm(new Uint8Array(await blob.arrayBuffer()));
            saveLabBlob(blob, `${fileStem}.brstm`);
            return;
          }
          if (response.status !== 404) throw new Error("BRSTM download failed");
        }
        const replacementSource = source ?? getHubOggSource(
          await getHubOggCatalog(AbortSignal.timeout(8000)), brstmUrl,
        );
        if (!replacementSource || replacementSource.previewOnly) throw new Error("No full OGG source");
        const bytes = await convertHubOgg(replacementSource, fraction => setProgress(Math.round(fraction * 100)));
        saveLabBlob(new Blob([bytes], { type: "application/octet-stream" }), `${fileStem}.brstm`);
        return;
      }

      const url = kind === "OGG" ? source?.url : previewSource;
      if (!url) throw new Error("No stored audio");
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error("Audio download failed");
      const blob = await response.blob();
      const extension = kind === "OGG" ? "ogg" : new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i)?.[1] || "audio";
      saveLabBlob(blob, `${fileStem}${kind === "preview" ? " preview" : ""}.${extension}`);
    } catch {
      setError("音源をダウンロードできませんでした。");
    } finally {
      setBusy(null);
    }
  }

  function downloadButton(kind: DownloadKind, label: string) {
    return (
      <button
        type="button"
        className="secondaryButton"
        aria-label={`${variant} ${label}`}
        disabled={busy !== null}
        onClick={() => void download(kind)}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="adminAudioFileField">
      <label className="formLabel">
        {`${variant}用${preview ? "プレビュー音源" : "BRSTM"}を差し替え`}
        {preview && !previewSource && !replacement && (!lap3 || brstmUrl) && (
          <span className="previewMissingInline">⚠️ 未登録</span>
        )}
        <input
          className="formInput"
          type="file"
          accept={preview ? ".mp3,.ogg" : ".brstm"}
          onChange={event => onSelect(event.target.files?.[0] ?? null)}
        />
      </label>
      {preview ? (previewSource && (
        <div className="adminAudioDownloadActions">{downloadButton("preview", "プレビュー音源をダウンロード")}</div>
      )) : (brstmUrl && (
        <div className="adminAudioDownloadActions">
          {source && !source.previewOnly && downloadButton("OGG", "OGGをダウンロード")}
          {downloadButton("BRSTM", oggOnly ? "BRSTMを生成してダウンロード" : "BRSTMをダウンロード")}
        </div>
      ))}
      {busy && <span className="formMessage" role="status">{progress === undefined ? "準備中…" : `BRSTMを生成中 ${progress}%`}</span>}
      {error && <span className="formMessage" role="alert">{error}</span>}
    </div>
  );
}
