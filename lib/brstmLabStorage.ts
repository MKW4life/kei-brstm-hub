import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

export const labRoot = "__admin__/brstm-lab";
export const labIndexKey = `${labRoot}/manifest-v1.enc`;
export const labAudioKey = (revision: string, id: string) => `${labRoot}/${revision}/${id}.ogg.enc`;
export const labPreviewKey = (revision: string, id: string) => `${labRoot}/${revision}/${id}.preview.ogg.enc`;

function encryptionKey() {
  const secret = process.env.R2_SECRET_ACCESS_KEY?.trim();
  if (!secret) throw new Error("R2 is not configured");
  return createHmac("sha256", secret).update("kei-brstm-hub/lab-media-v1").digest();
}

export function sealLabObject(key: string, bytes: Uint8Array) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce);
  cipher.setAAD(Buffer.from(key));
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
}

export function openLabObject(key: string, bytes: Uint8Array) {
  if (bytes.byteLength < 28) throw new Error("Invalid lab object");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(key));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
}
