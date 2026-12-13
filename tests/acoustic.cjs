// Opt-in on a prepared Windows machine. A generated WAV goes through Chrome's
// capture device, AudioWorklet, authenticated local Whisper and actual MP3 player.
const { chromium } = require('../ledger/node_modules/playwright');
const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const [, , url, dir] = process.argv;
const pdf = process.env.FLORENCE_TEST_PDF_VOICE === '1';
const hospital = pdf && process.env.FLORENCE_TEST_HOSPITAL_FORMS === '1';
assert.equal(new URL(url).hostname, '127.0.0.1');
const file = join(dir, 'command.wav');
const wav = execFileSync(
  'powershell.exe',
  ['-NoProfile', '-File', 'resources/windows.ps1'],
  { input: hospital ? 'Change the appointment date to October sixteenth.' :
    pdf ? 'Change the bus date to October sixteenth.' : 'Open my calendar.' },
);
const offset = wav.indexOf('data') + 8;
assert.ok(offset === 44 || offset === 46);
assert.equal(wav.readUInt16LE(20), 1);
const silence = Buffer.alloc(wav.readUInt32LE(28));
const clip = Buffer.concat([
  wav.subarray(0, 36),
  wav.subarray(offset - 8, offset),
  silence,
  wav.subarray(offset),
  silence,
  silence,
]);
clip.writeUInt32LE(clip.length - 8, 4);
clip.writeUInt32LE(16, 16);
clip.writeUInt32LE(clip.length - 44, 40);
writeFileSync(file, clip);

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-audio-capture=' + file + '%noloop',
    ],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const problems = [],
      cues = [];
    p.on('pageerror', (e) => problems.push(e.name));
    await p.route('**/*', (route) => {
      const request = route.request(),
        target = new URL(request.url());
      if (
        target.origin !== new URL(url).origin ||
        /^\/(gmail\/|api\/(voice|navigate|draft|commit))/.test(target.pathname)
      ) {
        problems.push('Unexpected request ' + target.pathname);
        return route.abort();
      }
      if (target.pathname === '/api/cue') cues.push(request.postDataJSON().key);
      return route.continue();
    });
    await p.addInitScript(() => {
      const play = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        this.addEventListener('ended', () => {
          window.finished = this.duration;
        });
        return play.call(this);
      };
    });
    await p.goto(url);
    await p.locator('[data-do=login], [data-do=setup-care]').first().click();
    if (await p.locator('[name=username]').count())
      await p.locator('[name=username]').fill('admin');
    await p.locator('[name=password]').fill(readFileSync(0, 'utf8'));
    await p.locator('#login button').click();
    await p.getByRole('heading', { name: 'Hello, Morgan' }).waitFor();
    if (pdf) {
      await p.locator('.fc-toggle').click();
      await p.locator('[data-do=ask-record]').click();
      await p.fill('#ask-text', 'Talk about Odel');
      await p.locator('[data-do=ask-send]').click();
      await p.locator('.ask-people button').filter({hasText:'Odel'}).click();
      await p.locator('.identity').filter({hasText:'Odel'}).waitFor();
    }
    await p.locator('.fc-start').click();
    await p
      .waitForFunction(
        (form) => form ? !!document.querySelector('.ink-review') : !!document.querySelector('[data-do=calendar-new]'),
        pdf,
        { timeout: 30000 },
      )
      .catch(async (e) => {
        console.error(
          await p.locator('.fc-status').textContent(),
          await p.locator('.fc-caption').textContent(),
          problems,
          cues,
        );
        throw e;
      });
    await p.waitForFunction(() => window.finished > 0);
    if (pdf) {
      await p.locator('.ink-ready').waitFor();
      assert.equal(await p.locator('.ink-caption b').textContent(), hospital ? 'Appointment date' : 'Transport and trips');
      if(hospital) assert.match(await p.locator('.ink-line').textContent(),/K43-001/);
      assert.equal(await p.locator('.ink-before').textContent(),'October 15');
      assert.equal(await p.locator('.ink-after').textContent(), 'October 16');
      assert.equal(await p.locator('.ink-saved').count(), 0);
    }
    assert.deepEqual(cues, [pdf ? 'approveChange' : 'calendar']);
    await p.locator('.fc-live').click();
    assert.equal(await p.locator('.fc-live').count(), 0);
    assert.deepEqual(problems, []);
    console.log('Synthetic microphone → local speech → ' + (pdf ? 'PDF edit' : 'Calendar') + ' → audio ended.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
