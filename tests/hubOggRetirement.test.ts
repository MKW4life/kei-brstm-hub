import assert from "node:assert/strict";
import test from "node:test";
import { createDirectHubOggUrl, withHubLoopType } from "../lib/hubOgg.ts";
import { withIndexedAudioReferences } from "../lib/r2Audit.ts";

const brstm = "https://files.test/brstm-files/track.brstm";
const ogg = "https://files.test/music-ogg/v1/track.ogg";
const metadata = { url: ogg, loopStart: 0, sampleRate: 44100, samples: 400000, channels: 2, oggBytes: 50000 };
const track = { loop_type: "loop", brstm_url: brstm, brstm_lap3_url: "https://files.test/brstm-files/other.brstm" };

test("the track category uses the normal variant's zero loop point, including direct uploads", () => {
  assert.equal(withHubLoopType({ [brstm]: metadata }, track).loop_type, "no");
  assert.equal(withHubLoopType({ [brstm]: { ...metadata, loopStart: 120 } }, track), track);
  assert.equal(withHubLoopType({ [track.brstm_lap3_url]: metadata }, track), track);
  const direct = { ...track, brstm_url: createDirectHubOggUrl(ogg, metadata, metadata.oggBytes) };
  assert.equal(withHubLoopType({}, direct).loop_type, "no");
});

test("the audit counts the indexed replacement without reporting a retired original as missing", () => {
  const references = [{ url: brstm, label: "Track" }];
  assert.deepEqual(withIndexedAudioReferences(references, { [brstm]: { ...metadata, originalRemoved: true } }),
    [{ url: ogg, label: "Track · OGG" }]);
  assert.deepEqual(withIndexedAudioReferences(references, { [brstm]: { ...metadata, previewOnly: true } }),
    [...references, { url: ogg, label: "Track · OGG" }]);
});
