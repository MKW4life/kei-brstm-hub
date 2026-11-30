"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadLabPreview } from "@/lib/brstmLabClient";
import type { LabAudio, LabTrack } from "@/lib/brstmLabTypes";
import BrstmAudioPlayer from "@/components/BrstmAudioPlayer";
import styles from "./lab.module.css";

export default function LabPreview({ revision, track, source, onToggleLap3, compact, autoPlay = true }: {
  revision: string;
  track: LabTrack;
  source: LabAudio;
  onToggleLap3?: () => void;
  compact?: boolean;
  autoPlay?: boolean;
}) {
  const router = useRouter();
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ source: LabAudio; attempt: number; url: string }>();
  const current = result?.source === source && result.attempt === attempt ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    void (async () => {
      try {
        const blob = await loadLabPreview(revision, source, controller.signal);
        if (controller.signal.aborted) return;
        if (!blob) { router.replace("/admin/login"); return; }
        url = URL.createObjectURL(blob);
        setResult({ source, attempt, url });
      } catch {
        if (!controller.signal.aborted) setResult({ source, attempt, url: "" });
      }
    })();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, revision, router, source]);

  return <div>
    <BrstmAudioPlayer key={current?.url || source.id} url={current?.url} source={source} track={track}
      onToggleLap3={onToggleLap3} compact={compact} autoPlay={autoPlay} lap3={source.variant === "lap3"} />
    {current && !current.url && <p className={styles.error} role="alert">
      試聴音源を読み込めませんでした。 <button className={styles.linkButton} type="button" onClick={() => retry(value => value + 1)}>再試行</button>
    </p>}
    {!current && <span className={styles.srStatus} role="status">試聴音源を読み込み中</span>}
  </div>;
}
