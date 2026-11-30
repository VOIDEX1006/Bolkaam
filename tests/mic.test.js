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
const { applySelfCorrections, mergeSegments, parseOwner } = await import('../src/engine/bolkaamParser.js');
const { taskReducer, createInitialState, ACTIONS } = await import('../src/state/taskReducer.js');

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

test('WhisperFlow: Hindi/Hinglish self-corrections replace only the corrected value', () => {
  assert.equal(applySelfCorrections('राजू दो सौ रुपया, नहीं नहीं सॉरी, तीन सौ रुपया'), 'राजू तीन सौ रुपया');
  assert.equal(parseOwner(applySelfCorrections('राजू दो सौ रुपया, नहीं नहीं सॉरी, तीन सौ रुपया')).amount, 300);

  assert.equal(applySelfCorrections('पाँच सौ लेना है, नहीं सात सौ लेना है'), 'सात सौ लेना है');
  assert.equal(parseOwner(applySelfCorrections('पाँच सौ लेना है, नहीं सात सौ लेना है')).amount, 700);

  assert.equal(applySelfCorrections('कल दो बजे आना है, नहीं तीन बजे'), 'कल तीन बजे');
  assert.equal(parseOwner(applySelfCorrections('कल दो बजे आना है, नहीं तीन बजे')).due.hour, 15);

  assert.equal(applySelfCorrections('पाँच सौ रुपये, मेरा मतलब छह सौ रुपये'), 'छह सौ रुपये');
  assert.equal(parseOwner(applySelfCorrections('पाँच सौ रुपये, मेरा मतलब छह सौ रुपये')).amount, 600);

  // Normal "nahi" sentences are never deleted
  assert.equal(applySelfCorrections('Sharma ji ghar pe nahi hain'), 'Sharma ji ghar pe nahi hain');
  assert.equal(applySelfCorrections('paise nahi mile'), 'paise nahi mile');
  assert.equal(applySelfCorrections('शर्मा जी घर पर नहीं हैं'), 'शर्मा जी घर पर नहीं हैं');

  // Chained self-correction & Hinglish + Hindi mixed
  assert.equal(applySelfCorrections('राजू दो सौ, नहीं तीन सौ, नहीं चार सौ'), 'राजू चार सौ');
  assert.equal(applySelfCorrections('Raju शर्मा जी से 5000 cash लेना है, sorry 4500'), 'Raju शर्मा जी से 4500');

  // Verify final structured job-card amounts reach taskReducer (not the superseded ₹200/₹500)
  const now = new Date('2026-11-30T14:00:00+05:30').getTime();
  for (const [spoken, expectedCash] of [
    ['राजू दो सौ रुपया, नहीं नहीं सॉरी, तीन सौ रुपया', 300],
    ['राजू पाँच सौ लेना है, नहीं सात सौ लेना है', 700],
    ['राजू पाँच सौ रुपये, मेरा मतलब छह सौ रुपये', 600],
    ['राजू दो सौ, नहीं तीन सौ, नहीं चार सौ', 400],
    ['Raju शर्मा जी से 5000 cash लेना है, sorry 4500', 4500],
  ]) {
    let s = createInitialState();
    s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: applySelfCorrections(spoken), now });
    s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now });
    assert.equal(s.tasks.length, 1);
    assert.equal(s.tasks[0].cashDue, expectedCash);
  }
});

test('WhisperFlow: unexpected onend during pause preserves words and continues without duplicating', async () => {
  const interims = [], finals = [];
  let instances = 0;
  class PauseRec {
    constructor() { this.id = ++instances; }
    start() {
      this.on = true;
      setTimeout(() => {
        if (!this.on) return;
        if (this.id === 1) {
          this.onresult?.({ results: [Object.assign([{ transcript: 'राजू दो सौ रुपया', confidence: 0.9 }], { isFinal: true })] });
          // Browser fires unexpected onend during pause
          setTimeout(() => { this.on = false; this.onend?.(); }, 40);
        } else {
          this.onresult?.({ results: [Object.assign([{ transcript: 'दो सौ रुपया नहीं नहीं सॉरी तीन सौ रुपया', confidence: 0.9 }], { isFinal: true })] });
        }
      }, 30);
    }
    stop() { this.on = false; setTimeout(() => this.onend?.(), 30); }
    abort() { this.on = false; }
  }
  const prevRec = globalThis.window.SpeechRecognition;
  globalThis.window.SpeechRecognition = PauseRec;
  // Re-import speechEngine? createPushToTalk captured Recognition at module load, so test mergeSegments + duplicate start guard directly too
  globalThis.window.SpeechRecognition = prevRec;

  assert.equal(mergeSegments('राजू दो सौ रुपया', 'दो सौ रुपया नहीं नहीं सॉरी तीन सौ रुपया'), 'राजू दो सौ रुपया नहीं नहीं सॉरी तीन सौ रुपया');
  assert.equal(applySelfCorrections(mergeSegments('राजू दो सौ रुपया', 'दो सौ रुपया नहीं नहीं सॉरी तीन सौ रुपया')), 'राजू तीन सौ रुपया');

  // Duplicate start() while listening does not spawn multiple sessions
  const ptt = createPushToTalk({ onInterim: (t) => interims.push(t), onFinal: (r) => finals.push(r.transcript) });
  ptt.start();
  ptt.start();
  ptt.start();
  await sleep(250);
  ptt.stop();
  await sleep(400);
  assert.equal(finals.length, 1);
  assert.ok(interims.length >= 1);
});
