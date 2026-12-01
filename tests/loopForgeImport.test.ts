import test from "node:test";
import assert from "node:assert/strict";
import { parseLoopForgeMetadata, pairLoopForgeFiles, checkLoopForgeOggHeader } from "../lib/loopForgeImport.ts";
import { createDirectHubOggUrl, getDirectHubOggSource, getHubOggSource } from "../lib/hubOgg.ts";

const metadata = {
  format: "kei-brstm-hub", version: 1, variant: "normal", title: "曲 __ Track",
  category: "コースBGM", codec: "vorbis", sample_rate: 44100, channels: 2, samples: 44000,
  playback_loop_enabled: true, loop_start_sample: 1024, loop_end_sample_exclusive: 44000,
  full_length_loop: false,
};
const ogg = (name: string) => new File(["example"], name);
const json = (name: string, value: unknown) => new File([JSON.stringify(value)], name);

test("matches exact normal and Lap 3 filenames, including Unicode and case", async () => {
  const normal = ogg("曲 __ Track.OGG");
  const lap3 = ogg("曲 __ Track lap3.ogg");
  const pairs = await pairLoopForgeFiles([
    normal, lap3,
    json("曲 __ track.metadata.json", metadata),
    json("曲 __ Track lap3.metadata.json", { ...metadata, variant: "lap3" }),
    ogg("legacy.ogg"),
  ]);
  assert.equal(pairs.size, 2);
  assert.equal(pairs.get(normal)?.variant, "normal");
  assert.equal(pairs.get(lap3)?.variant, "lap3");
});

test("rejects invalid, missing and ambiguous metadata before assigning audio roles", async () => {
  const sidecar = json("track.metadata.json", metadata);
  await assert.rejects(pairLoopForgeFiles([sidecar]), /OGG/);
  await assert.rejects(pairLoopForgeFiles([ogg("track.ogg"), ogg("TRACK.OGG"), sidecar]), /複数/);
  await assert.rejects(pairLoopForgeFiles([ogg("track.ogg"), sidecar, json("track.json", metadata)]), /複数/);
  for (const invalid of [
    { loop_end_sample_exclusive: 42000 },
    { loop_start_sample: 44000 },
    { playback_loop_enabled: false },
    { channels: 3 },
    { codec: "mp3" },
    { sample_rate: 96000 },
    { variant: "extra" },
  ]) assert.throws(() => parseLoopForgeMetadata({ ...metadata, ...invalid }));
});

test("retains LoopForge loop and Ogg codec information without an index lookup", () => {
  const { stream } = parseLoopForgeMetadata({ ...metadata, codec: "opus" });
  const oggUrl = "https://audio.example/previews/test.ogg";
  const ref = createDirectHubOggUrl(oggUrl, stream, 32406);
  const expected = { ...stream, url: oggUrl, oggBytes: 32406 };
  assert.deepEqual(getDirectHubOggSource(ref), expected);
  assert.deepEqual(getHubOggSource({}, ref), expected);
  assert.equal(getDirectHubOggSource(oggUrl), undefined);
  assert.equal(getDirectHubOggSource(ref.replace("32406", "0")), undefined);
  assert.equal(getDirectHubOggSource(ref.replace("https:", "javascript:")), undefined);
  const legacy = "https://audio.example/brstm-files/legacy.brstm";
  assert.equal(getHubOggSource({ [legacy]: expected }, legacy), expected);
});

test("checks source headers for the selected codec, rate, and channel count", () => {
  const bytes = new Uint8Array(64);
  bytes.set(new TextEncoder().encode("OggS"), 0);
  bytes[26] = 1;
  bytes[27] = 30;
  bytes.set(new TextEncoder().encode("\x01vorbis"), 28);
  bytes[39] = 2;
  new DataView(bytes.buffer).setUint32(40, 44100, true);
  const { stream } = parseLoopForgeMetadata(metadata);
  assert.doesNotThrow(() => checkLoopForgeOggHeader(bytes, stream));
  assert.throws(() => checkLoopForgeOggHeader(bytes, { ...stream, channels: 1 }));
  assert.throws(() => checkLoopForgeOggHeader(bytes, { ...stream, codec: "opus" }));
});
