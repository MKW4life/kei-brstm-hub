"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { assignmentKey, battleGroups, optionGroups, raceGroups, type Slot } from "@/lib/packSlots";
import { getLabResource, labAudioEndpoint, saveLabBlob } from "@/lib/brstmLabClient";
import { convertLabOgg } from "@/lib/brstmLabConvert";
import { planLabPack, type LabAssignment } from "@/lib/brstmLabPack";
import { extraSceneGroups, labPackGroups } from "@/lib/brstmLabSlots";
import type { LabAudio, LabTrack } from "@/lib/brstmLabTypes";
import { createStoredZip } from "@/lib/simpleZip";
import LabPreview from "./LabPreview";
import { useLabTrackFilters } from "./LabTrackFilters";
import styles from "./lab.module.css";

const packSections = [
  { title: "レースコース", groups: raceGroups, grid: styles.raceSlots },
  { title: "バトル", groups: battleGroups, grid: styles.battleSlots },
  { title: "オプション", groups: optionGroups, grid: styles.optionSlots },
  { title: "その他のBGM・ファンファーレ", groups: extraSceneGroups, grid: styles.optionSlots, showNames: true },
];

const draftKey = "kei-brstm-lab-pack-draft-v1";
const audioDragType = "application/x-kei-lab-audio";
const audioLabel = (audio: LabAudio) => audio.variant === "normal" ? "通常版" : "Lap 3";

function restoreDraft(tracks: LabTrack[], file?: string): Record<string, LabAssignment> {
  try {
    const raw = file ?? localStorage.getItem(draftKey);
    if (raw === null) return {};
    const draft = JSON.parse(raw) as { assignments?: Record<string, LabAssignment> } | null;
    if (!draft?.assignments || Array.isArray(draft.assignments) || typeof draft.assignments !== "object") throw new Error("Invalid draft");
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
  } catch (error) {
    if (file !== undefined) throw error;
    return {};
  }
}

