import { GetObjectCommand } from "@aws-sdk/client-s3";
import { hubOggIndexKey, type HubOggCatalog } from "./hubOgg";
import { withIndexedAudioReferences } from "./r2Audit";
import { loadReferences } from "./r2References";
import type { R2Config } from "./r2Server";

async function loadOggReferences({ client, bucketName }: R2Config, signal: AbortSignal) {
  let object;
  try {
    object = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: hubOggIndexKey }), { abortSignal: signal });
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return {};
    throw error;
  }
  if (!object.Body) throw new Error("Missing OGG catalog body.");
  const value = JSON.parse(await object.Body.transformToString()) as { entries: HubOggCatalog; previews?: HubOggCatalog };
  if (!value.entries || typeof value.entries !== "object" || Array.isArray(value.entries))
    throw new Error("Invalid OGG catalog.");
  return { ...value.previews, ...value.entries };
}

export async function loadIndexedReferences(request: Request, signal: AbortSignal, config: R2Config) {
  const [database, catalog] = await Promise.all([loadReferences(request, signal), loadOggReferences(config, signal)]);
  return { ...database, references: withIndexedAudioReferences(database.references, catalog) };
}
