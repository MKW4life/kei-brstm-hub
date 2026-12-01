import type { BrstmStreamInfo } from "./hubOgg";

export type LoopForgeMetadata = {
  stream: BrstmStreamInfo;
  variant: "normal" | "lap3";
  category: string;
  title: string;
  fullLengthLoop: boolean;
};

export function parseLoopForgeMetadata(value: unknown): LoopForgeMetadata {
  if (!value || typeof value !== "object") throw new Error("JSONの形式が不正です。");
  const data = value as Record<string, unknown>;
  const {
    format, version, variant, category, title, codec, sample_rate: sampleRate, channels, samples,
    playback_loop_enabled: looping, loop_start_sample: loopStart, loop_end_sample_exclusive: loopEnd,
    full_length_loop: fullLengthLoop = false,
  } = data;
  if (format !== "kei-brstm-hub" || version !== 1) {
    throw new Error("LoopForgeの「BRSTM Hub用」で書き出したJSONを選択してください。");
  }
  if ((variant !== "normal" && variant !== "lap3") || (codec !== "vorbis" && codec !== "opus") ||
      !isIntegerInRange(sampleRate, 8000, 65535) || (channels !== 1 && channels !== 2) ||
      !isIntegerInRange(samples, 1, 0xffffffff) || loopEnd !== samples ||
      typeof looping !== "boolean" || typeof fullLengthLoop !== "boolean" ||
      (looping ? !isIntegerInRange(loopStart, 0, samples - 1) : loopStart !== null) ||
      (fullLengthLoop && (!looping || loopStart !== 0))) {
    throw new Error("JSONの音声形式またはループ位置が不正です。");
  }
  return {
    stream: { sampleRate, channels, samples, loopStart: looping ? loopStart as number : null, ...(codec === "opus" && { codec }) },
    variant,
    category: typeof category === "string" ? category : "",
    title: typeof title === "string" ? title.trim() : "",
    fullLengthLoop,
  };
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function loopForgeFileStem(name: string) {
  return name.replace(/(?:\.metadata)?\.json$|\.ogg$/i, "").normalize("NFC").toLowerCase();
}

export async function pairLoopForgeFiles(files: File[]) {
  const oggs = new Map<string, File[]>();
  for (const file of files) {
    if (!/\.ogg$/i.test(file.name)) continue;
    const key = loopForgeFileStem(file.name);
    oggs.set(key, [...(oggs.get(key) ?? []), file]);
  }

  const pairs = new Map<File, LoopForgeMetadata>();
  for (const file of files) {
    if (!/\.json$/i.test(file.name)) continue;
    try {
      const matches = oggs.get(loopForgeFileStem(file.name));
      if (!matches) throw new Error("同名のOGGも選択してください。");
      if (matches.length !== 1 || pairs.has(matches[0])) throw new Error("同名のOGGまたはJSONが複数あります。");
      if (file.size > 16_384) throw new Error("JSONのサイズが大きすぎます。");
      pairs.set(matches[0], parseLoopForgeMetadata(JSON.parse(await file.text())));
    } catch (error) {
      throw new Error(`${file.name}: ${error instanceof SyntaxError ? "JSONを読み込めません。" : (error as Error).message}`);
    }
  }
  return pairs;
}

export function checkLoopForgeOggHeader(bytes: Uint8Array, stream: BrstmStreamInfo) {
  const packet = 27 + (bytes[26] ?? 0);
  const text = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const matches = stream.codec === "opus"
    ? text(packet, 8) === "OpusHead" && bytes[packet + 9] === stream.channels
    : bytes.length >= packet + 16 && text(packet, 7) === "\x01vorbis" &&
      bytes[packet + 11] === stream.channels && view.getUint32(packet + 12, true) === stream.sampleRate;
  if (text(0, 4) !== "OggS" || bytes[4] !== 0 || !bytes[26] || !matches) {
    throw new Error("OGGの形式・サンプルレート・チャンネル数がJSONと一致しません。");
  }
}
