/* Run with node tests/voice.cjs after npm ci --prefix ledger. Offline fake device and services. */
const { chromium } = require('../ledger/node_modules/playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const asset = name => readFileSync(join(__dirname, '../florence/web', name));
const sdkName = 'vendor/livekit-client-2.26.3.js';

const mockSdk = `
  export const RoomEvent = {DataReceived:'data',Disconnected:'exit',Reconnecting:'retry',SignalReconnecting:'signal'};
  export const LogLevel = {silent:5};
  export function setLogLevel(){}
  export class Room {
    constructor(){ this.listeners = {};window.room=this; }
    on(event,listener){this.listeners[event]=listener;}
    removeAllListeners(){this.listeners={};}
    async connect() {
      if(window.deferConnect) await new Promise(resolve => { window.finishConnect = resolve; });
    }
    async disconnect(){ window.dropped = true; }
  }
`;

async function run() {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:320,height:640}});
    const errors = [];
    page.on('pageerror', err => errors.push(err.name));
    page.setDefaultTimeout(3000);
    await page.route('**/*', route => {
      const u = route.request().url();
      const serve = (contentType, body) => route.fulfill({contentType, body});
      if (u === 'https://local.test/') return serve('text/html',
        '<link rel="stylesheet" href="/voice.css"><form><div id="test"></div></form>');
      if (u === 'https://local.test/voice.css') return serve('text/css',asset('voice.css'));
      if (u === 'https://local.test/voice.js') return serve('text/javascript',asset('voice.js'));
      if (u === 'https://local.test/sdk.js') return serve('text/javascript',asset(sdkName));
      if (u === 'https://local.test/'+sdkName) return serve('text/javascript', mockSdk);
      errors.push('Unexpected network request');
      return route.abort();
    });
    await page.goto('https://local.test/');
    await page.evaluate(async () => {
      const {createVoice} = await import('/voice.js');
      const sdk = await import('/sdk.js');
      if (!sdk.Room || !sdk.RoomEvent.DataReceived || !sdk.setLogLevel) throw Error('LiveKit export mismatch');
      window.calls = [];
      window.checks = [];
      window.replies = [];
      window.mode = 'ok';
      window.last = '';
      window.plays = window.stops = window.prompted = 0;
      window.drafts = [];
      const track = {stop:()=>{stops++;}};
      const stream = {getTracks:()=>[track]};
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value: async () => {
        prompted++;
        if (mode === 'denied') throw new DOMException('Fake denied','NotAllowedError');
        if (mode === 'late') await new Promise(resolve => { window.grant = resolve; });
        return stream;
      }});
      window.MediaRecorder = class {
        static isTypeSupported(){return true;}
        constructor(stream){this.stream = stream;}
        start(){this.state ='recording';}
        stop(){
          this.state = 'inactive';
          queueMicrotask(() => {
            this.ondataavailable?.({data:new Blob([new Uint8Array(140)])});
            this.onstop?.();
          });
        }
      };
      window.Audio = class {
        async play(){window.clip = this; plays++;}
        pause(){ window.paused = true; }
        load(){}
        removeAttribute(){}
      };
      const request = async (_url, payload, signal) => {
        calls.push(payload.action);
        if (payload.action === 'options') {
          if (payload.answer_id) checks.push(payload.answer_id);
          if (mode === 'expired' && checks.length === 2) throw Object.assign(Error(),{status:409});
          return {enabled:mode !== 'disabled',livekit:window.useRoom};
        }
        if (payload.action === 'transcribe') {
          if (mode === 'hold') await new Promise(resolve=>{window.deliver = resolve;});
          return {text:'Packed forty cards.'};
        }
        if (payload.action === 'room') return {room:'synthetic'};
        if (payload.action === 'reply') {
          replies.push(payload);
          if (mode === 'reject-once') {
            window.mode = 'ok';
            throw Object.assign(Error(), {status:422, audioMismatch:true});
          }
          if (['two-parts','hold-part'].includes(mode) && !payload.part)
            return {audio:'YWJj', next_part:1};
          if (mode === 'hold-reply' || mode === 'hold-part') {
            window.replySignal = signal;
            await new Promise(resolve => { window.releaseReply = resolve; });
          }
          return {audio:payload.part ? 'ZGVm' : 'YWJj'};
        }
        if (payload.action === 'speak' || payload.action === 'readback') {
          if (payload.action === 'speak') window.spoken = [payload.status,'verbosity' in payload];
          if (payload.action === 'readback' &&
              (!payload.verify_audio || !payload.answer_id || 'text' in payload || 'status' in payload || 'verbosity' in payload)) throw Error();
          if (payload.room) {
            room.listeners.data(new Uint8Array([0,0,97,98,99]),undefined,0,'florence.status');
            return {packets:1,sha256: mode === 'altered' ? 'invalid' :
              'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'};
          }
          return {audio:'YWJj'};
        }
        throw Error('Unexpected write attempt');
      };
      window.resetVoice = () => {
        window.voice?.cancel();
        window.voice = createVoice({request,onText:text=>drafts.push(text),onStatus:value=>window.last=value});
        voice.mount(document.querySelector('#test'));
      };
      resetVoice();
    });
    const button = name => page.getByRole('button',{name,exact:true}).click();
    const state = () => page.evaluate(() => ({calls,drafts,plays,stops,prompted,last}));
    const reset = () => page.evaluate(()=>resetVoice());
    await button('Voice settings');
    assert.equal((await state()).prompted,0);
    assert.equal(await page.locator('.v-panel').evaluate(d=>d.scrollWidth<=d.clientWidth),true);
    const panel = page.locator('.v-panel');
    assert.equal(await panel.locator('small, .v-verbosity, .v-replies').count(), 0);
    assert.doesNotMatch(await panel.innerText(), /guided|brief|demo|preview|fictional|enable voice|paid|activate/i);
    assert.equal(await panel.evaluate(d=>d.scrollHeight<=d.clientHeight),true);
    assert.deepEqual((await state()).calls,[]);
    await page.selectOption('.v-speed','1.2');
    await button('Reset');
    assert.equal(await page.inputValue('.v-speed'),'1');
    assert.equal(await page.locator('.v-allow, .v-room').count(),0);
    await page.selectOption('.v-speed','0.9');
    await button('Done');
    await page.evaluate(() => {
      const root = document.createElement('main');
      root.id = 'app';
      root.innerHTML = '<section class="fc"><button>Stop listening</button></section>';
      document.body.append(root);
    });
    for (const method of ['Escape', 'Close voice settings', 'Done']) {
      await button('Voice settings');
      assert(await panel.getByText('Stop listening').isVisible());
      if (method === 'Escape') await page.keyboard.press('Escape');
      else await button(method);
      assert(await page.locator('#app > .fc').isVisible(), method);
    }
    await page.locator('#app').evaluate(root => root.remove());
    await page.evaluate(()=>voice.mount(document.querySelector('#test')));
    assert.ok(await page.isEnabled('.v-sample'));
    assert.equal(await page.inputValue('.v-speed'),'0.9');
    await page.evaluate(()=>{window.mode='disabled';});
    await button('Dictate');
    assert.equal((await state()).prompted,0);
    await page.evaluate(()=>{window.mode='denied';});
    await button('Dictate');
    assert.match((await state()).last,/denied/);
    await page.evaluate(()=>{window.mode='ok';});
    await button('Dictate');
    await button('Discard recording');
    assert.equal((await state()).calls.includes('transcribe'),false);
    await button('Dictate');
    await button('Finish');
    await page.waitForFunction(()=>drafts.length===1);
    assert.deepEqual((await state()).drafts,['Packed forty cards.']);
    await page.evaluate(()=>{window.mode='late';});
    await button('Dictate');
    const before = (await state()).stops;
    await reset();
    await page.evaluate(()=>grant());
    assert.ok((await state()).stops>before);
    assert.equal(await page.isChecked('.v-readback'),false);
    await page.evaluate(()=>{window.mode='hold';});
    await button('Dictate');
    await button('Finish');
    await page.waitForFunction(()=>!!window.deliver);
    await reset();
    await page.evaluate(()=>deliver());
    assert.equal((await state()).drafts.length,1);
    await page.evaluate(()=>window.useRoom=true);
    await page.evaluate(()=>{window.deferConnect=true; void voice.announce('answer');});
    await page.waitForFunction(()=>!!window.finishConnect);
    await reset();
    await page.evaluate(()=>finishConnect());
    assert.equal((await state()).calls.includes('speak'),false);
    await page.evaluate(()=>window.useRoom=true);
    await page.evaluate(async()=>{ window.deferConnect=false;window.mode='altered';await voice.announce('review'); });
    assert.equal((await state()).plays,0);
    await page.evaluate(async()=>{window.mode='ok';await voice.announce('answer');});
    assert.equal((await state()).plays,1);
    await button('Stop');
    assert.equal(await page.evaluate(()=>window.paused),true);
    await reset();
    await page.evaluate(()=>{window.useRoom=false;return voice.announce('conflict');});
    assert.deepEqual(await page.evaluate(()=>spoken),['conflict',false]);
    assert.equal((await state()).plays,2);
    await button('Stop');
    await page.evaluate(()=>voice.readback('routine-A'));
    assert.equal((await state()).calls.includes('readback'),false);
    await page.check('.v-readback');
    await button('Done');
    assert.equal((await state()).plays,2);
    await page.evaluate(async()=>{window.mode='expired';await voice.readback('routine-A');});
    assert.equal((await state()).plays,2);
    assert.deepEqual(await page.evaluate(()=>checks),['routine-A','routine-A']);
    await page.evaluate(async()=>{window.mode='ok';await voice.readback('routine-B');});
    assert.equal((await state()).plays,3);
    await button('Stop');
    await page.evaluate(()=>voice.mount(document.querySelector('#test')));
    assert.equal(await page.isChecked('.v-readback'),true);
    await page.evaluate(()=>window.useRoom=true);
    await page.evaluate(()=>voice.readback('routine-C'));
    assert.equal((await state()).plays,4);
    await button('Stop');
    await button('Voice settings');
    await button('Listen');
    await page.waitForFunction(()=>plays===5);
    assert.deepEqual(await page.evaluate(()=>spoken),['preview',false]);
    await button('Done');
    await page.evaluate(()=>voice.announce('date'));
    assert.deepEqual(await page.evaluate(()=>spoken),['date',false]);
    await reset();
    assert.equal(await page.isChecked('.v-readback'),false);
    const turn = {
      question:'What comes after Tuesday?', answer:'Wednesday.', audible:true, at:1, proof:'synthetic',
    };
    const {plays:played, calls:prior} = await state();
    await page.evaluate(()=>{window.useRoom=false; return voice.announce('screen');});
    assert.deepEqual((await state()).calls, prior);
    assert.equal((await state()).plays,played);

    // The mock would accept a second request. Rejection must leave the answer silent.
    await page.evaluate(t=>{window.mode='reject-once'; return voice.announce('screen',t);}, turn);
    assert.deepEqual((await state()).calls.slice(prior.length), ['options','reply']);
    assert.equal((await state()).plays,played);
    await page.evaluate(t=>voice.announce('screen',t), turn);
    assert.equal((await state()).plays,played+1);
    await button('Stop');

    // A late response from the previous selection must never start playback.
    await page.evaluate(t=>{
      window.mode='hold-reply';
      window.pendingReply=voice.announce('screen',t);
    }, turn);
    await page.waitForFunction(()=>!!window.releaseReply);
    await reset();
    assert.ok(await page.evaluate(()=>replySignal.aborted));
    await page.evaluate(()=>{releaseReply(); return pendingReply;});
    assert.equal((await state()).plays,played+1);

    // Prefetch the next part but wait for the first player's ended event.
    await page.evaluate(t=>{window.mode='two-parts'; return voice.announce('screen',t);}, turn);
    await page.waitForFunction(()=>replies.at(-1).part === 1);
    assert.equal((await state()).plays,played+2);
    await page.evaluate(()=>clip.onended());
    assert.equal((await state()).plays,played+3);
    await page.evaluate(()=>clip.onended());
    assert.ok(await page.getByRole('button',{name:'Dictate'}).isVisible());

    // End the first clip while the next request is still pending, then interrupt.
    await page.evaluate(t=>{
      window.mode='hold-part';
      window.releaseReply=null;
      return voice.announce('screen',t);
    }, turn);
    await page.waitForFunction(()=>!!window.releaseReply);
    assert.equal((await state()).plays,played+4);
    await page.evaluate(()=>{window.waitingForClip=clip.onended();});
    await button('Stop');
    assert.ok(await page.evaluate(()=>replySignal.aborted));
    await page.evaluate(()=>{releaseReply(); return waitingForClip;});
    assert.equal((await state()).plays,played+4);
    assert.ok(await page.getByRole('button',{name:'Dictate'}).isVisible());
    const replies = await page.evaluate(()=>window.replies);
    assert.deepEqual(replies.map(payload=>payload.part ?? 0),[0,0,0,0,1,0,1]);
    for (const payload of replies) {
      assert.deepEqual(payload.turn,turn);
      assert.equal(payload.consent,true);
      for (const key of ['verify_audio','text','status']) assert.ok(!(key in payload));
    }
    assert.equal(await page.isChecked('.v-readback'),false);
    assert.deepEqual(errors,[]);
    console.log('Offline Chrome voice checks passed. Synthetic browser events only.');
  } finally {await browser.close();}
}
run().catch(err => {console.error(err);process.exitCode=1;});
