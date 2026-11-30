import { encodeBrstm } from "./encoder.mjs";

self.onmessage = ({ data }) => {
  try {
    const bytes = encodeBrstm(data.channels, data.sampleRate, data.loopStart,
      (done, total) => self.postMessage({ progress: done / total }));
    self.postMessage({ bytes: bytes.buffer }, [bytes.buffer]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "BRSTMへの変換に失敗しました。" });
  }
};
