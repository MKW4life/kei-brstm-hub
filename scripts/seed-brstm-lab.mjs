// Use the existing Hub environment and pass five published track IDs.
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getR2Config } from "../lib/r2Server.ts";
import { labIndexKey, labAudioKey, openLabObject, sealLabObject } from "../lib/brstmLabStorage.ts";
import { validateBrstm } from "../lib/packFiles.ts";

const ids = process.argv.slice(2).map(Number);
if (ids.length !== 5 || new Set(ids).size !== 5 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
  throw new Error("Supply five distinct published track IDs.");
}

const { client, bucketName, publicBaseUrl } = getR2Config();
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
const revision = randomUUID();
const assets = [];
const tracks = [];

function run(command, args, input) {
  const result = spawnSync(command, args, { input, maxBuffer: 96_000_000, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + " failed: " + String(result.stderr).slice(0, 200));
  return result.stdout;
}

function inspect(bytes) {
  validateBrstm(bytes);
  const head = bytes.readUInt32BE(16);
  const info = head + 8 + bytes.readUInt32BE(head + 12);
  const end = head + bytes.readUInt32BE(head + 4);
  if (info < head + 8 || info + 16 > end) throw new Error("Invalid BRSTM stream metadata");
  const sampleRate = bytes.readUInt16BE(info + 4);
  const channels = bytes[info + 2];
  const samples = bytes.readUInt32BE(info + 12);
  const loopStart = bytes[info + 1] === 0 ? null : bytes.readUInt32BE(info + 8);
  if (!sampleRate || !channels || !samples || (loopStart !== null && loopStart >= samples)) {
    throw new Error("Invalid BRSTM loop or audio metadata");
  }
  return { sampleRate, channels, samples, loopStart };
}

function inspectOgg(bytes) {
  const dir = mkdtempSync(join(tmpdir(), "brstm-lab-"));
  const path = join(dir, "sample.ogg");
  try {
    writeFileSync(path, bytes, { flag: "wx" });
    return JSON.parse(run("ffprobe", ["-v", "error", "-show_entries",
      "stream=codec_name,sample_rate,channels", "-of", "json", path])).streams[0];
  } finally {
    try { unlinkSync(path); } finally { rmdirSync(dir); }
  }
}

async function uploaded(key, bytes, ifNoneMatch) {
  const sealed = sealLabObject(key, bytes);
  await client.send(new PutObjectCommand({
    Bucket: bucketName, Key: key, Body: sealed, ContentType: "application/octet-stream",
    CacheControl: "private, no-store", IfNoneMatch: ifNoneMatch,
  }));
  const object = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
  if (!object.Body || !bytes.equals(openLabObject(key, await object.Body.transformToByteArray()))) {
    throw new Error("Uploaded bytes did not verify");
  }
}

const { data, error } = await supabase.from("tracks")
  .select("id,title,brstm_url,brstm_lap3_url,preview_url,preview_lap3_url")
  .eq("is_published", true).in("id", ids);
if (error || data?.length !== ids.length) throw new Error("Could not resolve the five published tracks.");

for (const id of ids) {
  const track = data.find(row => row.id === id);
  const versions = [];
  for (const [variant, url, previewUrl] of [
    ["normal", track.brstm_url, track.preview_url],
    ["lap3", track.brstm_lap3_url, track.preview_lap3_url],
  ]) {
    if (!url && variant === "lap3") continue;
    if (!url?.startsWith(publicBaseUrl + "/brstm-files/")) throw new Error("Unexpected BRSTM storage URL");
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Track ${id}: BRSTM download failed with HTTP ${response.status}`);
    const input = Buffer.from(await response.arrayBuffer());
    const info = inspect(input);
    const ogg = run("ffmpeg", ["-v", "error", "-f", "brstm", "-i", "pipe:0", "-map", "0:a:0",
      "-map_metadata", "-1", "-c:a", "libvorbis", "-q:a", "6", "-f", "ogg", "pipe:1"], input);
    const audio = inspectOgg(ogg);
    const decoded = run("ffmpeg", ["-v", "error", "-i", "pipe:0", "-f", "s16le", "pipe:1"], ogg);
    if (audio.codec_name !== "vorbis" || Number(audio.sample_rate) !== info.sampleRate ||
        audio.channels !== info.channels || decoded.byteLength !== info.samples * info.channels * 2 ||
        ogg.byteLength > 4_000_000) {
      throw new Error(`Track ${id} ${variant}: ${decoded.byteLength / info.channels / 2}/${info.samples} samples, ${ogg.byteLength} OGG bytes.`);
    }
    let previewBytes = null;
    if (previewUrl?.startsWith(publicBaseUrl + "/previews/")) {
      const response = await fetch(previewUrl, { method: "HEAD", signal: AbortSignal.timeout(15000) });
      const length = response.headers.get("content-length");
      if (response.ok && length !== null) previewBytes = Number(length);
    }
    const itemId = `${id}-${variant}`;
    versions.push({ id: itemId, variant, originalBytes: input.length, previewBytes, oggBytes: ogg.length, ...info });
    assets.push({ key: labAudioKey(revision, itemId), bytes: ogg });
    console.log(`${track.title} (${variant}): ${input.length} B BRSTM → ${ogg.length} B OGG, ${info.samples} samples, loop ${info.loopStart ?? "off"}`);
  }
  tracks.push({ id, title: track.title, versions });
}

// Advertise this revision only after every audio object has been written and verified.
for (const asset of assets) await uploaded(asset.key, asset.bytes, "*");
await uploaded(labIndexKey, Buffer.from(JSON.stringify({ revision, tracks })));
console.log(JSON.stringify({ tracks: tracks.length, audioObjects: assets.length }));
