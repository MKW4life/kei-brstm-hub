"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { BrstmStreamInfo } from "@/lib/hubOgg";
import type { LabTrack } from "@/lib/brstmLabTypes";
import styles from "./BrstmAudioPlayer.module.css";

function elapsed(value: number, precise = false) {
  const time = precise ? Math.round(value * 100) / 100 : Math.floor(value);
  const minutes = Math.floor(time / 60);
  const seconds = time % 60;
  return `${minutes}:${precise ? seconds.toFixed(2).padStart(5, "0") : String(Math.floor(seconds)).padStart(2, "0")}`;
}

export default function BrstmAudioPlayer({ url, source, track, onToggleLap3, compact, autoPlay,
  lap3, volume = 1, language = "ja", fallbackUrl }: {
  url?: string;
  fallbackUrl?: string;
  source?: BrstmStreamInfo;
  track: Pick<LabTrack, "title" | "category" | "tags">;
  onToggleLap3?: () => void;
  compact?: boolean;
  autoPlay: boolean;
  lap3?: boolean;
  volume?: number;
  language?: "ja" | "en";
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [fallback, setFallback] = useState(false);
  const mediaUrl = fallback ? fallbackUrl : url;
  const [mediaDuration, setMediaDuration] = useState(0);
  const duration = source && !fallback ? source.samples / source.sampleRate : mediaDuration;
  const loopStart = source && source.loopStart !== null && !fallback ? source.loopStart / source.sampleRate : null;
  const ja = language === "ja";
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [looping, setLooping] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const player = audio.current;
    return () => player?.pause();
  }, []);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
  }, [mediaUrl, volume]);

  function seek(position: number) {
    if (!audio.current) return;
    audio.current.currentTime = Math.max(0, Math.min(position, duration));
    setPosition(audio.current.currentTime);
  }

  function play() {
    if (!audio.current) return;
    setError("");
    void audio.current.play().catch(error => {
      if (error?.name !== "AbortError") setError(ja ? "再生できませんでした。もう一度お試しください。" : "Could not play the preview. Please try again.");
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
    {mediaUrl && <audio ref={audio} preload="auto" autoPlay={autoPlay} src={mediaUrl} aria-label={track.title}
      onLoadStart={() => { setReady(false); setPosition(0); }}
      onLoadedMetadata={event => {
        const length = event.currentTarget.duration;
        setMediaDuration(Number.isFinite(length) ? length : 0);
        setReady(true);
      }}
      onTimeUpdate={event => setPosition(Math.min(event.currentTarget.currentTime, duration))}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => {
        if (!fallback && fallbackUrl && fallbackUrl !== mediaUrl) { setError(""); setFallback(true); }
        else setError(ja ? "試聴音源を再生できませんでした。" : "This preview could not be played.");
      }}
      onEnded={() => { if (looping && loopStart !== null) { seek(loopStart); play(); } else setPlaying(false); }}
    />}
    <div className={styles.audioActions}>
      {onToggleLap3 && <button type="button" className={styles.audioToggle} aria-pressed={!!lap3}
        onClick={onToggleLap3}>Lap 3</button>}
      {loopStart !== null && <button type="button" className={styles.audioToggle} aria-pressed={looping}
        disabled={!ready} onClick={auditionLoop}>{ja ? "ループ試聴" : "Preview loop"}</button>}
      {source && !fallback && (loopStart === null ? <span className={styles.loopInfo}>{ja ? "ループなし" : "No loop"}</span> :
        <button type="button" className={styles.loopInfo} title={ja ? "ループ開始へ移動" : "Jump to loop start"} disabled={!ready} onClick={() => seek(loopStart)}>
          {ja ? "ループ" : "Loop"} {elapsed(loopStart, true)} → {elapsed(duration, true)}
        </button>)}
      {tags && <span className={styles.audioTags} title={tags}>{tags}</span>}
    </div>
    <div className={styles.audioTransport}>
      <button type="button" className={styles.playPause} aria-label={playing ? (ja ? "一時停止" : "Pause") : (ja ? "再生" : "Play")}
        disabled={!ready} onClick={() => playing ? audio.current?.pause() : play()}>{playing ? "Ⅱ" : "▶"}</button>
      <div className={styles.seekControls}>
        <div className={styles.seekRail} style={{ "--played": `${duration ? position / duration * 100 : 0}%`,
          "--loop-point": `${duration ? (loopStart ?? 0) / duration * 100 : 0}%` } as CSSProperties}>
          <input type="range" min={0} max={duration} step={0.01} value={position} disabled={!ready || !duration}
            aria-label={ja ? "再生位置" : "Playback position"} aria-valuetext={elapsed(position)}
            onChange={event => seek(event.currentTarget.valueAsNumber)} />
          {loopStart !== null && <span className={styles.loopMarker} aria-hidden="true" />}
        </div>
        <div className={styles.seekTimes}><span>{elapsed(position)}</span><span>{elapsed(duration)}</span></div>
      </div>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}
