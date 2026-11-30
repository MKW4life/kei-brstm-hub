import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2Config, isAuthenticatedAdminRequest } from "@/lib/r2Server";
import { labAudioKey, labIndexKey, labPreviewKey, openLabObject } from "@/lib/brstmLabStorage";
import type { LabManifest } from "@/lib/brstmLabTypes";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
let storage: ReturnType<typeof getR2Config> | undefined;
let manifestCache: { until: number; value: Promise<LabManifest> } | undefined;

async function read(key: string) {
  const { client, bucketName } = storage ??= getR2Config();
  const object = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
  if (!object.Body) throw new Error("Missing lab object");
  return openLabObject(key, await object.Body.transformToByteArray());
}

function loadManifest() {
  if (manifestCache && manifestCache.until > Date.now()) return manifestCache.value;
  const value = read(labIndexKey).then(bytes => JSON.parse(bytes.toString("utf8")) as LabManifest);
  manifestCache = { until: Date.now() + 15_000, value };
  void value.catch(() => {
    if (manifestCache?.value === value) manifestCache = undefined;
  });
  return value;
}

export async function GET(request: Request) {
  if (!await isAuthenticatedAdminRequest(request)) {
    return Response.json({ error: "管理者ログインが必要です。" }, { status: 401, headers });
  }

  try {
    const manifest = await loadManifest();
    const params = new URL(request.url).searchParams;
    const id = params.get("audio");
    if (id === null) return Response.json(manifest, { headers });
    const audio = manifest.tracks.flatMap(track => track.versions).find(version => version.id === id);
    if (!audio) return Response.json({ error: "試聴音源が見つかりません。" }, { status: 404, headers });
    const preview = params.get("preview") === "1" && audio.auditionBytes;
    const revision = params.get("revision");
    if (revision !== null && revision !== manifest.revision) {
      return Response.json({ error: "新しい試聴音源があります。" }, { status: 409, headers });
    }
    const bytes = await read(preview ? labPreviewKey(manifest.revision, audio.id) : labAudioKey(manifest.revision, audio.id));
    if (bytes.byteLength !== (preview || audio.oggBytes)) throw new Error("Lab audio size mismatch");
    const audioHeaders = { ...headers, "Content-Type": "audio/ogg" };
    // Only immutable, versioned preview files may be stored in a browser's private HTTP cache.
    if (preview && revision !== null) {
      return new Response(new Uint8Array(bytes), { headers: {
        ...audioHeaders, "Cache-Control": "private, max-age=1800, immutable", Vary: "Authorization",
      } });
    }
    return new Response(new Uint8Array(bytes), { headers: audioHeaders });
  } catch (error) {
    console.error("BRSTM Lab read failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "テスト音源を読み込めませんでした。" }, { status: 503, headers });
  }
}
