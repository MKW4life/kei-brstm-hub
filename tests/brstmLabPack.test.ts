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
