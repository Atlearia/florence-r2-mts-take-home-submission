// Served only by the opt-in disposable live_session.py, never by the app.
// Substitute a waveform for the physical microphone; keep every provider real.
let microphone;
let playback = '';
// A prefetched part can arrive before its predecessor ends. Match the
// actual playable bytes instead of assigning events to the latest request.
const clips = new Map();
const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
URL.createObjectURL = function (blob) {
  const url = create.call(URL, blob);
  if (blob.type?.startsWith('audio/')) {
    clips.set(url, blob.arrayBuffer().then(bytes => crypto.subtle.digest('SHA-256', bytes))
      .then(hash => Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')));
  }
  return url;
};
URL.revokeObjectURL = function (url) {
  clips.delete(url);
  return revoke.call(URL, url);
};
const play = HTMLAudioElement.prototype.play;
HTMLAudioElement.prototype.play = function () {
  const digest = clips.get(this.src);
  let began;
  this.addEventListener('playing', () => {
    began = performance.now();
    playback = 'Actual reply audio playing';
    const status = document.querySelector('#test-playback');
    if (status) status.textContent = playback;
  }, {once:true});
  this.addEventListener('ended', async () => {
    const duration = (performance.now() - began) / 1000;
    playback = 'Actual reply audio finished: ' + duration.toFixed(2) + ' seconds';
    const status = document.querySelector('#test-playback');
    if (status) status.textContent = playback;
    fetch('/test/playback', {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({duration,ended:true,sha256:await digest})});
  }, {once:true});
  return play.call(this);
};
navigator.mediaDevices.getUserMedia = async () => {
  const context = new AudioContext();
  await context.resume();
  const sink = context.createMediaStreamDestination();
  microphone = {context, sink};
  return sink.stream;
};
document.addEventListener('DOMContentLoaded', () => {
  const panel = document.createElement('aside');
  panel.style.cssText = 'position:fixed;left:8px;top:8px;width:270px;background:white;color:black;border:2px solid #444;padding:10px;z-index:10000;font:14px sans-serif;';
  panel.innerHTML = '<b>Fictional live voice test</b><p>Real recognition, model and playback.</p><label>Test speech<textarea id="test-speech" rows="3" style="width:100%"></textarea></label><button id="test-inject">Speak into virtual microphone</button><p id="test-state">Start Florence’s microphone first.</p><label><input id="test-text-mode" type="checkbox"> Collapse test panel</label>';
  document.body.append(panel);
  const played = document.createElement('p');
  played.id = 'test-playback';
  played.textContent = playback || 'No completed reply playback yet.';
  panel.append(played);
  // Test controls aren't caregiver commands. Keep them out of the app's
  // ordinary click/typing interruption handlers while feeding the waveform.
  for (const event of ['input', 'click', 'keydown']) panel.addEventListener(event, e => e.stopPropagation());
  const attach = () => {
    const bar = document.querySelector('.fc');
    if (bar && panel.parentElement !== bar) bar.append(panel);
  };
  new MutationObserver(attach).observe(document.querySelector('#app'), {childList:true,subtree:true});
  attach();
  panel.querySelector('#test-inject').onclick = async () => {
    const status = panel.querySelector('#test-state');
    try {
      if (!microphone || microphone.sink.stream.getTracks().every(t => t.readyState === 'ended')) throw Error('Start Florence’s microphone first.');
      panel.querySelector('#test-playback').textContent = 'Waiting for reply audio…';
      const response = await fetch('/test/speech', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:panel.querySelector('#test-speech').value})});
      const source = microphone.context.createBufferSource();
      source.buffer = await microphone.context.decodeAudioData(await response.arrayBuffer());
      source.connect(microphone.sink);
      status.textContent = 'Synthetic input speaking…';
      source.onended = () => { source.disconnect(); status.textContent = 'Input finished. Waiting for Florence…'; };
      source.start();
    } catch (error) { status.textContent = error.message; }
  };
  panel.querySelector('#test-text-mode').onchange = e => {
    panel.style.width = e.target.checked ? '140px' : '270px';
    for (const el of panel.querySelectorAll('p,textarea,button')) el.hidden = e.target.checked;
  };
});
