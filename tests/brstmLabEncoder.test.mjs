import test from "node:test";
import assert from "node:assert/strict";
import { encodeBrstm } from "../public/brstm-lab/encoder.mjs";
import { validateBrstm } from "../lib/packFiles.ts";

function tone(samples, frequency) {
  return Float32Array.from({ length: samples }, (_, i) => 0.4 * Math.sin(2 * Math.PI * frequency * i / 32000));
}

test("browser writer produces interleaved stereo BRSTM with an exact non-aligned loop", () => {
  const samples = 15291;
  const loop = 1234;
  const bytes = encodeBrstm([tone(samples, 440), tone(samples, 660)], 32000, loop);
  validateBrstm(bytes);
  const view = new DataView(bytes.buffer);
  const head = view.getUint32(16);
  const stream = head + 8 + view.getUint32(head + 12);
  assert.equal(view.getUint8(stream), 2);
  assert.equal(view.getUint8(stream + 1), 1);
  assert.equal(view.getUint8(stream + 2), 2);
  assert.equal(view.getUint16(stream + 4), 32000);
  assert.equal(view.getUint32(stream + 8), loop);
  assert.equal(view.getUint32(stream + 12), samples);
  assert.equal(view.getUint32(stream + 16), view.getUint32(32) + 0x20);
  assert.equal(view.getUint32(stream + 20), 2);
  const history = view.getUint32(24) + 8;
  assert.equal(view.getInt16(history), 0);
  assert.notEqual(view.getInt16(history + 8), 0);
});

test("no-loop audio is saved without setting the loop flag, and invalid positions fail", () => {
  const source = tone(97, 220);
  const bytes = encodeBrstm([source], 32000, null);
  validateBrstm(bytes);
  assert.equal(bytes[0x61], 0);
  assert.throws(() => encodeBrstm([source], 32000, source.length));
});
