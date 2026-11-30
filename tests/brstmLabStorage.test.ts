import test from "node:test";
import assert from "node:assert/strict";
import { openLabObject, sealLabObject } from "../lib/brstmLabStorage.ts";

test("lab audio is authenticated and bound to its storage key", () => {
  const old = process.env.R2_SECRET_ACCESS_KEY;
  process.env.R2_SECRET_ACCESS_KEY = "test-only";
  try {
    const key = "__admin__/brstm-lab/lab-id/track-normal.ogg.enc";
    const audio = Buffer.from("OggS test data");
    const sealed = sealLabObject(key, audio);
    assert.deepEqual(openLabObject(key, sealed), audio);
    assert.equal(sealed.includes(audio), false);
    assert.throws(() => openLabObject(key + "-other", sealed));
    sealed[sealed.length - 1] ^= 1;
    assert.throws(() => openLabObject(key, sealed));
  } finally {
    if (old === undefined) delete process.env.R2_SECRET_ACCESS_KEY;
    else process.env.R2_SECRET_ACCESS_KEY = old;
  }
});
