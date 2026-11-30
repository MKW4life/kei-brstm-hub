import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2Config, isAuthenticatedAdminRequest } from "@/lib/r2Server";
import { labAudioKey, labIndexKey, labPreviewKey, openLabObject } from "@/lib/brstmLabStorage";
import type { LabManifest } from "@/lib/brstmLabTypes";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request) {
  if (!await isAuthenticatedAdminRequest(request)) {
    return Response.json({ error: "管理者ログインが必要です。" }, { status: 401, headers });
  }

  try {
    const { client, bucketName } = getR2Config();
    async function read(key: string) {
      const object = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
      if (!object.Body) throw new Error("Missing lab object");
      return openLabObject(key, await object.Body.transformToByteArray());
    }

    const manifest: LabManifest = JSON.parse((await read(labIndexKey)).toString("utf8"));
    const params = new URL(request.url).searchParams;
    const id = params.get("audio");
    if (id === null) return Response.json(manifest, { headers });
    const audio = manifest.tracks.flatMap(track => track.versions).find(version => version.id === id);
    if (!audio) return Response.json({ error: "試聴音源が見つかりません。" }, { status: 404, headers });
    const preview = params.get("preview") === "1" && audio.auditionBytes;
    const bytes = await read(preview ? labPreviewKey(manifest.revision, audio.id) : labAudioKey(manifest.revision, audio.id));
    if (bytes.byteLength !== (preview || audio.oggBytes)) throw new Error("Lab audio size mismatch");
    return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "audio/ogg" } });
  } catch (error) {
    console.error("BRSTM Lab read failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "テスト音源を読み込めませんでした。" }, { status: 503, headers });
  }
}
