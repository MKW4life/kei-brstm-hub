import { supabase } from "./supabase";
import type { LabAudio, LabManifest } from "./brstmLabTypes";

export const labEndpoint = "/api/admin/brstm-lab";
export const labAudioEndpoint = (version: LabAudio) => `${labEndpoint}?audio=${encodeURIComponent(version.id)}`;

const previews = new Map<string, Blob>();
const pendingPreviews = new Map<string, Promise<Blob | null>>();
const previewMemoryLimit = 16 * 1024 * 1024;
let previewBytes = 0;

function requestPreview(revision: string, version: LabAudio, lightweight: boolean) {
  const key = `${revision}:${version.id}:${lightweight ? version.auditionBytes : version.oggBytes}:${lightweight}`;
  const cached = previews.get(key);
  if (cached) {
    previews.delete(key);
    previews.set(key, cached);
    return Promise.resolve(cached);
  }

  const pending = pendingPreviews.get(key);
  if (pending) return pending;
  // Switching tracks releases the player, while the shared download can finish for later reuse.
  const result = (async () => {
    const endpoint = labAudioEndpoint(version);
    const url = lightweight ? `${endpoint}&preview=1&revision=${encodeURIComponent(revision)}` : endpoint;
    const response = await getLabResource(url, AbortSignal.timeout(25_000), lightweight ? "default" : "no-store");
    if (!response || response.status === 401) return null;
    if (!response.ok) throw new Error("Audio unavailable");
    const blob = await response.blob();
    if (blob.size <= previewMemoryLimit) {
      while (previewBytes + blob.size > previewMemoryLimit) {
        const oldest = previews.entries().next().value!;
        previews.delete(oldest[0]);
        previewBytes -= oldest[1].size;
      }
      previews.set(key, blob);
      previewBytes += blob.size;
    }
    return blob;
  })().finally(() => pendingPreviews.delete(key));
  pendingPreviews.set(key, result);
  return result;
}

export async function loadLabPreview(revision: string, version: LabAudio, signal: AbortSignal) {
  signal.throwIfAborted();
  if (version.auditionBytes) {
    try {
      return await requestPreview(revision, version, true);
    } catch {
      signal.throwIfAborted();
    }
  }
  return requestPreview(revision, version, false);
}

export async function warmLabPreviews(manifest: LabManifest, signal: AbortSignal) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
  let budget = 8 * 1024 * 1024;
  for (const track of manifest.tracks) {
    for (const version of track.versions) {
      if (signal.aborted) return;
      if (!version.auditionBytes || version.auditionBytes > budget) continue;
      budget -= version.auditionBytes;
      try {
        if (await requestPreview(manifest.revision, version, true) === null) return;
      } catch {
        // Unavailable previews are retried only when selected in the player.
      }
    }
  }
}

export async function getLabResource(url: string, signal?: AbortSignal, cache: RequestCache = "no-store") {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return fetch(url, { headers: { Authorization: `Bearer ${data.session.access_token}` }, signal, cache });
}

export function saveLabFile(url: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
}

export function saveLabBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  saveLabFile(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
