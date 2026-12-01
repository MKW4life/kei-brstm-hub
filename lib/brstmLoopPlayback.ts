export function createBrstmLoopPlayback(context: BaseAudioContext, buffer: AudioBuffer,
  loopStart: number, loopEnd: number, volume: number) {
  const gain = context.createGain();
  gain.gain.value = volume;
  gain.connect(context.destination);
  let node: AudioBufferSourceNode | null = null;
  let offset = 0;
  let startedAt = 0;

  function position() {
    if (!node) return offset;
    const current = offset + (context.currentTime - startedAt);
    return current < loopEnd ? current : loopStart + ((current - loopEnd) % (loopEnd - loopStart));
  }

  function pause() {
    if (!node) return;
    offset = position();
    node.stop();
    node.disconnect();
    node = null;
  }

  function seek(time: number) {
    const wasPlaying = !!node;
    pause();
    offset = time >= loopEnd ? loopStart : Math.max(0, time);
    if (wasPlaying) play();
  }

  function play() {
    if (node) return;
    const next = context.createBufferSource();
    next.buffer = buffer;
    next.loop = true;
    next.loopStart = loopStart;
    next.loopEnd = loopEnd;
    next.connect(gain);
    startedAt = context.currentTime;
    next.start(startedAt, offset);
    node = next;
  }

  return {
    position, pause, play, seek,
    get playing() { return !!node; },
    setVolume(value: number) { gain.gain.value = value; },
    dispose() { pause(); gain.disconnect(); },
  };
}
