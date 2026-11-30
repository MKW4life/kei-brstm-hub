import { assignmentKey } from "./packSlots.ts";
import { labPackGroups } from "./brstmLabSlots.ts";
import { lap3OutputName } from "./packFiles.ts";
import type { LabAudio } from "./brstmLabTypes";

export type LabAssignment = { normal: string; lap3?: string };
export type LabPackJob = { name: string; audio: LabAudio };

export function planLabPack(assignments: Record<string, LabAssignment>, versions: LabAudio[]) {
  const audio = new Map(versions.map(item => [item.id, item]));
  const seen = new Set<string>();
  const jobs: LabPackJob[] = [];
  const missing: string[] = [];
  for (const { slots } of labPackGroups) {
    for (const slot of slots) {
      const key = assignmentKey(slot);
      const assignment = assignments[key];
      if (!assignment?.normal || seen.has(key)) continue;
      seen.add(key);
      const normal = audio.get(assignment.normal);
      const final = assignment.lap3 ? audio.get(assignment.lap3) : undefined;
      if (!normal || normal.variant !== "normal" || (slot.supportsLap3 && !final)) {
        missing.push(slot.ja);
        continue;
      }
      jobs.push({ name: slot.outputNormal + ".brstm", audio: normal });
      if (slot.supportsLap3 && final) jobs.push({ name: lap3OutputName(slot.outputNormal) + ".brstm", audio: final });
    }
  }
  return { jobs, missing, assigned: seen.size };
}
