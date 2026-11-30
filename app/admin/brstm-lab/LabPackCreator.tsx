"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { assignmentKey, battleGroups, optionGroups, raceGroups, type Slot } from "@/lib/packSlots";
import { getLabResource, labAudioEndpoint, saveLabBlob } from "@/lib/brstmLabClient";
import { convertLabOgg } from "@/lib/brstmLabConvert";
import { planLabPack, type LabAssignment } from "@/lib/brstmLabPack";
import { extraSceneGroups, labPackGroups } from "@/lib/brstmLabSlots";
import type { LabAudio, LabTrack } from "@/lib/brstmLabTypes";
import { createStoredZip } from "@/lib/simpleZip";
import LabAudioPlayer from "./LabAudioPlayer";
import styles from "./lab.module.css";

const packSections = [
  { title: "レースコース", groups: raceGroups, grid: styles.raceSlots },
  { title: "バトル", groups: battleGroups, grid: styles.battleSlots },
  { title: "オプション", groups: optionGroups, grid: styles.optionSlots },
  { title: "その他のBGM・ファンファーレ", groups: extraSceneGroups, grid: styles.optionSlots, showNames: true },
];

const draftKey = "kei-brstm-lab-pack-draft-v1";
type Preview = { audio: LabAudio; title: string };
type LoadedPreview = { selection: Preview; url?: string; error?: string };
const audioLabel = (audio: LabAudio) => audio.variant === "normal" ? "通常版" : "Lap 3";

function restoreDraft(tracks: LabTrack[]): Record<string, LabAssignment> {
  try {
    const raw = localStorage.getItem(draftKey);
    if (!raw) return {};
    const draft = JSON.parse(raw) as { assignments?: Record<string, LabAssignment> } | null;
    const available = new Map(tracks.flatMap(track => track.versions.map(audio => [audio.id, audio] as const)));
    const restored: Record<string, LabAssignment> = {};
    for (const slot of labPackGroups.flatMap(group => group.slots)) {
      const key = assignmentKey(slot);
      const entry = draft?.assignments?.[key];
      if (!entry || available.get(entry.normal)?.variant !== "normal") continue;
      const lap3 = slot.supportsLap3 && entry.lap3 && available.has(entry.lap3) ? entry.lap3 : undefined;
      restored[key] = { normal: entry.normal, lap3 };
    }
    return restored;
  } catch {
    return {};
  }
}

