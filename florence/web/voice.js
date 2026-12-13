/** Deliberate, one-turn dictation. No transcript is submitted as a question or a note here. */
const mic = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3"/></svg>';
const sliders = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></svg>';
const stopIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/></svg>';
const cross = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';
const markup = `
  <div class="v-controls">
    <button type="button" class="v-record">${mic}Dictate</button>
    <button type="button" class="v-discard" hidden aria-label="Discard recording">${cross}</button>
    <button type="button" class="v-settings" aria-label="Voice settings" aria-haspopup="dialog">${sliders}</button>
  </div>
  <dialog class="v-panel" aria-label="Voice settings">
    <header><h2>Voice settings</h2>
      <button type="button" aria-label="Close voice settings" class="v-close">${cross}</button>
    </header>
    <div class="v-selectors">
      <label>Voice<select class="v-name"><option>Sarah</option><option>Alice</option><option>Bella</option></select></label>
      <label>Delivery<select class="v-tone"><option value="steady">Steady</option><option value="expressive">Expressive</option></select></label>
      <label>Pace<select class="v-speed">
        <option value="0.75">0.75×</option><option value="0.9">0.9×</option><option value="1" selected>1×</option>
        <option value="1.1">1.1×</option><option value="1.2">1.2×</option>
      </select></label>
    </div>
    <label class="v-consent"><input type="checkbox" class="v-readback">
      <span>Read routine quotes aloud</span>
    </label>
    <p class="v-message" role="status"></p>
    <div class="v-actions"><button type="button" class="v-reset">Reset</button>
      <button type="button" class="v-sample">Listen</button><button type="button" class="v-done">Done</button>
    </div>
  </dialog>`;

function encodeAudio(bytes) {
  let chars = '';
  for (let i = 0; i < bytes.length; i += 8192)
    chars += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(chars);
}

// Only tagged, ordered, integrity-checked audio can become playable.
// The browser never publishes to the room or attaches an incoming media track.
async function connectRoom(grant, turn, interrupt) {
  const {Room, RoomEvent, setLogLevel, LogLevel} = await import('./vendor/livekit-client-2.26.3.js');
  turn.signal.throwIfAborted();
  setLogLevel(LogLevel.silent);
  const room = new Room({reconnectPolicy: {nextRetryDelayInMs: () => null}});
  const packets = new Map();
  let notify;
  const drop = () => {
    room.removeAllListeners();
    packets.clear();
    void room.disconnect().catch(() => {});
    notify?.();
  };
  turn.signal.addEventListener('abort', drop, {once:true});
  for (const event of [RoomEvent.Disconnected, RoomEvent.Reconnecting, RoomEvent.SignalReconnecting])
    room.on(event, interrupt);
  room.on(RoomEvent.DataReceived, (bytes, from, _kind, topic) => {
    if (turn.signal.aborted || from || topic !== 'florence.status') return;
    if (bytes.length <= 2 || bytes.length > 12290) return interrupt();
    const index = (bytes[0] << 8) | bytes[1];
    if (index >= 86 || packets.has(index)) return interrupt();
    packets.set(index, bytes.slice(2));
    notify?.();
  });
  await room.connect(grant.url, grant.token, {autoSubscribe:false, websocketTimeout:7500});
  if (turn.signal.aborted) {drop(); turn.signal.throwIfAborted();}
  return async ({packets: count, sha256}) => {
    if (!Number.isInteger(count) || count < 1 || count > 86) throw Error();
    if (packets.size < count) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 3800);
        notify = () => {
          if (packets.size >= count || turn.signal.aborted) { clearTimeout(timer); resolve(); }
        };
      });
    }
    turn.signal.throwIfAborted();
    const sequence = Array.from({length:count}, (_,i) => packets.get(i));
    if (sequence.some(part => !part) || count !== packets.size) throw Error();
    const audio = new Blob(sequence, {type:'audio/mpeg'});
    if (audio.size > 1048576) throw Error();
    drop();
    turn.signal.removeEventListener('abort', drop);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await audio.arrayBuffer()));
    if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== sha256) throw Error();
    return audio;
  };
}

