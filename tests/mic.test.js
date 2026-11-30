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
