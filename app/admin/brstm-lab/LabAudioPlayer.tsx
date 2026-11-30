"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { LabAudio } from "@/lib/brstmLabTypes";
import { saveLabFile } from "@/lib/brstmLabClient";
import styles from "./lab.module.css";

function elapsed(value: number) {
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function LabAudioPlayer({ url, source, title, compact = false }: {
  url: string;
  source: LabAudio;
  title: string;
  compact?: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const duration = source.samples / source.sampleRate;
  const loopStart = source.loopStart === null ? null : source.loopStart / source.sampleRate;
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [looping, setLooping] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const player = audio.current;
    return () => player?.pause();
  }, []);

  function seek(position: number) {
    if (!audio.current) return;
    audio.current.currentTime = Math.max(0, Math.min(position, duration));
    setPosition(audio.current.currentTime);
  }

  function play() {
    if (!audio.current) return;
    setError("");
    void audio.current.play().catch(() => setError("再生できませんでした。もう一度お試しください。"));
  }

  return <div className={compact ? styles.compactPlayer : styles.audioPlayer}>
    <audio ref={audio} preload="auto" autoPlay src={url} aria-label={title}
      onTimeUpdate={event => setPosition(Math.min(event.currentTarget.currentTime, duration))}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => setError("このブラウザでOGGを再生できませんでした。")}
      onEnded={() => { if (looping && loopStart !== null) { seek(loopStart); play(); } else setPlaying(false); }}
    />
    <div className={styles.audioTransport}>
      <button type="button" className={styles.playPause} aria-label={playing ? "一時停止" : "再生"}
        onClick={() => playing ? audio.current?.pause() : play()}>{playing ? "Ⅱ" : "▶"}</button>
      <div className={styles.seekControls}>
        <div className={styles.seekRail} style={{ "--played": `${position / duration * 100}%`,
          "--loop-point": `${(loopStart ?? 0) / duration * 100}%` } as CSSProperties}>
          <input type="range" min={0} max={duration} step={0.01} value={position}
            aria-label="再生位置" aria-valuetext={elapsed(position)}
            onChange={event => seek(event.currentTarget.valueAsNumber)} />
          {loopStart !== null && <span className={styles.loopMarker} aria-hidden="true" />}
        </div>
        <div className={styles.seekTimes}><span>{elapsed(position)}</span><span>{elapsed(duration)}</span></div>
      </div>
    </div>
    {(!compact || loopStart !== null) && <div className={styles.audioActions}>
      {loopStart !== null && <>
        <button type="button" className={styles.linkButton} onClick={() => seek(loopStart)}>ループ開始 {elapsed(loopStart)} へ</button>
        <button type="button" className={styles.audioToggle} aria-pressed={looping}
          onClick={() => setLooping(value => !value)}>ループ試聴</button>
      </>}
      {!compact && <button type="button" className={styles.linkButton} onClick={() => saveLabFile(url, `${source.id}.ogg`)}>OGGを保存</button>}
    </div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}
