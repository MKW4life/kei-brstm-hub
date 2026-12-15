"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { BrstmStreamInfo } from "@/lib/hubOgg";
import type { LabTrack } from "@/lib/brstmLabTypes";
import { createBrstmLoopPlayback } from "@/lib/brstmLoopPlayback";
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
  const loopContext = useRef<AudioContext | null>(null);
  const loopRequest = useRef<AbortController | null>(null);
  const decoded = useRef<{ url: string; buffer: AudioBuffer } | null>(null);
  const loop = useRef<ReturnType<typeof createBrstmLoopPlayback> | null>(null);
  const [fallback, setFallback] = useState(false);
  const mediaUrl = fallback ? fallbackUrl : url;
  const [mediaDuration, setMediaDuration] = useState(0);
  const duration = source && !fallback ? source.samples / source.sampleRate : mediaDuration;
  const loopStart = source && source.loopStart !== null && !fallback ? source.loopStart / source.sampleRate : null;
  const ja = language === "ja";
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [loopMode, setLoopMode] = useState<"idle" | "loading" | "active">("idle");
  const [error, setError] = useState("");
  useEffect(() => {
    const player = audio.current;
    return () => {
      player?.pause();
      loopRequest.current?.abort();
      loopRequest.current = null;
      loop.current?.dispose();
      loop.current = null;
      const context = loopContext.current;
      loopContext.current = null;
      if (context) void context.close().catch(() => {});
      decoded.current = null;
    };
  }, []);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
    loop.current?.setVolume(volume);
  }, [mediaUrl, volume]);

  useEffect(() => {
    if (loopMode !== "active" || !playing) return;
    let frame: number;
    function update() {
      if (!loop.current?.playing) return;
      setPosition(loop.current.position());
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [loopMode, playing]);

  function seek(time: number) {
    const next = Math.max(0, Math.min(time, duration));
    if (loop.current) {
      loop.current.seek(next);
      setPosition(loop.current.position());
    } else if (audio.current) {
      audio.current.currentTime = next;
      setPosition(audio.current.currentTime);
    }
  }

  function play() {
    if (!audio.current) return;
    setError("");
    void audio.current.play().catch(error => {
      if (error?.name !== "AbortError") setError(ja ? "再生できませんでした。もう一度お試しください。" : "Could not play the preview. Please try again.");
    });
  }

  function togglePlayback() {
    const current = loop.current;
    if (!current) {
      if (playing) audio.current?.pause();
      else play();
      return;
    }
    if (current.playing) current.pause();
    else current.play();
    setPosition(current.position());
    setPlaying(current.playing);
  }

  // Stream immediately. Prepare the sample-accurate loop near the end,
  // avoiding a second download for short previews of long tracks.
  const attempted = useRef(false);
  function auditionLoop() {
    seek(Math.max(0, duration - 3));
    if (!playing) togglePlayback();
    if (!loop.current) void prepareLoop();
  }

  function prepareIfNearEnd(player: HTMLAudioElement) {
    if (!player.paused && !attempted.current && duration - player.currentTime <= 15) void prepareLoop();
  }

  async function prepareLoop() {
    if (loopRequest.current || loop.current) return;
    if (!mediaUrl || !source || loopStart === null) return;
    attempted.current = true;
    const request = new AbortController();
    loopRequest.current = request;
    setError("");
    setLoopMode("loading");
    try {
      const context = loopContext.current ?? new AudioContext();
      loopContext.current = context;
      if (context.state !== "running") await context.resume();
      request.signal.throwIfAborted();
      let buffer = decoded.current?.url === mediaUrl ? decoded.current.buffer : undefined;
      if (!buffer) {
        const response = await fetch(mediaUrl, { signal: request.signal });
        if (!response.ok) throw new Error("Audio unavailable");
        const decoder = new OfflineAudioContext(source.channels, 1, source.sampleRate);
        buffer = await decoder.decodeAudioData(await response.arrayBuffer());
        request.signal.throwIfAborted();
        const rounding = source.codec === "opus" ? 1 : 0;
        if (Math.abs(buffer.length - source.samples) > rounding || buffer.numberOfChannels !== source.channels) {
          throw new Error("Preview length differs from BRSTM");
        }
        decoded.current = { url: mediaUrl, buffer };
      }
      const loopEnd = Math.min(duration, buffer.duration);
      if (loopStart >= loopEnd) throw new Error("Invalid loop endpoints");
      const player = audio.current;
      if (!player || player.paused || context.state !== "running") {
        attempted.current = false;
        setLoopMode("idle");
        return;
      }
      const current = createBrstmLoopPlayback(context, buffer, loopStart, loopEnd, audio.current?.volume ?? volume);
      try {
        current.seek(player.currentTime);
        current.play();
      } catch (cause) {
        current.dispose();
        throw cause;
      }
      loop.current = current;
      audio.current?.pause();
      setPosition(current.position());
      setPlaying(true);
      setLoopMode("active");
    } catch {
      if (!request.signal.aborted) {
        // HTML audio still loops at the configured point on ended.
        setLoopMode("idle");
      }
    } finally {
      if (loopRequest.current === request) loopRequest.current = null;
    }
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
      onTimeUpdate={event => { if (!loop.current) { setPosition(Math.min(event.currentTarget.currentTime, duration)); prepareIfNearEnd(event.currentTarget); } }}
      onPlaying={event => prepareIfNearEnd(event.currentTarget)}
      onSeeked={event => prepareIfNearEnd(event.currentTarget)}
      onPlay={() => { if (!loop.current) setPlaying(true); }} onPause={() => { if (!loop.current) setPlaying(false); }}
      onError={() => {
        if (loop.current) return;
        loopRequest.current?.abort();
        loopRequest.current = null;
        setLoopMode("idle");
        if (!fallback && fallbackUrl && fallbackUrl !== mediaUrl) { setError(""); setFallback(true); }
        else setError(ja ? "試聴音源を再生できませんでした。" : "This preview could not be played.");
      }}
      onEnded={event => {
        if (loop.current) return;
        if (loopStart !== null && loopStart < event.currentTarget.duration) {
          event.currentTarget.currentTime = loopStart;
          play();
        } else setPlaying(false);
      }}
    />}
    <div className={styles.audioActions}>
      {onToggleLap3 && <button type="button" className={styles.audioToggle} aria-pressed={!!lap3}
        onClick={onToggleLap3}>Lap 3</button>}
      {loopStart !== null && <button type="button" className={styles.audioToggle} title={ja ? "ループ終点の3秒前へ移動" : "Jump to 3 seconds before the loop ends"}
        disabled={!ready} onClick={() => auditionLoop()}>{ja ? "ループ試聴" : "Preview loop"}</button>}
      {loopMode === "loading" && <span role="status" className={styles.loopInfo}>{ja ? "ループを準備中…" : "Preparing loop…"}</span>}
      {source && !fallback && (loopStart === null ? <span className={styles.loopInfo}>{ja ? "ループなし" : "No loop"}</span> :
        <button type="button" className={styles.loopInfo} title={ja ? "ループ開始へ移動" : "Jump to loop start"}
          disabled={!ready} onClick={() => seek(loopStart)}>
          {ja ? "ループ" : "Loop"} {elapsed(loopStart, true)} → {elapsed(duration, true)}
        </button>)}
      {tags && <span className={styles.audioTags} title={tags}>{tags}</span>}
    </div>
    <div className={styles.audioTransport}>
      <span aria-hidden="true" className={styles.meter} data-playing={playing}><i /><i /><i /><i /><i /></span>
      <button type="button" className={styles.playPause} aria-label={playing ? (ja ? "一時停止" : "Pause") : (ja ? "再生" : "Play")}
        disabled={!ready} onClick={togglePlayback} title={playing ? (ja ? "一時停止" : "Pause") : (ja ? "再生" : "Play")}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
          {playing ? <>
            <rect x="5" y="3" width="5" height="18" rx="1" />
            <rect x="14" y="3" width="5" height="18" rx="1" />
          </> : <path d="M6 4.2a1 1 0 0 1 1.5-.87l13 7.8a1 1 0 0 1 0 1.74l-13 7.8a1 1 0 0 1-1.5-.87Z" />}
        </svg>
      </button>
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
