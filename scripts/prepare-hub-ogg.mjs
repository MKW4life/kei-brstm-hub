// Prepare public full-length audio from the current BRSTM catalog.
// This process only writes new OGG files and their catalog, and can be run again after interruption.
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getR2Config } from "../lib/r2Server.ts";
import { validateBrstm } from "../lib/packFiles.ts";
import { hubOggIndexKey as indexKey } from "../lib/hubOgg.ts";

const prefix = "music-ogg/v1/";
const ceiling = 8_950_000_000;
const { client, bucketName, publicBaseUrl } = getR2Config();
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

function run(program, args, input) {
  return new Promise((resolve, reject) => {
    const process = spawn(program, args, { windowsHide: true });
    const out = [];
    const errors = [];
    process.stdout.on("data", data => out.push(data));
    process.stderr.on("data", data => errors.push(data));
    process.on("error", reject);
    process.stdin.on("error", () => {});
    process.on("close", code => {
      if (code !== 0) reject(new Error(Buffer.concat(errors).toString().trim() || program + " failed"));
      else resolve(Buffer.concat(out));
    });
    process.stdin.end(input);
  });
}

const ffmpeg = (args, input) => run("ffmpeg", ["-hide_banner", "-v", "error", ...args], input);

async function decodeLegacyBrstm(bytes, stereoOnly = false) {
  const decoder = process.env.KEI_VGMSTREAM_CLI || "vgmstream-cli";
  const folder = await mkdtemp(join(tmpdir(), "kei-hub-brstm-"));
  const name = join(folder, "track.brstm");
  try {
    await writeFile(name, bytes, { flag: "wx" });
    return await run(decoder, ["-i", "-p", ...(stereoOnly ? ["-2", "0"] : []), name]);
  } finally {
    await unlink(name).catch(() => {});
    await rmdir(folder);
  }
}

async function inventory() {
  const objects = new Map();
  let cursor;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucketName, ContinuationToken: cursor }));
    for (const object of page.Contents ?? []) objects.set(object.Key, object);
    if (page.IsTruncated && (!page.NextContinuationToken || page.NextContinuationToken === cursor)) throw new Error("Incomplete storage inventory");
    cursor = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (cursor);
  return objects;
}

async function read(key) {
  const object = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
  if (!object.Body) throw new Error("Missing object");
  return Buffer.from(await object.Body.transformToByteArray());
}

function inspect(bytes) {
  validateBrstm(bytes);
  const head = bytes.readUInt32BE(16);
  const stream = head + 8 + bytes.readUInt32BE(head + 12);
  if (stream < head + 8 || stream + 16 > head + bytes.readUInt32BE(head + 4)) throw new Error("Invalid stream metadata");
  const channels = bytes[stream + 2];
  const sampleRate = bytes.readUInt16BE(stream + 4);
  const samples = bytes.readUInt32BE(stream + 12);
  const loopStart = bytes[stream + 1] === 0 ? null : bytes.readUInt32BE(stream + 8);
  if (!channels || sampleRate < 8_000 || !samples || (loopStart !== null && loopStart >= samples)) {
    throw new Error("Unsupported BRSTM sample rate or loop");
  }
  return { channels, sampleRate, samples, loopStart };
}

const [objects, { data, error }] = await Promise.all([
  inventory(),
  supabase.from("tracks").select("id,brstm_url,brstm_lap3_url").eq("is_published", true).order("id", { ascending: false }),
]);
if (error || !data?.length) throw new Error("Could not list published tracks");
if (data.length >= 1000) throw new Error("Catalog query needs pagination before converting 1000 tracks");
let used = [...objects.values()].reduce((total, item) => total + (item.Size ?? 0), 0);
const index = objects.has(indexKey) ? JSON.parse((await read(indexKey)).toString("utf8")) : { version: 1, entries: {} };
index.previews ??= {};
const lookup = url => index.entries[url] ?? index.previews[url];
const sources = new Map();
for (const track of data) {
  for (const value of [track.brstm_url, track.brstm_lap3_url]) {
    const url = value?.trim();
    if (!url?.startsWith(publicBaseUrl + "/brstm-files/")) continue;
    sources.set(url, decodeURIComponent(url.slice(publicBaseUrl.length + 1)));
  }
}

const jobs = new Map();
const failures = [];
for (const [url, key] of sources) {
  const object = objects.get(key);
  if (!object) {
    const replacement = index.entries[url];
    const replacementKey = replacement?.url?.startsWith(publicBaseUrl + "/")
      ? decodeURIComponent(replacement.url.slice(publicBaseUrl.length + 1))
      : "";
    if (!replacement?.originalRemoved || objects.get(replacementKey)?.Size !== replacement.oggBytes)
      failures.push({ key, reason: "Original BRSTM and indexed replacement not available" });
    continue;
  }
  const etag = object.ETag?.replaceAll('"', "");
  const fingerprint = etag && /^[\da-f]{32}$/i.test(etag) ? `${object.Size}-${etag}` : key + ":" + etag;
  const group = jobs.get(fingerprint) ?? { key, urls: [] };
  group.urls.push(url);
  jobs.set(fingerprint, group);
}

