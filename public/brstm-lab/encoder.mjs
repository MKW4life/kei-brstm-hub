// gamedac 1.0.0, pinned to upstream 74bb983dddc4b574e3b297eca35b15398ce7c497.
import { encode, decode } from "./vendor/gamedac.mjs";

// RSTM 1.0 with Nintendo DSP frames and 0x2000-byte channel interleave.
// Container layout reference: Thealexbarney/VGAudio, BrstmWriter.cs (MIT).
const frameBytes = 8;
const frameSamples = 14;
const blockBytes = 0x2000;
const blockSamples = blockBytes / frameBytes * frameSamples;
const align = (value) => Math.ceil(value / 32) * 32;

export function encodeBrstm(channels, sampleRate, loopStart, progress = () => {}) {
  const channelCount = channels.length;
  const samples = channels[0]?.length;
  if (![1, 2].includes(channelCount) || !samples || channels.some(channel => channel.length !== samples)
      || !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 65535
      || (loopStart !== null && (!Number.isInteger(loopStart) || loopStart < 0 || loopStart >= samples))) {
    throw new Error("音源またはループ情報がBRSTMの範囲外です。");
  }

  const blocks = Math.ceil(samples / blockSamples);
  const finalSamples = samples - (blocks - 1) * blockSamples;
  const finalBytes = Math.ceil(finalSamples / frameSamples) * frameBytes;
  const finalPadded = align(finalBytes);

  const head = 0x40;
  const headBase = head + 8;
  const stream = headBase + 0x18;
  const tracks = stream + 0x34;
  const channelTable = tracks + 0x10;
  const channelRecords = channelTable + 4 + 8 * channelCount;
  const adpc = align(channelRecords + 0x38 * channelCount);
  const adpcSize = align(8 + blocks * channelCount * 4);
  const data = adpc + adpcSize;
  const audio = data + 0x20;
  const dataSize = 0x20 + ((blocks - 1) * blockBytes + finalPadded) * channelCount;
  const bytes = new Uint8Array(data + dataSize);
  const view = new DataView(bytes.buffer);
  const u16 = (offset, value) => view.setUint16(offset, value);
  const u32 = (offset, value) => view.setUint32(offset, value);
  const tag = (offset, value) => bytes.set(new TextEncoder().encode(value), offset);
  const section = (offset, start, length) => {
    u32(offset, start);
    u32(offset + 4, length);
  };
  const ref = (offset, target) => section(offset, 0x01000000, target - headBase);

  tag(0, "RSTM");
  u16(4, 0xfeff);
  u16(6, 0x0100);
  u32(8, bytes.length);
  u16(12, head);
  u16(14, 2);
  section(16, head, adpc - head);
  section(24, adpc, adpcSize);
  section(32, data, dataSize);
  tag(head, "HEAD");
  u32(head + 4, adpc - head);
  ref(headBase, stream);
  ref(headBase + 8, tracks);
  ref(headBase + 16, channelTable);

  bytes[stream] = 2; // DSP ADPCM
  bytes[stream + 1] = loopStart === null ? 0 : 1;
  bytes[stream + 2] = channelCount;
  u16(stream + 4, sampleRate);
  [loopStart ?? 0, samples, audio, blocks, blockBytes, blockSamples, finalBytes,
    finalSamples, finalPadded, blockSamples, 4].forEach((value, i) => u32(stream + 8 + 4 * i, value));

  bytes[tracks] = 1; // One track (mono or stereo).
  ref(tracks + 4, tracks + 12);
  bytes[tracks + 12] = channelCount;
  bytes[tracks + 14] = channelCount === 2 ? 1 : 0;
  bytes[channelTable] = channelCount;
  tag(adpc, "ADPC");
  u32(adpc + 4, adpcSize);
  tag(data, "DATA");
  u32(data + 4, dataSize);
  u32(data + 8, 0x18);

  for (let channel = 0; channel < channelCount; channel++) {
    progress(channel, channelCount);
    const [dsp] = encode({ format: "dsp", channels: [channels[channel]], sampleRate, split: true,
      ...(loopStart === null ? {} : { loopStart, loopEnd: samples - 1 }) });
    const samplesDecoded = decode(dsp, { format: "dsp" }).channelData[0];
    const frames = dsp.subarray(0x60);
    const record = channelRecords + channel * 0x38;
    ref(channelTable + 4 + channel * 8, record);
    ref(record, record + 8);
    bytes.set(dsp.subarray(0x1c, 0x4a), record + 8);

    // Histories at the start of each interleaved block must use decoded samples.
    for (let block = 0; block < blocks; block++) {
      const start = block * blockSamples;
      const history = adpc + 8 + (block * channelCount + channel) * 4;
      view.setInt16(history, start > 0 ? samplesDecoded[start - 1] * 32768 : 0);
      view.setInt16(history + 2, start > 1 ? samplesDecoded[start - 2] * 32768 : 0);
      const isFinal = block === blocks - 1;
      const offset = audio + block * blockBytes * channelCount + channel * (isFinal ? finalPadded : blockBytes);
      const source = block * blockBytes;
      bytes.set(frames.subarray(source, source + (isFinal ? finalBytes : blockBytes)), offset);
    }
    if (loopStart !== null) {
      u16(record + 0x30, frames[Math.floor(loopStart / frameSamples) * frameBytes]);
      view.setInt16(record + 0x32, loopStart > 0 ? samplesDecoded[loopStart - 1] * 32768 : 0);
      view.setInt16(record + 0x34, loopStart > 1 ? samplesDecoded[loopStart - 2] * 32768 : 0);
    }
  }
  progress(channelCount, channelCount);
  return bytes;
}
