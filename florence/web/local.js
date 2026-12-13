// The local server receives only a bounded utterance, never the idle stream.
export async function listenLocal(request, { owner, begin, submit, activity, level, stop, valid }) {
  const context = new AudioContext({ sampleRate: 16000 });
  const timer = setTimeout(() => stop('Microphone timed out. Tap to retry.'), 20000);
  owner.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
      void context.close();
    },
    { once: true },
  );
  await context.audioWorklet.addModule(new URL('./pcm.js', import.meta.url));
  if (owner.aborted) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  if (owner.aborted || !valid()) {
    release();
    return;
  }
  owner.addEventListener('abort', release, { once: true });
  for (const track of stream.getTracks())
    track.onended = () => {
      if (!owner.aborted) stop('Microphone disconnected.');
    };
  await context.resume();
  if (owner.aborted) return;
  const node = new AudioWorkletNode(context, 'florence-capture');
  const mic = context.createMediaStreamSource(stream);
  const frames = [];
  let signal,
    loud = 0,
    quiet = 0;
  async function decode(samples, turn) {
    activity('processing');
    try {
      const bytes = new Uint8Array(samples.buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const data = await request('/api/speech', { audio: btoa(binary) }, turn);
      if (turn.aborted || owner.aborted || !valid()) return;
      await submit(data.text, turn);
    } catch {
      if (!turn.aborted && !owner.aborted && valid()) await submit('', turn);
    }
  }
  node.onprocessorerror = () => stop('Microphone interrupted. Tap to retry.');
  node.port.onmessage = ({ data }) => {
    if (owner.aborted || !valid()) return;
    frames.push(data);
    const energy = data.reduce((sum, v) => sum + v * v, 0) / data.length;
    loud = energy > 350 ** 2 ? loud + 1 : 0;
    if (!signal) {
      if (frames.length > 20) frames.shift();
      if (loud < 3) return;
      signal = begin();
      activity('speech');
    }
    level(Math.sqrt(energy) / 32768);
    quiet = loud ? 0 : quiet + 1;
    if (frames.length >= 1500) return stop('Long clip discarded. Try a shorter phrase.');
    // The first words can be a lead-in ("All right. ... Anything new?").
    // Allow a longer pause there. Keep the quicker handoff after a full phrase.
    const shortStart = frames.length - quiet < 75;
    if (quiet < (shortStart ? 63 : 45)) return;
    const samples = new Int16Array(frames.length * 320);
    frames.forEach((frame, i) => samples.set(frame, i * 320));
    frames.length = 0;
    void decode(samples, signal);
    signal = null;
  };
  owner.addEventListener(
    'abort',
    () => {
      node.port.close();
      mic.disconnect();
      node.disconnect();
      frames.length = 0;
    },
    { once: true },
  );
  mic.connect(node);
  node.connect(context.destination); // The worklet's output is silent.
  clearTimeout(timer);
  activity('listening');
}

export async function playCue(request, key, signal) {
  const { audio } = await request('/api/cue', { key }, signal);
  if (signal.aborted || document.hidden) return;
  const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  const player = new Audio(url);
  function cleanup() {
    signal.removeEventListener('abort', cleanup);
    player.onended = player.onerror = null;
    player.pause();
    player.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
  signal.addEventListener('abort', cleanup, { once: true });
  player.onended = player.onerror = cleanup;
  try {
    await player.play();
  } catch (e) {
    cleanup();
    throw e;
  }
}
