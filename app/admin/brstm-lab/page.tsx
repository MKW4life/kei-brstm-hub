"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { LabAudio, LabManifest } from "@/lib/brstmLabTypes";
import styles from "./lab.module.css";

const endpoint = "/api/admin/brstm-lab";
const size = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`;
const seconds = (value: number) => `${value.toFixed(2)} 秒`;
const versionLabel = (version: LabAudio) => version.variant === "normal" ? "通常版" : "Lap 3";

async function getLabResource(url: string, signal?: AbortSignal) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return fetch(url, { headers: { Authorization: `Bearer ${data.session.access_token}` }, signal, cache: "no-store" });
}

function saveFile(url: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
}

function saveLoopInfo(version: LabAudio) {
  const info = {
    sample_rate: version.sampleRate,
    channels: version.channels,
    playback_loop_enabled: version.loopStart !== null,
    loop_start_sample: version.loopStart,
    loop_end_sample_exclusive: version.samples,
  };
  const blob = new Blob([JSON.stringify(info, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  saveFile(url, `${version.id}.metadata.json`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function BrstmLabPage() {
  const router = useRouter();
  const [manifest, setManifest] = useState<LabManifest | null>(null);
  const [chosen, setChosen] = useState<LabAudio | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [loadError, setLoadError] = useState("");
  const [audioError, setAudioError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await getLabResource(endpoint, controller.signal);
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
        const response = await getLabResource(`${endpoint}?audio=${encodeURIComponent(chosen.id)}`, controller.signal);
        if (!response || response.status === 401) { router.replace("/admin/login"); return; }
        if (!response.ok) throw new Error("Audio unavailable");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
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

  const versions = manifest?.tracks.flatMap(track => track.versions) ?? [];
  const brstmBytes = versions.reduce((sum, version) => sum + version.originalBytes, 0);
  const oggBytes = versions.reduce((sum, version) => sum + version.oggBytes, 0);
  const allPreviewsMeasured = versions.every(version => version.previewBytes !== null);
  const existingBytes = brstmBytes + versions.reduce((sum, version) => sum + (version.previewBytes ?? 0), 0);
  const comparisonBytes = allPreviewsMeasured ? existingBytes : brstmBytes;
  const saving = comparisonBytes ? Math.round((1 - oggBytes / comparisonBytes) * 100) : 0;

  function loadAudio(version: LabAudio) {
    if (chosen?.id === version.id && (audioUrl || !audioError)) return;
    setAudioUrl("");
    setAudioError("");
    setChosen({ ...version });
  }

  return (
    <div className="page">
      <header className="header"><div className="headerInner">
        <Link href="/admin" className="logoArea linkLogo">Kei BRSTM Hub</Link>
        <Link href="/admin" className="secondaryButton linkButton">管理画面へ戻る</Link>
      </div></header>
      <main className="main">
        <section className={`adminPanel wide ${styles.lab}`}>
          <h1 className="adminTitle">BRSTM変換テスト</h1>
          <p className="adminText">フル尺OGGの試聴とループ情報の確認ができます。</p>
          {loadError ? <p role="alert">{loadError}</p> : !manifest && <p role="status">テスト曲を読み込み中…</p>}
          {manifest && <>
            <dl className={styles.summary}>
              <div><dt>対象</dt><dd>{manifest.tracks.length}曲・{versions.length}音源</dd></div>
              <div><dt>{allPreviewsMeasured ? "元のBRSTM＋試聴音源" : "元のBRSTM"}</dt><dd>{size(comparisonBytes)}</dd></div>
              <div><dt>フル尺OGG</dt><dd>{size(oggBytes)}</dd></div>
              <div><dt>元音源と比べた容量</dt><dd>{saving >= 0 ? `${saving}%削減` : `${-saving}%増加`}</dd></div>
            </dl>
            <div className={styles.tracks}>
              {manifest.tracks.map(track => <article key={track.id} className={styles.track}>
                <h2>{track.title}</h2>
                {track.versions.map(version => {
                  const active = chosen?.id === version.id;
                  return <div key={version.id} className={styles.version}>
                    <div className={styles.versionInfo}>
                      <strong>{versionLabel(version)}</strong>
                      <span>BRSTM {size(version.originalBytes)} → OGG {size(version.oggBytes)}</span>
                      <span>{seconds(version.samples / version.sampleRate)} · {version.sampleRate.toLocaleString("ja-JP")} Hz · {version.channels} ch</span>
                      <span>{version.loopStart === null ? "ループなし" : `ループ ${seconds(version.loopStart / version.sampleRate)} → ${seconds(version.samples / version.sampleRate)}`}</span>
                    </div>
                    <div className={styles.actions}>
                      <button type="button" className="primaryButton" onClick={() => loadAudio(version)}
                        disabled={active && !audioUrl && !audioError}>OGGを試聴</button>
                      <button type="button" className="secondaryButton" onClick={() => saveLoopInfo(version)}>ループ情報 JSON</button>
                    </div>
                    {active && (audioError ? <p role="alert">{audioError}</p> : audioUrl
                      ? <div className={styles.player}>
                        <audio controls src={audioUrl} aria-label={`${track.title} ${versionLabel(version)}`} />
                        <button type="button" className="secondaryButton" onClick={() => saveFile(audioUrl, `${version.id}.ogg`)}>OGGを保存</button>
                      </div>
                      : <p role="status">OGGを読み込み中…</p>)}
                  </div>;
                })}
              </article>)}
            </div>
          </>}
        </section>
      </main>
    </div>
  );
}