export function createVoice({request, onText, onStatus}) {
  let host, panel, controls, active, recording, player, playbackUrl, finishRecording;
  // One instance per authorized selection. Never persist a playback choice on a shared device.
  let preferences;
  const find = selector => controls.querySelector(selector);
  const status = text => {
    if (panel?.open) find('.v-message').textContent = text;
    else onStatus(text);
  };
  const busy = (mode) => {
    if (!controls) return;
    const button = find('.v-record');
    button.innerHTML = mode ? stopIcon + (mode === 'record' ? 'Finish' : 'Stop') : mic + 'Dictate';
    button.classList.toggle('v-on', !!mode);
    find('.v-discard').hidden = mode !== 'record';
    find('.v-sample').textContent = mode === 'play' ? 'Stop' : 'Listen';
  };

  function stop(message = '') {
    active?.abort();
    active = null;
    finishRecording = null;
    if (recording) {
      recording.onstop = recording.ondataavailable = recording.onerror = null;
      if (recording.state !== 'inactive') recording.stop();
      recording = null;
    }
    if (player) {
      player.onended = player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
      player = null;
    }
    if (playbackUrl) URL.revokeObjectURL(playbackUrl);
    playbackUrl = null;
    busy(null);
    status(message);
  }
  function cancel() {
    stop();
    if (controls) {
      preferences = {readback:find('.v-readback').checked,
                     name:find('.v-name').value, speed:find('.v-speed').value,
                     tone:find('.v-tone').value};
    }
    if (panel?.open) panel.close();
    controls?.remove();
    host = panel = controls = null;
  }
  const current = turn => turn === active && !turn.signal.aborted && host?.isConnected;
  function begin(mode) {
    stop();
    const turn = active = new AbortController();
    let timer;
    turn.renew = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (turn === active) stop('Voice session ended. Please try again.');
      }, mode === 'mic' ? 55000 : 110000);
    };
    turn.renew();
    turn.signal.addEventListener('abort', () => clearTimeout(timer), {once:true});
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && turn === active) stop();
    }, {signal:turn.signal});
    busy(mode);
    return turn;
  }
  async function call(turn, action, fields = {}) {
    if (!current(turn)) throw Error();
    const value = await request('/api/voice', {action, consent:true, ...fields}, turn.signal);
    if (!current(turn)) throw Error();
    return value;
  }
  function failed(turn, err) {
    if (!current(turn)) return;
    if (err?.name === 'NotAllowedError') stop('Permission denied. You can still type.');
    else if (err?.status === 429) stop('Voice limit reached. You can still type.');
    else if ([409,422].includes(err?.status)) stop('Could not verify this turn. Check the text on screen.');
    else stop('Voice unavailable. Please type or try again.');
  }
  async function ready(turn, answerId) {
    const details = await call(turn, 'options', answerId ? {answer_id:answerId} : {});
    if (!details.enabled) throw Error();
    return details;
  }
  async function play(kind, answerId, turn) {
    if (kind === 'screen' && !turn) return;
    if (active) {
      stop();
      if (!turn) return;
    }
    const readback = kind === null;
    if (readback && (typeof answerId !== 'string' || !answerId.trim())) return;
    if (!controls) return;
    if (readback && !find('.v-readback').checked) {
      if (!panel.open) panel.showModal();
      find('.v-readback').focus();
      return;
    }
    const t = begin('play');
    t.conversation = !!turn;
    if (readback) status('Checking the source and generated audio…');
    else if (kind === 'preview') status('Preparing speech…');
    const preferences = {voice:find('.v-name').value, tone:find('.v-tone').value,
                         speed:Number(find('.v-speed').value)};
    async function load(part = 0) {
      const settings = {...preferences};
      if (readback) Object.assign(settings, {answer_id:answerId,verify_audio:true});
      else if (turn) Object.assign(settings, {turn}, part ? {part} : {});
      else settings.status = kind;
      const details = await ready(t, answerId);
      let receive;
      if (details.livekit) {
        const grant = await call(t, 'room');
        settings.room = grant.room;
        receive = await connectRoom(grant, t, () => {
          if (current(t)) stop('Playback connection ended.');
        });
      }
      const reply = await call(t, readback ? 'readback' : turn ? 'reply' : 'speak', settings);
      const audio = receive ? await receive(reply) :
        new Blob([Uint8Array.from(atob(reply.audio), c => c.charCodeAt(0))], {type:'audio/mpeg'});
      return {audio, next:turn && reply.next_part === part + 1 ? reply.next_part : null};
    }
    async function startClip({audio, next}) {
      if (!current(t)) return;
      await ready(t, answerId);
      if (!current(t)) return;
      t.renew();
      if (playbackUrl) URL.revokeObjectURL(playbackUrl);
      player = new Audio(playbackUrl = URL.createObjectURL(audio));
      let queued;
      player.onended = async () => {
        if (!current(t)) return;
        if (!next) return stop();
        try {
          const clip = await queued;
          if (clip.error) throw clip.error;
          await startClip(clip);
        } catch (error) {failed(t, error);}
      };
      player.onerror = () => failed(t);
      if (readback || kind === 'preview') status('Playing synthetic speech…');
      await player.play();
      // Prepare just one part ahead. Interrupting a turn aborts that request
      // and detaches the previous player's completion callback.
      if (next && current(t)) queued = load(next).catch(error => ({error}));
    }
    try {
      await startClip(await load());
    } catch (err) {
      failed(t, err);
    }
  }
  const announce = (status, turn) => play(status, undefined, turn);
  const readback = answerId => play(null,answerId);

  async function dictate() {
    if (finishRecording && recording?.state === 'recording') return finishRecording();
    if (active) {stop(); return;}
    if (!controls) return;
    const t = begin('mic');
    try {
      status('Checking microphone access…');
      await ready(t);
      const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find(x => MediaRecorder.isTypeSupported(x));
      if (!mime || !navigator.mediaDevices?.getUserMedia) throw Error();
      const stream = await navigator.mediaDevices.getUserMedia({audio:true});
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (!current(t)) {release(); return;}
      t.signal.addEventListener('abort', release, {once:true});
      const recorder = recording = new MediaRecorder(stream,{mimeType:mime,audioBitsPerSecond:64000});
      const chunks = [];
      let accepted = false;
      const timeout = setTimeout(() => {
        if (current(t)) stop('Recording discarded at 40 seconds. Use a shorter clip.');
      },40000);
      t.signal.addEventListener('abort', () => clearTimeout(timeout), {once:true});
      recorder.ondataavailable = event => { if (current(t)) chunks.push(event.data); };
      recorder.onerror = () => failed(t);
      recorder.onstop = async () => {
        clearTimeout(timeout);
        release();
        if (!current(t)) return;
        recording = finishRecording = null;
        if (!accepted) { stop('Recording interrupted. Nothing was sent.'); return; }
        try {
          const clip = new Blob(chunks);
          chunks.length = 0;
          if (clip.size < 100 || clip.size > 2097152) throw Error();
          const audio = encodeAudio(new Uint8Array(await clip.arrayBuffer()));
          const draft = await call(t, 'transcribe', {audio, mime});
          if (!current(t)) return;
          stop('Check the transcript.');
          onText(draft.text);
        } catch (err) {failed(t,err);}
      };
      recorder.start();
      finishRecording = () => {
        accepted = true;
        finishRecording = null;
        recorder.stop();
        release();
        busy('pending');
        status('Preparing your draft…');
      };
      busy('record');
      status('Listening. Finish to transcribe.');
    } catch (err) {failed(t,err);}
  }
  function mount(element) {
    cancel();
    host = element;
    controls = document.createElement('div');
    controls.innerHTML = markup;
    host.replaceChildren(controls);
    panel = find('.v-panel');
    if (preferences) {
      find('.v-readback').checked = preferences.readback;
      find('.v-name').value = preferences.name;
      find('.v-speed').value = preferences.speed;
      find('.v-tone').value = preferences.tone;
    }
    find('.v-record').onclick = dictate;
    find('.v-discard').onclick = () => stop('Recording discarded.');
    // Keep the active assistant inside the modal and return it on every
    // dismissal path, including Escape, pointer and spoken commands.
    find('.v-settings').onclick = () => {
      stop();
      const dock = document.querySelector('#app > .fc');
      if (dock) panel.append(dock);
      panel.showModal();
    };
    find('.v-sample').onclick = () => announce('preview');
    const close = () => {
      stop();
      const dock = panel.querySelector('.fc');
      if (dock) document.querySelector('#app').append(dock);
      panel.close();
    };
    find('.v-done').onclick = find('.v-close').onclick = close;
    panel.oncancel = e => {e.preventDefault();e.stopPropagation();close();};
    panel.onchange = () => stop();
    find('.v-reset').onclick = () => {
      panel.querySelectorAll('input').forEach(input => {input.checked = false;});
      panel.querySelectorAll('select').forEach(select => {select.selectedIndex = 0;});
      find('.v-speed').value = '1';
      stop('Voice settings reset.');
    };
    busy(null);
  }
  return {mount, cancel, stop:() => stop(),
    onViewChange:() => { if (!active?.conversation) stop(); }, announce, readback};
}