export default function LabPackCreator({ tracks, active, onBusyChange }: {
  tracks: LabTrack[];
  active: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [assignments, setAssignments] = useState(() => restoreDraft(tracks));
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadedPreview, setLoadedPreview] = useState<LoadedPreview | null>(null);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  if (!active && preview) {
    setPreview(null);
    setLoadedPreview(null);
  }

  useEffect(() => {
    if (!preview) return;
    const controller = new AbortController();
    let url = "";
    void (async () => {
      try {
        const response = await getLabResource(labAudioEndpoint(preview.audio), controller.signal);
        if (controller.signal.aborted) return;
        if (!response || response.status === 401) { router.replace("/admin/login"); return; }
        if (!response.ok) throw new Error("Audio unavailable");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setLoadedPreview({ selection: preview, url });
      } catch {
        if (!controller.signal.aborted) setLoadedPreview({ selection: preview, error: "試聴音源を読み込めませんでした。" });
      }
    })();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [preview, router]);

  const sources = tracks.flatMap(track => track.versions.map(audio => ({ track, audio })));
  const sourceMap = new Map(sources.map(source => [source.audio.id, source]));
  const normalSources = sources.filter(item => item.audio.variant === "normal");
  const previewResult = loadedPreview?.selection === preview ? loadedPreview : null;
  const plan = planLabPack(assignments, sources.map(item => item.audio));
  const sections = packSections.map(section => ({
    ...section,
    groups: section.groups.map(group => ({
      ...group,
      slots: group.slots.filter(slot => !assignedOnly || assignments[assignmentKey(slot)]?.normal),
    })).filter(group => group.slots.length),
  })).filter(section => section.groups.length);

  function audition(id: string) {
    const selected = sourceMap.get(id);
    setPreview(selected ? { audio: selected.audio, title: `${selected.track.title} · ${audioLabel(selected.audio)}` } : null);
    setLoadedPreview(null);
  }

  function saveDraft() {
    try {
      localStorage.setItem(draftKey, JSON.stringify({ assignments }));
      setMessage("このブラウザに作業を保存しました。");
      setError("");
    } catch {
      setMessage("");
      setError("このブラウザに作業を保存できませんでした。");
    }
  }

  function chooseNormal(slot: Slot, id: string) {
    const track = normalSources.find(item => item.audio.id === id)?.track;
    const lap3 = track?.versions.find(audio => audio.variant === "lap3");
    const key = assignmentKey(slot);
    setAssignments(current => ({ ...current, [key]: { normal: id, lap3: slot.supportsLap3 ? lap3?.id : undefined } }));
    setMessage("");
    setError("");
  }

  async function download() {
    if (job.current || !plan.jobs.length || plan.missing.length) return;
    const controller = new AbortController();
    job.current = controller;
    setBuilding(true);
    onBusyChange(true);
    setMessage("");
    setError("");
    const queue = new Map(plan.jobs.map(item => [item.audio.id, item.audio]));
    const converted = new Map<string, ArrayBuffer>();
    try {
      for (const [id, source] of queue) {
        const track = sourceMap.get(id)?.track;
        const label = `${track?.title ?? id} · ${audioLabel(source)}`;
        setProgress({ done: converted.size, total: queue.size, label: `取得中 · ${label}` });
        const response = await getLabResource(labAudioEndpoint(source), controller.signal);
        if (!response || response.status === 401) { router.replace("/admin/login"); return; }
        if (!response.ok) throw new Error(`${label}のOGGを取得できませんでした。`);
        setProgress({ done: converted.size, total: queue.size, label: `変換中 · ${label}` });
        const bytes = await convertLabOgg(await response.arrayBuffer(), source,
          fraction => setProgress({ done: converted.size + fraction, total: queue.size, label: `変換中 · ${label}` }), controller.signal);
        converted.set(id, bytes);
      }
      controller.signal.throwIfAborted();
      const zip = createStoredZip(plan.jobs.map(item => ({ name: item.name, data: converted.get(item.audio.id)! })));
      saveLabBlob(zip, "Kei_BRSTM_Test_Pack.zip");
      setMessage(`ZIPのダウンロードを開始しました（${plan.jobs.length}ファイル）`);
    } catch (cause) {
      if (controller.signal.aborted) setMessage("パック作成を中止しました。");
      else setError(cause instanceof Error ? cause.message : "パックを作成できませんでした。");
    } finally {
      job.current = null;
      setBuilding(false);
      onBusyChange(false);
      setProgress(null);
    }
  }

  function renderSlot(slot: Slot, showName?: boolean) {
    const key = assignmentKey(slot);
    const set = assignments[key];
    return <div className={styles.packSlot} data-assigned={!!set?.normal} key={slot.id}>
      <div className={styles.packSlotName}>
        <strong>{slot.ja}</strong>
        {slot.icon && <Image src={slot.icon} width={26} height={26} alt="" unoptimized />}
      </div>
      {slot.assignmentKey && <small>ルイージ・マリオ共通</small>}
      {showName && <code className={styles.packSlotFile}>{slot.outputNormal}.brstm</code>}
      {renderSlotPicker(slot, "通常版", set?.normal ?? "", building, normalSources, id => chooseNormal(slot, id))}
      {slot.supportsLap3 && renderSlotPicker(slot, "Lap 3", set?.lap3 ?? "", !set?.normal || building, sources, id => {
        setAssignments(current => ({ ...current, [key]: { ...current[key], lap3: id } }));
        setMessage("");
        setError("");
      })}
    </div>;
  }

  function renderSlotPicker(slot: Slot, label: "通常版" | "Lap 3", value: string, disabled: boolean,
    options: typeof sources, onChange: (id: string) => void) {
    return <div className={styles.slotPicker}>
      <label>{label}<select aria-label={`${slot.ja}の${label}`} value={value} disabled={disabled}
        aria-invalid={label === "Lap 3" && !!assignments[assignmentKey(slot)]?.normal && !value}
        onChange={event => onChange(event.target.value)}>
        <option value="">未設定</option>
        {options.map(({ track, audio }) => <option key={audio.id} value={audio.id}>
          {label === "通常版" ? track.title : `${track.title} · ${audioLabel(audio)}`}
        </option>)}
      </select></label>
      <button type="button" className={styles.slotPlay} disabled={!value}
        aria-label={`${slot.ja}の${label}を試聴`} onClick={() => audition(value)}>▶</button>
    </div>;
  }

  return <div className={styles.packWorkspace}>
    <section className={styles.packDock} aria-label="パック作成の操作">
      <div className={styles.actions}>
        <button type="button" className={`secondaryButton ${styles.saveDraft}`} onClick={saveDraft}>作業を保存</button>
        <button type="button" className={styles.convert} disabled={building || !plan.jobs.length || !!plan.missing.length}
          onClick={() => void download()}>
          <span aria-hidden="true" className={building ? styles.ring : styles.convertIcon}>{building ? "" : "↓"}</span>
          {building ? "パック作成中…" : "ZIPを作成して保存"}
        </button>
        {building && <button type="button" className="secondaryButton" onClick={() => job.current?.abort()}>中止</button>}
      </div>
      {progress && <>
        <progress className={styles.progress} value={progress.done} max={progress.total} aria-label="パック作成の進捗" />
        <p className={styles.packHint} role="status">{progress.label}</p>
      </>}
      {message && <p role="status">{message}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {plan.missing.length > 0 && <p className={styles.packHint} role="status">Lap 3を選択してください（{plan.missing.length}枠）</p>}
      <div className={styles.packAudition}>
        <label>試聴する曲<select aria-label="試聴する曲" value={preview?.audio.id ?? ""} onChange={event => audition(event.target.value)}>
          <option value="">曲を選択</option>
          {sources.map(({ track, audio }) => <option key={audio.id} value={audio.id}>{track.title} · {audioLabel(audio)}</option>)}
        </select></label>
        {preview && (previewResult?.error
          ? <p className={styles.error} role="alert">{previewResult.error} <button className={styles.linkButton} type="button"
            onClick={() => audition(preview.audio.id)}>再試行</button></p>
          : previewResult?.url
            ? <LabAudioPlayer key={previewResult.url} url={previewResult.url} source={preview.audio} title={preview.title} compact />
            : <p className={styles.packHint} role="status">OGGを読み込み中…</p>)}
      </div>
    </section>
    <div className={`${styles.detail} ${styles.packOverview}`}>
      <div className={styles.packToolbar}>
        <h2>収録先</h2>
        <label className={styles.assignedToggle}><input type="checkbox" checked={assignedOnly}
          onChange={event => setAssignedOnly(event.target.checked)} /> 割り当て済みだけ</label>
      </div>
      {sections.map(section => <section className={styles.packSection} key={section.title}>
        <h3>{section.title}</h3>
        {section.groups.map(group => <div className={styles.packGroup} key={group.id}>
          <h4 className={styles.packGroupHeading}>
            {group.icon && <Image src={group.icon} width={34} height={34} alt="" unoptimized />}
            {group.toolIcon && <span aria-hidden="true">🔧</span>}
            {group.ja}
          </h4>
          <div className={`${styles.packSlots} ${section.grid}`}>
            {group.slots.map(slot => renderSlot(slot, section.showNames))}
          </div>
        </div>)}
      </section>)}
      {!sections.length && <p className={styles.packHint} role="status">割り当て済みの曲はありません。</p>}
    </div>
  </div>;
}
