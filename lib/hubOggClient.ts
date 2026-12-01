import { convertLabOgg } from "./brstmLabConvert";
import { getHubOggSource, isDirectHubOggUrl, type HubOggCatalog, type HubOggSource } from "./hubOgg";
import { validateBrstm } from "./packFiles";

export async function getHubOggCatalog(signal: AbortSignal) {
  const response = await fetch("/api/ogg-catalog", { signal });
  if (!response.ok) throw new Error("音源情報を読み込めませんでした。");
  const result: { entries?: HubOggCatalog; previews?: HubOggCatalog } = await response.json();
  return { ...result.previews, ...result.entries };
}

export async function convertHubOgg(source: HubOggSource, progress: (fraction: number) => void,
  signal = AbortSignal.timeout(120_000)) {
  const response = await fetch(source.url, { signal });
  if (!response.ok) throw new Error(`OGG: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== source.oggBytes) throw new Error("OGG size mismatch");
  return convertLabOgg(bytes, source, progress, signal);
}

export async function getHubBrstm(url: string, catalog: HubOggCatalog, progress: (fraction: number) => void) {
  const source = getHubOggSource(catalog, url);
  if (isDirectHubOggUrl(url) || source?.originalRemoved) {
    if (!source) throw new Error("OGGのループ情報が不正です。");
    return new Uint8Array(await convertHubOgg(source, progress));
  }
  if (source && !source.previewOnly) {
    try { return new Uint8Array(await convertHubOgg(source, progress)); }
    catch (error) { console.warn("Using original BRSTM after OGG conversion failed", error); }
  }
  const response = await fetch(url);
  if (response.status === 404 && !source) {
    const refreshed = getHubOggSource(await getHubOggCatalog(AbortSignal.timeout(8000)), url);
    if (refreshed && !refreshed.previewOnly) return new Uint8Array(await convertHubOgg(refreshed, progress));
  }
  if (!response.ok) throw new Error(`BRSTM: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  validateBrstm(bytes);
  return bytes;
}