const queue = [...jobs.values()].filter(group => group.urls.some(url => !lookup(url)));
let cursor = 0;
let stored = 0;
let converted = 0;
let capped = false;
const batchSize = 36;

async function convert(group) {
  const existing = group.urls.map(lookup).find(Boolean);
  if (existing) {
    const records = existing.previewOnly ? index.previews : index.entries;
    for (const url of group.urls) records[url] = existing;
    return;
  }
  const input = await read(group.key);
  const metadata = inspect(input);
  const previewOnly = metadata.channels > 2;
  if (previewOnly) metadata.channels = 2;
  let format = previewOnly || input.readUInt16BE(14) === 3 ? "wav" : "brstm";
  let decodedInput = format === "wav" ? await decodeLegacyBrstm(input, previewOnly) : input;
  const encode = (options) => ffmpeg(["-f", format, "-i", "pipe:0", "-map", "0:a:0", "-map_metadata", "-1",
    ...options, "-threads", "1", "-f", "ogg", "pipe:1"], decodedInput);
  const vorbis = ["-c:a", "libvorbis", "-q:a", "6"];
  let ogg = await encode(vorbis).catch(async error => {
    if (format === "wav") throw error;
    format = "wav";
    decodedInput = await decodeLegacyBrstm(input);
    return encode(vorbis);
  });
  const decoded = await ffmpeg(["-i", "pipe:0", "-map", "0:a:0", "-f", "s16le", "pipe:1"], ogg);
  let codec;
  if (decoded.length !== metadata.samples * metadata.channels * 2) {
    ogg = await encode(["-ar", "48000", "-c:a", "libopus", "-b:a", metadata.channels === 2 ? "160k" : "96k"]);
    const check = await ffmpeg(["-i", "pipe:0", "-map", "0:a:0", "-f", "s16le", "pipe:1"], ogg);
    const samplesAtOriginalRate = Math.round(check.length / metadata.channels / 2 * metadata.sampleRate / 48000);
    if (Math.abs(samplesAtOriginalRate - metadata.samples) > 1) throw new Error("OGG duration differs from the original");
    codec = "opus";
  }
  if (ogg.toString("ascii", 0, 4) !== "OggS") throw new Error("Invalid OGG data");
  const hash = createHash("sha256").update(input).digest("hex");
  const key = `${prefix}${hash}.ogg`;
  const existingObject = objects.get(key);
  if (!existingObject) {
    if (used + ogg.length >= ceiling) { capped = true; return; }
    used += ogg.length;
    try {
      const result = await client.send(new PutObjectCommand({
        Bucket: bucketName, Key: key, Body: ogg, ContentType: "audio/ogg",
        CacheControl: "public, max-age=31536000, immutable", IfNoneMatch: "*",
      }));
      const etag = result.ETag?.replaceAll('"', "");
      if (etag !== createHash("md5").update(ogg).digest("hex")) throw new Error("Stored OGG checksum differs");
      objects.set(key, { Size: ogg.length });
      stored++;
    } catch (error) {
      used -= ogg.length;
      throw error;
    }
  } else if (existingObject.Size !== ogg.length) {
    throw new Error("Existing OGG differs from this conversion");
  }
  const entry = { url: `${publicBaseUrl}/${key}`, oggBytes: ogg.length, ...metadata, codec, previewOnly: previewOnly || undefined };
  // Older versions of the site only use entries, so they retain the multichannel BRSTM.
  const records = previewOnly ? index.previews : index.entries;
  for (const url of group.urls) records[url] = entry;
  converted++;
}

async function runBatch(end) {
  while (!capped && cursor < end) {
    const group = queue[cursor++];
    try { await convert(group); }
    catch (error) { failures.push({ key: group.key, reason: String(error.message).slice(0, 220) }); }
  }
}

async function checkpoint() {
  const body = Buffer.from(JSON.stringify(index));
  if (used + body.length >= 9_000_000_000) throw new Error("Storage limit reached before updating the catalog");
  await client.send(new PutObjectCommand({
    Bucket: bucketName, Key: indexKey, Body: body, ContentType: "application/json", CacheControl: "no-cache",
  }));
  console.log(JSON.stringify({ processed: cursor, queued: queue.length, stored, converted, indexed: Object.keys(index.entries).length,
    previewOnly: Object.keys(index.previews).length, failures: failures.length, used, capped }));
}

console.log(JSON.stringify({ tracks: data.length, sourceFiles: sources.size, queued: queue.length, used, ceiling }));
while (!capped && cursor < queue.length) {
  const end = Math.min(queue.length, cursor + batchSize);
  await Promise.all(Array.from({ length: 5 }, () => runBatch(end)));
  await checkpoint();
  used = [...(await inventory()).values()].reduce((total, item) => total + (item.Size ?? 0), 0);
}
if (failures.length) {
  const report = await mkdtemp(join(tmpdir(), "kei-hub-ogg-results-"));
  const file = join(report, "unconverted.json");
  await writeFile(file, JSON.stringify(failures, null, 2));
  console.log(JSON.stringify({ failures: failures.length, detail: file }));
}
