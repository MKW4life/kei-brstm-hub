import { supabase } from "./supabase";
import type { LabAudio } from "./brstmLabTypes";

export const labEndpoint = "/api/admin/brstm-lab";
export const labAudioEndpoint = (version: LabAudio) => `${labEndpoint}?audio=${encodeURIComponent(version.id)}`;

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
