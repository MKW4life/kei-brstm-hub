import type { LabAudio } from "./brstmLabTypes";

export type BrstmStreamInfo = Pick<LabAudio, "sampleRate" | "channels" | "samples" | "loopStart"> & { codec?: "opus" };
export type HubOggSource = BrstmStreamInfo & {
  url: string;
  oggBytes: number;
  previewOnly?: boolean;
  originalRemoved?: boolean;
};
export type HubOggCatalog = Record<string, HubOggSource>;
export const hubOggIndexKey = "music-ogg/catalog-v1.json";

// A source URL holds the immutable conversion parameters for that uploaded OGG.
// The fragment is never sent to R2. Each track update saves its sources atomically
// and does not need to rewrite the shared catalog for previously converted BRSTMs.
const directOggFragment = "#hub-ogg-v1=";

export function isDirectHubOggUrl(value: string) {
  return value.includes(directOggFragment);
}

export function createDirectHubOggUrl(oggUrl: string, stream: BrstmStreamInfo, oggBytes: number) {
  const url = new URL(oggUrl);
  url.hash = directOggFragment + [
    stream.sampleRate, stream.channels, stream.samples, stream.loopStart ?? "",
    stream.codec ?? "vorbis", oggBytes,
  ].join(",");
  return url.href;
}

export function getDirectHubOggSource(value?: string | null): HubOggSource | undefined {
  if (!value || !isDirectHubOggUrl(value)) return;
  const url = URL.parse(value.trim());
  if (!url || url.protocol !== "https:" || url.username || url.password ||
      !url.pathname.toLowerCase().endsWith(".ogg") || !url.hash.startsWith(directOggFragment)) return;
  const fields = url.hash.slice(directOggFragment.length).split(",");
  const [rate, channelCount, sampleCount, start, codec, size] = fields;
  if (fields.length !== 6 || ![rate, channelCount, sampleCount, size].every(field => /^\d+$/.test(field)) ||
      !/^\d*$/.test(start) || (codec !== "vorbis" && codec !== "opus")) return;
  const [sampleRate, channels, samples, oggBytes] = [rate, channelCount, sampleCount, size].map(Number);
  const loopStart = start === "" ? null : Number(start);
  if (sampleRate < 8000 || sampleRate > 65535 || (channels !== 1 && channels !== 2) ||
      !Number.isSafeInteger(samples) || samples < 1 || samples > 0xffffffff ||
      !Number.isSafeInteger(oggBytes) || oggBytes < 1 ||
      (loopStart !== null && (loopStart < 0 || loopStart >= samples))) return;
  url.hash = "";
  return { url: url.href, sampleRate, channels, samples, loopStart, oggBytes, ...(codec === "opus" && { codec }) };
}

export function getHubOggSource(catalog: HubOggCatalog, brstmUrl?: string | null) {
  return getDirectHubOggSource(brstmUrl) ?? (brstmUrl ? catalog[brstmUrl.trim()] : undefined);
}

export function withHubLoopType<T extends { brstm_url?: string | null; brstm_lap3_url?: string | null; loop_type: string }>(
  catalog: HubOggCatalog, track: T,
): T {
  const primary = track.brstm_url?.trim() || track.brstm_lap3_url;
  return track.loop_type !== "no" && getHubOggSource(catalog, primary)?.loopStart === 0
    ? { ...track, loop_type: "no" }
    : track;
}
