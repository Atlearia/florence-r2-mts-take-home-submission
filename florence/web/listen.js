// Keep the microphone local between utterances. Rotate idle recordings so
// the start of the next phrase is retained without uploading a silent stream.
export async function listenForTurns(request, { owner, begin, submit, activity, level, stop, valid, status, dismissOffer }) {
  const options = await request('/api/voice', { action: 'options', consent: true }, owner);
  if (owner.aborted || !valid()) return;
  if (!options.enabled) throw Error();
  const mime = ['audio/webm', 'audio/ogg', 'audio/mp4'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
  if (!mime) throw Error();
  const context = new AudioContext();
  owner.addEventListener('abort', () => void context.close(), { once: true });
  const timeout = setTimeout(() => {
    if (!owner.aborted) stop('Microphone timed out. You can type.');
  }, 20000);
  owner.addEventListener('abort', () => clearTimeout(timeout), { once: true });
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  clearTimeout(timeout);
  const release = () => stream.getTracks().forEach((t) => t.stop());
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
  const analyzer = context.createAnalyser();
  analyzer.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyzer);
  const samples = new Float32Array(analyzer.fftSize);
  let recorder,
    speech,
    started,
    last,
    loud = 0;
  const fail = () => {
    if (!owner.aborted) stop('Could not transcribe. Please type or restart.');
  };
  function record() {
    started = performance.now();
    const clip = (recorder = new MediaRecorder(stream, {
      mimeType: mime,
      audioBitsPerSecond: 64000,
    }));
    const parts = [];
    clip.ondataavailable = (e) => {
      if (!owner.aborted) parts.push(e.data);
    };
    clip.onerror = fail;
    clip.onstop = async () => {
      const signal = clip.signal;
      if (!signal || signal.aborted || owner.aborted) return;
      try {
        const blob = new Blob(parts);
        if (blob.size < 100 || blob.size > 2097152) throw Error();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192)
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        if (signal.aborted || owner.aborted) return;
        const data = await request(
          '/api/voice',
          { action: 'transcribe', consent: true, mime, audio: btoa(binary) },
          signal,
        );
        if (!signal.aborted && !owner.aborted) await submit(data.text, signal);
      } catch (error) {
        if (signal.aborted || owner.aborted || !valid()) return;
        // A single undecodable clip should not end the conversation.
        if (error.status === 422 || !parts.length) await submit('', signal);
        else {
          dismissOffer?.();
          activity('listening');
          status(error.status === 429 ? 'Voice is busy. Give it a moment.' : 'I missed that. Can you try once more?');
        }
      }
    };
    clip.start();
  }
  function tick() {
    if (owner.aborted) return;
    if (!valid() || context.state !== 'running' || recorder.state !== 'recording') return fail();
    try {
      analyzer.getFloatTimeDomainData(samples);
      const now = performance.now();
      const energy = samples.reduce((sum, v) => sum + v * v, 0) / samples.length;
      loud = energy > 0.00032 ? loud + 1 : 0;
      if (loud >= 2) {
        if (!speech) {
          speech = begin();
          activity('speech');
        }
        last = now;
      }
      if (speech) level(Math.sqrt(energy));
      if (speech && now - started > 38000) return stop('Long clip discarded. Try shorter phrases.');
      if (speech && now - last > 1450) {
        recorder.signal = speech;
        speech = null;
        recorder.stop();
        activity('processing');
        record();
      } else if (!speech && !loud && now - started > 3000) {
        recorder.stop();
        record();
      }
    } catch {
      fail();
    }
  }
  record();
  const interval = setInterval(tick, 45);
  owner.addEventListener(
    'abort',
    () => {
      clearInterval(interval);
      if (recorder.state !== 'inactive') recorder.stop();
    },
    { once: true },
  );
  activity('listening');
}
