import type { LabAudio } from "./brstmLabTypes";

export type BrstmStreamInfo = Pick<LabAudio, "sampleRate" | "channels" | "samples" | "loopStart"> & { codec?: "opus" };
export type HubOggSource = BrstmStreamInfo & { url: string; oggBytes: number; previewOnly?: boolean };
export type HubOggCatalog = Record<string, HubOggSource>;
export const hubOggIndexKey = "music-ogg/catalog-v1.json";

export function getHubOggSource(catalog: HubOggCatalog, brstmUrl?: string | null) {
  return brstmUrl ? catalog[brstmUrl.trim()] : undefined;
}
