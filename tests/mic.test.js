// Mic sessions: rapid repeated use must never lose a message or show a false "sunai nahi diya".
import test from 'node:test';
import assert from 'node:assert/strict';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let SAY = 'raju sharma ji 5000';
class FakeRec {
  start() { this.on = true; setTimeout(() => this.on && this.onresult?.({ results: [Object.assign([{ transcript: 'raju sharma', confidence: 0 }], { isFinal: false })] }), 100); }
  stop() { if (!this.on) return; this.on = false; setTimeout(() => { this.onresult?.({ results: [Object.assign([{ transcript: SAY, confidence: 0.8 }], { isFinal: true })] }); setTimeout(() => this.onend?.(), 40); }, 200); }
  abort() { this.on = false; setTimeout(() => { this.onerror?.({ error: 'aborted' }); this.onend?.(); }, 60); }
}
globalThis.window = { SpeechRecognition: FakeRec, performance };
const { createPushToTalk } = await import('../src/engine/speechEngine.js');
const { computeRmsLevel, computeBarHeights } = await import('../src/engine/waveformAudio.js');

test('mic: 10 quick recordings in a row all arrive, no false errors', async () => {
  const finals = [], errors = [];
  const ptt = createPushToTalk({ onFinal: (r) => finals.push(r.transcript), onError: (c) => errors.push(c) });
  for (let i = 0; i < 10; i++) { ptt.start(); await sleep(300); ptt.stop(); await sleep(50); }
  await sleep(2200);
  assert.equal(finals.length, 10); assert.deepEqual(errors, []);
});
test('mic: if the browser never finishes, the words heard so far are delivered', async () => {
  const finals = [];
  const real = FakeRec.prototype.stop; FakeRec.prototype.stop = function () { this.on = false; };
  const ptt = createPushToTalk({ onFinal: (r) => finals.push(r.transcript) });
  ptt.start(); await sleep(300); ptt.stop(); await sleep(2100);
  FakeRec.prototype.stop = real;
  assert.deepEqual(finals, ['raju sharma']);
});

test('BUG-002: waveform reacts to silence, soft speech, and loud speech proportionally', () => {
  const silentBytes = new Uint8Array(128).fill(128);
  const softBytes = Uint8Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? 134 : 122));
  const loudBytes = Uint8Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? 200 : 56));

  const silentLevel = computeRmsLevel(silentBytes);
  const softLevel = computeRmsLevel(softBytes);
  const loudLevel = computeRmsLevel(loudBytes);

  assert.equal(silentLevel, 0);
  assert.ok(softLevel > 0 && softLevel < loudLevel);

  const freqLow = new Uint8Array(64).fill(60);
  const freqHigh = new Uint8Array(64).fill(210);
  const silentBars = computeBarHeights(silentLevel, freqLow);
  const softBars = computeBarHeights(softLevel, freqLow);
  const loudBars = computeBarHeights(loudLevel, freqHigh);

  assert.equal(silentBars.length, 22);
  assert.ok(silentBars.every((h) => h === 4));
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  assert.ok(avg(softBars) > avg(silentBars));
  assert.ok(avg(loudBars) > avg(softBars));
  // Center bars taller than outer bars
  assert.ok(loudBars[10] > loudBars[0]);
});