export default function LabPackCreator({ tracks, revision, active, onBusyChange }: {
  tracks: LabTrack[];
  revision: string;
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
  const [previewId, setPreviewId] = useState("");
  const draftInput = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  if (!active && previewId) setPreviewId("");

  const { filtered, controls } = useLabTrackFilters(tracks);
  const sources = tracks.flatMap(track => track.versions.map(audio => ({ track, audio })));
  const filteredSources = filtered.flatMap(track => track.versions.map(audio => ({ track, audio })));
  const sourceMap = new Map(sources.map(source => [source.audio.id, source]));
  const normalSources = filteredSources.filter(item => item.audio.variant === "normal");
  const preview = active ? sourceMap.get(previewId) : undefined;
  const auditionTracks = preview && !filtered.includes(preview.track) ? [preview.track, ...filtered] : filtered;
  const otherVersion = preview?.track.versions.find(audio => audio.variant !== preview.audio.variant);
  const plan = planLabPack(assignments, sources.map(item => item.audio));
  const sections = packSections.map(section => ({
    ...section,
    groups: section.groups.map(group => ({
      ...group,
      slots: group.slots.filter(slot => !assignedOnly || assignments[assignmentKey(slot)]?.normal),
    })).filter(group => group.slots.length),
  })).filter(section => section.groups.length);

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

  async function importDraft(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > 1_048_576) throw new Error("Draft too large");
      setAssignments(restoreDraft(tracks, await file.text()));
      setError("");
      setMessage("作業ファイルを読み込みました。");
    } catch {
      setMessage("");
      setError("作業ファイルを読み込めませんでした。");
    }
  }

  function chooseNormal(slot: Slot, id: string) {
    const track = sourceMap.get(id)?.track;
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
      {slot.supportsLap3 && renderSlotPicker(slot, "Lap 3", set?.lap3 ?? "", !set?.normal || building, filteredSources, id => {
        setAssignments(current => ({ ...current, [key]: { ...current[key], lap3: id } }));
        setMessage("");
        setError("");
      })}
    </div>;
  }

  function renderSlotPicker(slot: Slot, label: "通常版" | "Lap 3", value: string, disabled: boolean,
    options: typeof sources, onChange: (id: string) => void) {
    const current = sourceMap.get(value);
    const choices = current && !options.some(item => item.audio.id === value) ? [current, ...options] : options;
    return <div className={styles.slotPicker} onDragOver={event => {
      if (!disabled && event.dataTransfer.types.includes(audioDragType)) event.preventDefault();
    }} onDrop={event => {
      if (disabled || !event.dataTransfer.types.includes(audioDragType)) return;
      event.preventDefault();
      const source = sourceMap.get(event.dataTransfer.getData(audioDragType));
      if (source && (label === "Lap 3" || source.audio.variant === "normal")) onChange(source.audio.id);
    }}>
      <select aria-label={`${slot.ja}の${label}`} value={value} disabled={disabled}
        aria-invalid={label === "Lap 3" && !!assignments[assignmentKey(slot)]?.normal && !value}
        onChange={event => onChange(event.target.value)}>
        <option value="">{label === "Lap 3" ? "Lap 3" : "未設定"}</option>
        {choices.map(({ track, audio }) => <option key={audio.id} value={audio.id}>
          {track.title}{label === "Lap 3" && audio.variant === "lap3" ? " · Lap 3" : ""}
        </option>)}
      </select>
      <button type="button" className={styles.slotPlay} disabled={!value}
        aria-label={`${slot.ja}の${label}を試聴`} onClick={() => setPreviewId(value)}>▶</button>
    </div>;
  }

  return <div className={styles.packWorkspace}>
    <section className={styles.packDock} aria-label="パック作成の操作">
      <div className={styles.actions}>
        <button type="button" className={`secondaryButton ${styles.saveDraft}`} onClick={saveDraft}>作業を保存</button>
        <button type="button" className={styles.linkButton} disabled={building}
          onClick={() => saveLabBlob(new Blob([JSON.stringify({ assignments }, null, 2)], { type: "application/json" }), "Kei_BRSTM_Test_Pack_Draft.json")}>
          作業ファイルを書き出す
        </button>
        <button type="button" className={styles.linkButton} disabled={building} onClick={() => draftInput.current?.click()}>読み込む</button>
        <button type="button" className={styles.linkButton} disabled={building || !plan.assigned} onClick={() => {
          if (!window.confirm("現在の割り当てをすべてクリアしますか？")) return;
          setAssignments({});
          setMessage("");
          setError("");
        }}>割り当てをクリア</button>
        <input ref={draftInput} type="file" accept=".json,application/json" hidden onChange={event => void importDraft(event)} />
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
        <label><span className={styles.auditionLabel}>試聴する曲
          {preview && <span className={styles.trackDrag} draggable title="曲を収録先へドラッグして割り当て"
            onDragStart={event => {
              event.dataTransfer.setData(audioDragType, preview.audio.id);
              event.dataTransfer.effectAllowed = "copy";
            }}>⠿</span>}
        </span><select aria-label="試聴する曲" value={preview?.track.id ?? ""} onChange={event => {
          const track = tracks.find(item => String(item.id) === event.target.value);
          setPreviewId(track?.versions.find(audio => audio.variant === "normal")?.id ?? track?.versions[0]?.id ?? "");
        }}>
          <option value="">曲を選択</option>
          {auditionTracks.map(track => <option key={track.id} value={track.id}>{track.title}</option>)}
        </select></label>
        {preview && <LabPreview revision={revision} track={preview.track} source={preview.audio}
          onToggleLap3={otherVersion ? () => setPreviewId(otherVersion.id) : undefined} compact />}
      </div>
    </section>
    <div className={`${styles.detail} ${styles.packOverview}`}>
      <div className={styles.packToolbar}>
        <h2>収録先</h2>
        <label className={styles.assignedToggle}><input type="checkbox" checked={assignedOnly}
          onChange={event => setAssignedOnly(event.target.checked)} /> 割り当て済みだけ</label>
      </div>
      {controls}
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
