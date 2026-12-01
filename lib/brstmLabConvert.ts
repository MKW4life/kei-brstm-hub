import type { BrstmStreamInfo } from "./hubOgg";
import { validateBrstm } from "./packFiles";

export async function decodeLabOgg(ogg: ArrayBuffer, source: BrstmStreamInfo) {
  // Pin the decoding context to the original sample rate so loop indices stay valid.
  const context = new OfflineAudioContext(source.channels, 1, source.sampleRate);
  const audio = await context.decodeAudioData(ogg);
  // Opus uses a 48 kHz timeline, so a resampler may round the last frame either way.
  const rounding = source.codec === "opus" ? 1 : 0;
  if (Math.abs(audio.length - source.samples) > rounding || audio.sampleRate !== source.sampleRate || audio.numberOfChannels !== source.channels) {
    throw new Error("OGGのサンプル数が元の音源と一致しません。");
  }
  return audio;
}

export async function convertLabOgg(
  ogg: ArrayBuffer,
  source: BrstmStreamInfo,
  onProgress: (value: number) => void,
  signal: AbortSignal,
) {
  const audio = await decodeLabOgg(ogg, source);
  signal.throwIfAborted();
  const channels = Array.from({ length: source.channels }, (_, channel) => {
    const pcm = new Float32Array(source.samples);
    pcm.set(audio.getChannelData(channel).subarray(0, source.samples));
    return pcm;
  });
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const worker = new Worker("/brstm-lab/conversion-worker.mjs", { type: "module" });
    function close() {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      close();
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { abort(); return; }
    worker.onerror = () => {
      close();
      reject(new Error("変換を開始できませんでした。"));
    };
    worker.onmessage = ({ data }) => {
      if (typeof data.progress === "number") { onProgress(data.progress); return; }
      close();
      try {
        if (data.error) throw new Error(data.error);
        validateBrstm(new Uint8Array(data.bytes));
        resolve(data.bytes);
      } catch (error) {
        reject(error);
      }
    };
    worker.postMessage({ channels, sampleRate: source.sampleRate, loopStart: source.loopStart },
      channels.map(channel => channel.buffer));
  });
}
