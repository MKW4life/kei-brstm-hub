import { supabase } from "./supabase";
import type { LabAudio } from "./brstmLabTypes";

export const labEndpoint = "/api/admin/brstm-lab";
export const labAudioEndpoint = (version: LabAudio) => `${labEndpoint}?audio=${encodeURIComponent(version.id)}`;

const previews = new Map<string, Blob>();

export async function loadLabPreview(revision: string, version: LabAudio, signal: AbortSignal) {
  const key = `${revision}:${version.id}:${version.auditionBytes ?? version.oggBytes}`;
  const cached = previews.get(key);
  if (cached) return cached;
  const endpoint = labAudioEndpoint(version);
  let response = await getLabResource(version.auditionBytes ? endpoint + "&preview=1" : endpoint, signal);
  if (version.auditionBytes && response && !response.ok && response.status !== 401) {
    response = await getLabResource(endpoint, signal);
  }
  if (!response || response.status === 401) return null;
  if (!response.ok) throw new Error("Audio unavailable");
  const blob = await response.blob();
  signal.throwIfAborted();
  if (previews.size >= 6) previews.delete(previews.keys().next().value!);
  previews.set(key, blob);
  return blob;
}

export async function getLabResource(url: string, signal?: AbortSignal) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return fetch(url, { headers: { Authorization: `Bearer ${data.session.access_token}` }, signal, cache: "no-store" });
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
