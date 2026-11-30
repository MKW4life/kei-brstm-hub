"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { assignmentKey, battleGroups, optionGroups, raceGroups, type Slot } from "@/lib/packSlots";
import { getLabResource, labAudioEndpoint, saveLabBlob } from "@/lib/brstmLabClient";
import { convertLabOgg } from "@/lib/brstmLabConvert";
import { planLabPack, type LabAssignment } from "@/lib/brstmLabPack";
import { extraSceneGroups } from "@/lib/brstmLabSlots";
import type { LabTrack } from "@/lib/brstmLabTypes";
import { createStoredZip } from "@/lib/simpleZip";
import styles from "./lab.module.css";

const packSections = [
  { title: "レースコース", groups: raceGroups, grid: styles.raceSlots },
  { title: "バトル", groups: battleGroups, grid: styles.battleSlots },
  { title: "オプション", groups: optionGroups, grid: styles.optionSlots },
  { title: "その他のBGM・ファンファーレ", groups: extraSceneGroups, grid: styles.optionSlots, showNames: true },
];

export default function LabPackCreator({ tracks, onBusyChange }: {
  tracks: LabTrack[];
  onBusyChange: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [assignments, setAssignments] = useState<Record<string, LabAssignment>>({});
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  const sources = tracks.flatMap(track => track.versions.map(audio => ({ track, audio })));
  const normalSources = sources.filter(item => item.audio.variant === "normal");
  const plan = planLabPack(assignments, sources.map(item => item.audio));
  const sections = packSections.map(section => ({
    ...section,
    groups: section.groups.map(group => ({
      ...group,
      slots: group.slots.filter(slot => !assignedOnly || assignments[assignmentKey(slot)]?.normal),
    })).filter(group => group.slots.length),
  })).filter(section => section.groups.length);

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
        const track = sources.find(item => item.audio.id === id)?.track;
        const label = `${track?.title ?? id} · ${source.variant === "normal" ? "通常版" : "Lap 3"}`;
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
      <label>通常版<select aria-label={`${slot.ja}の通常版`} value={set?.normal ?? ""} disabled={building}
        onChange={event => chooseNormal(slot, event.target.value)}>
        <option value="">未設定</option>
        {normalSources.map(({ track, audio }) => <option key={audio.id} value={audio.id}>{track.title}</option>)}
      </select></label>
      {slot.supportsLap3 && <label>Lap 3<select aria-label={`${slot.ja}のLap 3`} value={set?.lap3 ?? ""}
        disabled={!set?.normal || building} onChange={event => {
          setAssignments(current => ({ ...current, [key]: { ...current[key], lap3: event.target.value } }));
          setMessage("");
          setError("");
        }}>
        <option value="">未設定</option>
        {sources.map(({ track, audio }) => <option key={audio.id} value={audio.id}>
          {track.title} · {audio.variant === "normal" ? "通常版" : "Lap 3"}
        </option>)}
      </select></label>}
    </div>;
  }

  return <div className={styles.packWorkspace}>
    <aside className={`${styles.detail} ${styles.packSummary}`}>
      <h2>パックの内容</h2>
      <p className={styles.packHint}>{plan.assigned}枠 · {plan.jobs.length}ファイル</p>
      {plan.jobs.length > 0 && <ul className={styles.packFileList}>{plan.jobs.map(item => <li key={item.name}>{item.name}</li>)}</ul>}
      {plan.missing.length > 0 && <p className={styles.error} role="status">音源が未設定の枠: {plan.missing.join("、")}</p>}
      <div className={styles.actions}>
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
    </aside>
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
