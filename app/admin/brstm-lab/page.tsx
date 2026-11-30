"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getLabResource, labAudioEndpoint, labEndpoint, saveLabBlob } from "@/lib/brstmLabClient";
import { convertLabOgg } from "@/lib/brstmLabConvert";
import type { LabAudio, LabManifest } from "@/lib/brstmLabTypes";
import LabAudioPlayer from "./LabAudioPlayer";
import LabPackCreator from "./LabPackCreator";
import styles from "./lab.module.css";

const size = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`;
const seconds = (value: number) => `${value.toFixed(2)} 秒`;
const versionLabel = (version: LabAudio) => version.variant === "normal" ? "通常版" : "Lap 3";

function saveLoopInfo(version: LabAudio) {
  const info = {
    sample_rate: version.sampleRate,
    channels: version.channels,
    playback_loop_enabled: version.loopStart !== null,
    loop_start_sample: version.loopStart,
    loop_end_sample_exclusive: version.samples,
  };
  const blob = new Blob([JSON.stringify(info, null, 2)], { type: "application/json" });
  saveLabBlob(blob, `${version.id}.metadata.json`);
}

export default function BrstmLabPage() {
  const router = useRouter();
  const [manifest, setManifest] = useState<LabManifest | null>(null);
  const [chosen, setChosen] = useState<LabAudio | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [loadError, setLoadError] = useState("");
  const [audioError, setAudioError] = useState("");
  const [trackId, setTrackId] = useState<number | null>(null);
  const [variant, setVariant] = useState<LabAudio["variant"]>("normal");
  const [status, setStatus] = useState<{ phase: "reading" | "running" | "done" | "error"; progress?: number; message?: string } | null>(null);
  const [toast, setToast] = useState("");
  const [section, setSection] = useState<"tracks" | "pack">("tracks");
  const [packBusy, setPackBusy] = useState(false);
  const conversion = useRef<AbortController | null>(null);
  const previewBlob = useRef<{ id: string; blob: Blob } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await getLabResource(labEndpoint, controller.signal);
        if (!response || response.status === 401) { router.replace("/admin/login"); return; }
        if (!response.ok) throw new Error("テスト曲一覧を読み込めませんでした。");
        const result: LabManifest = await response.json();
        if (!controller.signal.aborted) setManifest(result);
      } catch {
        if (!controller.signal.aborted) setLoadError("テスト曲一覧を読み込めませんでした。");
      }
    })();
    return () => controller.abort();
  }, [router]);

  useEffect(() => {
    if (!chosen) return;
    const controller = new AbortController();
    let objectUrl = "";
    void (async () => {
      try {
        const response = await getLabResource(labAudioEndpoint(chosen), controller.signal);
        if (!response || response.status === 401) { router.replace("/admin/login"); return; }
        if (!response.ok) throw new Error("Audio unavailable");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        previewBlob.current = { id: chosen.id, blob };
        objectUrl = URL.createObjectURL(blob);
        setAudioUrl(objectUrl);
      } catch {
        if (!controller.signal.aborted) setAudioError("試聴音源を読み込めませんでした。");
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [chosen, router]);

  useEffect(() => () => {
    conversion.current?.abort();
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const versions = manifest?.tracks.flatMap(track => track.versions) ?? [];
  const brstmBytes = versions.reduce((sum, version) => sum + version.originalBytes, 0);
  const oggBytes = versions.reduce((sum, version) => sum + version.oggBytes, 0);
  const allPreviewsMeasured = versions.every(version => version.previewBytes !== null);
  const existingBytes = brstmBytes + versions.reduce((sum, version) => sum + (version.previewBytes ?? 0), 0);
  const comparisonBytes = allPreviewsMeasured ? existingBytes : brstmBytes;
  const saving = comparisonBytes ? Math.round((1 - oggBytes / comparisonBytes) * 100) : 0;
  const track = manifest?.tracks.find(item => item.id === trackId) ?? manifest?.tracks[0];
  const version = track?.versions.find(item => item.variant === variant) ?? track?.versions[0];
  const working = status?.phase === "reading" || status?.phase === "running";

  function loadAudio(version: LabAudio) {
    if (chosen?.id === version.id && audioUrl) {
      closeAudio();
      return;
    }
    setAudioUrl("");
    setAudioError("");
    setChosen({ ...version });
  }

  function closeAudio() {
    setChosen(null);
    setAudioUrl("");
    setAudioError("");
  }

  function resetSelection() {
    closeAudio();
    setStatus(null);
  }

  async function convert(version: LabAudio) {
    if (conversion.current) return;
    const controller = new AbortController();
    conversion.current = controller;
    setStatus({ phase: "reading" });
    try {
      let blob = previewBlob.current?.id === version.id ? previewBlob.current.blob : null;
      if (!blob) {
        const response = await getLabResource(labAudioEndpoint(version), controller.signal);
        if (!response || response.status === 401) { router.replace("/admin/login"); return; }
        if (!response.ok) throw new Error("OGGを取得できませんでした。");
        blob = await response.blob();
      }
      controller.signal.throwIfAborted();
      setStatus({ phase: "running", progress: 0 });
      const bytes = await convertLabOgg(await blob.arrayBuffer(), version,
        progress => setStatus({ phase: "running", progress }), controller.signal);
      saveLabBlob(new Blob([bytes], { type: "application/octet-stream" }), `${version.id}.brstm`);
      setStatus({ phase: "done" });
      setToast("BRSTMのダウンロードを開始しました");
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(""), 3500);
    } catch (error) {
      setStatus(controller.signal.aborted ? null : {
        phase: "error", message: error instanceof Error ? error.message : "BRSTMへの変換に失敗しました。",
      });
    } finally {
      conversion.current = null;
    }
  }

  return (
    <div className={`page ${styles.labPage}`}>
      <div className={styles.labBackdrop} aria-hidden="true" />
      <header className="header"><div className="headerInner">
        <Link href="/admin" className="logoArea linkLogo">Kei BRSTM Hub</Link>
        <Link href="/admin" className="secondaryButton linkButton">管理画面へ戻る</Link>
      </div></header>
      <main className={`main ${styles.lab}`}>
        <section aria-labelledby="lab-title">
          <div className={styles.hero}>
            <h1 id="lab-title">BRSTM変換テスト</h1>
            <p>フル尺OGGから、元のループ位置を使ってBRSTMを書き出します。</p>
          </div>
          {loadError ? <p role="alert">{loadError}</p> : !manifest && (
            <div className={styles.skeleton} role="status" aria-label="テスト曲を読み込み中">
              <span /><span /><span />
            </div>
          )}
          {manifest && <>
            <dl className={styles.summary}>
              <div><dt>対象</dt><dd>{manifest.tracks.length}曲・{versions.length}音源</dd></div>
              <div><dt>{allPreviewsMeasured ? "元のBRSTM＋試聴音源" : "元のBRSTM"}</dt><dd>{size(comparisonBytes)}</dd></div>
              <div><dt>フル尺OGG</dt><dd>{size(oggBytes)}</dd></div>
              <div><dt>元音源と比べた容量</dt><dd>{saving >= 0 ? `${saving}%削減` : `${-saving}%増加`}</dd></div>
            </dl>
            <div className={styles.sections} role="group" aria-label="テストする機能">
              <button type="button" aria-pressed={section === "tracks"} disabled={packBusy}
                onClick={() => setSection("tracks")}>試聴・単体変換</button>
              <button type="button" aria-pressed={section === "pack"} disabled={working}
                onClick={() => { closeAudio(); setSection("pack"); }}>パック作成</button>
            </div>
            <div hidden={section !== "pack"}><LabPackCreator tracks={manifest.tracks}
              active={section === "pack"} onBusyChange={setPackBusy} /></div>
            <div hidden={section !== "tracks"}><div className={styles.workspace}>
              <div className={styles.library}>
                <h2>テスト曲</h2>
                {manifest.tracks.map(item => (
                  <button key={item.id} type="button" className={styles.track} aria-pressed={track?.id === item.id}
                    disabled={working} onClick={() => { setTrackId(item.id); setVariant("normal"); resetSelection(); }}>
                    <span>{item.title}</span><span aria-hidden="true">›</span>
                  </button>
                ))}
              </div>
              {version && track && (
                <article className={styles.detail}>
                  <h2>{track.title}</h2>
                  <div role="group" aria-label="音源の種類" className={styles.versions}>
                    {track.versions.map(item => (
                      <button key={item.id} type="button" aria-pressed={item.id === version.id} disabled={working}
                        onClick={() => { setVariant(item.variant); resetSelection(); }}>{versionLabel(item)}</button>
                    ))}
                  </div>
                  <dl className={styles.details}>
                    <div><dt>音源サイズ</dt><dd>OGG {size(version.oggBytes)} / 元のBRSTM {size(version.originalBytes)}</dd></div>
                    <div><dt>長さ</dt><dd>{seconds(version.samples / version.sampleRate)}</dd></div>
                    <div><dt>ループ</dt><dd>{version.loopStart === null ? "なし" : `${seconds(version.loopStart / version.sampleRate)} → ${seconds(version.samples / version.sampleRate)}`}</dd></div>
                  </dl>
                  <div className={styles.actions}>
                    <button className={styles.convert} type="button" disabled={working} onClick={() => void convert(version)}>
                      <span aria-hidden="true" className={working ? styles.ring : styles.convertIcon}>{status?.phase === "done" ? "✓" : working ? "" : "↓"}</span>
                      {status?.phase === "reading" ? "OGGを準備中…" : status?.phase === "running" ? "BRSTMに変換中…" : "BRSTMに変換して保存"}
                    </button>
                    {working && <button type="button" className="secondaryButton" onClick={() => conversion.current?.abort()}>中止</button>}
                    <button type="button" className="secondaryButton" disabled={!!chosen && !audioUrl && !audioError}
                      onClick={() => loadAudio(version)}>{audioUrl ? "試聴を閉じる" : "OGGを試聴"}</button>
                  </div>
                  {status?.phase === "running" && <progress className={styles.progress} max={1} value={status.progress} aria-label="チャンネル変換の進捗" />}
                  {status?.phase === "error" && <p className={styles.error} role="alert">{status.message}</p>}
                  {chosen && (audioError ? <p className={styles.error} role="alert">{audioError}</p> : audioUrl
                    ? <LabAudioPlayer key={audioUrl} url={audioUrl} source={version} title={`${track.title} ${versionLabel(version)}`} />
                    : <p role="status">OGGを読み込み中…</p>)}
                  <button type="button" className={styles.linkButton} onClick={() => saveLoopInfo(version)}>ループ情報 JSON</button>
                </article>
              )}
            </div></div>
          </>}
        </section>
      </main>
      <div className={styles.toastRegion} role="status">
        {toast && <div className={styles.toast}><span aria-hidden="true">✓</span> {toast}</div>}
      </div>
    </div>
  );
}
