import test from "node:test";
import assert from "node:assert/strict";
import { planLabPack } from "../lib/brstmLabPack.ts";
import type { LabAudio } from "../lib/brstmLabTypes.ts";

const audio = (id: string, variant: LabAudio["variant"]): LabAudio => ({
  id, variant, originalBytes: 1, oggBytes: 1, previewBytes: null,
  sampleRate: 32000, channels: 2, samples: 128, loopStart: null,
});

test("lab packs use shared race and battle slot names and preserve independent final-lap choices", () => {
  const normal = audio("a-normal", "normal");
  const final = audio("b-lap3", "lap3");
  const assignments = {
    "shared-n-circuit32": { normal: normal.id, lap3: final.id },
    venice: { normal: normal.id, lap3: final.id },
    option: { normal: normal.id },
  };
  const plan = planLabPack(assignments, [normal, final]);
  assert.equal(plan.assigned, 3);
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.jobs.map(job => [job.name, job.audio.id]), [
    ["n_circuit32_n.brstm", normal.id],
    ["n_circuit32_f.brstm", final.id],
    ["n_venice_n.brstm", normal.id],
    ["n_venice_f.brstm", final.id],
    ["o_Option_32.brstm", normal.id],
  ]);
  assert.deepEqual(planLabPack({ venice: { normal: normal.id } }, [normal]).missing, ["アクアリゾート"]);
});

test("additional game scenes each export one BRSTM under its original filename", () => {
  const normal = audio("a-normal", "normal");
  const stems = [
    "o_Crs_In_Fan", "o_Crs_In_Fan_battle", "o_Start32_fan", "o_Start2_32_fan",
    "o_FanfareGP1_only32", "o_FanfareGP2_only32", "o_FanfareGPdame_only32",
    "o_FanfareTA1st_only32", "o_FanfareTA1st_32", "o_FanfareBTdraw_32",
    "o_FanfareMIlose_only32", "o_FanfareMIlose_32", "o_FanfareMIwin_only32", "o_FanfareMIwin_32",
    "o_hyousyou_winningrun", "o_hyousyou_normal", "o_hyousyou_lose", "o_hyousyou_cut",
    "o_Ending_PartA_32", "o_Crs_In_Fan_mission", "n_BossMI_32", "o_FanfareMIWinBoss_32", "strm_me",
  ];
  const assignments = Object.fromEntries(stems.map(stem => [stem, { normal: normal.id }]));
  const plan = planLabPack(assignments, [normal]);
  assert.equal(plan.assigned, stems.length);
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.jobs.map(job => job.name).sort(), stems.map(stem => stem + ".brstm").sort());
  assert.ok(plan.jobs.every(job => job.audio.id === normal.id));
});
