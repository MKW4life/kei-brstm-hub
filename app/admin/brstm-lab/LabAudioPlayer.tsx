"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { LabAudio, LabTrack } from "@/lib/brstmLabTypes";
import styles from "./lab.module.css";

function elapsed(value: number, precise = false) {
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return `${minutes}:${precise ? seconds.toFixed(2).padStart(5, "0") : String(Math.floor(seconds)).padStart(2, "0")}`;
}

export default function LabAudioPlayer({ url, source, track, onToggleLap3, compact, autoPlay }: {
  url?: string;
  source: LabAudio;
  track: LabTrack;
  onToggleLap3?: () => void;
  compact?: boolean;
  autoPlay: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const duration = source.samples / source.sampleRate;
  const loopStart = source.loopStart === null ? null : source.loopStart / source.sampleRate;
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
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
    void audio.current.play().catch(error => {
      if (error?.name !== "AbortError") setError("再生できませんでした。もう一度お試しください。");
    });
  }

  function auditionLoop() {
    if (looping) { setLooping(false); return; }
    setLooping(true);
    seek(duration - 3);
    play();
  }

  const tags = [track.category, ...(track.tags ?? []).map(tag => `#${tag}`)].filter(Boolean).join(" · ");
  return <div className={compact ? styles.compactPlayer : styles.audioPlayer}>
    {url && <audio ref={audio} preload="auto" autoPlay={autoPlay} src={url} aria-label={track.title}
      onLoadedMetadata={() => setReady(true)}
      onTimeUpdate={event => setPosition(Math.min(event.currentTarget.currentTime, duration))}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => setError("このブラウザでOGGを再生できませんでした。")}
      onEnded={() => { if (looping && loopStart !== null) { seek(loopStart); play(); } else setPlaying(false); }}
    />}
    <div className={styles.audioActions}>
      {onToggleLap3 && <button type="button" className={styles.audioToggle} aria-pressed={source.variant === "lap3"}
        onClick={onToggleLap3}>Lap 3</button>}
      {loopStart !== null && <button type="button" className={styles.audioToggle} aria-pressed={looping}
        disabled={!ready} onClick={auditionLoop}>ループ試聴</button>}
      {loopStart === null ? <span className={styles.loopInfo}>ループなし</span> :
        <button type="button" className={styles.loopInfo} title="ループ開始へ移動" disabled={!ready} onClick={() => seek(loopStart)}>
          ループ {elapsed(loopStart, true)} → {elapsed(duration, true)}
        </button>}
      {tags && <span className={styles.audioTags} title={tags}>{tags}</span>}
    </div>
    <div className={styles.audioTransport}>
      <button type="button" className={styles.playPause} aria-label={playing ? "一時停止" : "再生"}
        disabled={!ready} onClick={() => playing ? audio.current?.pause() : play()}>{playing ? "Ⅱ" : "▶"}</button>
      <div className={styles.seekControls}>
        <div className={styles.seekRail} style={{ "--played": `${position / duration * 100}%`,
          "--loop-point": `${(loopStart ?? 0) / duration * 100}%` } as CSSProperties}>
          <input type="range" min={0} max={duration} step={0.01} value={position} disabled={!ready}
            aria-label="再生位置" aria-valuetext={elapsed(position)}
            onChange={event => seek(event.currentTarget.valueAsNumber)} />
          {loopStart !== null && <span className={styles.loopMarker} aria-hidden="true" />}
        </div>
        <div className={styles.seekTimes}><span>{elapsed(position)}</span><span>{elapsed(duration)}</span></div>
      </div>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}
