import type { LabAudio } from "./brstmLabTypes";
import { validateBrstm } from "./packFiles";

export async function convertLabOgg(
  ogg: ArrayBuffer,
  source: LabAudio,
  onProgress: (value: number) => void,
  signal: AbortSignal,
) {
  // Pin the decoding context to the original sample rate so loop indices stay valid.
  const context = new OfflineAudioContext(source.channels, 1, source.sampleRate);
  const audio = await context.decodeAudioData(ogg);
  signal.throwIfAborted();
  if (audio.length !== source.samples || audio.sampleRate !== source.sampleRate || audio.numberOfChannels !== source.channels) {
    throw new Error("OGGのサンプル数が元の音源と一致しません。");
  }
  const channels = Array.from({ length: source.channels }, (_, channel) => audio.getChannelData(channel).slice());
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
