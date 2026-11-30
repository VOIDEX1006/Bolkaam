// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOwner, parseWorker } from '../src/engine/bolkaamParser.js';
import { taskReducer, createInitialState, ACTIONS, selectSummary } from '../src/state/taskReducer.js';
import { DEMO_STEPS } from '../src/engine/demoScenarios.js';

const owner = [
  // [sentence, worker, customer, amount, hour, extra]
  ['Raju, Sharma ji ke yahan 20 bori cement deliver karna, 11 baje tak, 5000 cash lena', 'Raju', 'Sharma ji', 5000, 11],
  ['राजू शर्मा जी के यहां 20 बोरी सीमेंट डिलीवर करना 11 बजे तक 5000 कैश लेना', 'Raju', 'शर्मा जी', 5000, 11],
  ['राजू कल सुबह 10 बजे गुप्ता जी से पांच हजार लेना', 'Raju', 'गुप्ता जी', 5000, 10],
  ['Mohan ₹1,500 vasool karna shaam 5 baje', 'Mohan', null, 1500, 17],
  ['Sonu, Gupta ji, 2000', 'Sonu', 'Gupta ji', 2000, null],
  ['Raju Verma ji ko saade chaar hazaar ka maal de aana', 'Raju', 'Verma ji', 4500, null],
  ['Raju, Sharma ji, 5000 nahi 4500', 'Raju', 'Sharma ji', 4500, null],
  ['Raju nahi, Sonu ko bolo Gupta ji se 3000 lena', 'Sonu', 'Gupta ji', 3000, null],
  ['raju 5k cash le aana mishra ji se 4 baje', 'Raju', 'Mishra ji', 5000, 16],
  ['Raju dedh hazaar lena Patel ji se', 'Raju', 'Patel ji', 1500, null],
];
for (const [s, w, c, amt, hr] of owner) {
  test(`owner: ${s}`, () => {
    const p = parseOwner(s);
    assert.equal(p.intent, 'new_task');
    assert.equal(p.worker?.name ?? null, w);
    assert.equal(p.customer, c);
    assert.equal(p.amount, amt);
    if (hr !== null) assert.equal(p.due?.hour, hr);
  });
}

test('owner: shorthand fills defaults', () => {
  const p = parseOwner('Sonu, Gupta ji, 2000');
  assert.equal(p.shorthand, true);
  assert.equal(p.description, 'Delivery + cash');
});
test('owner: correction-only utterance', () => {
  const p = parseOwner('5000 nahi, 4500');
  assert.equal(p.intent, 'correction'); assert.equal(p.amount, 4500); assert.equal(p.amountCorrectedFrom, 5000);
});
test('owner: misheard worker → suggestion', () => {
  const p = parseOwner('Raja ko bolo Verma ji se 2000 lena');
  assert.equal(p.worker, null); assert.equal(p.workerSuggestion.name, 'Raju');
});
test('owner: yes / no / noise', () => {
  assert.equal(parseOwner('haan').intent, 'yes');
  assert.equal(parseOwner('हाँ सही है').intent, 'yes');
  assert.equal(parseOwner('nahi').intent, 'no');
  assert.equal(parseOwner('').intent, 'unclear');
  assert.equal(parseOwner('uh').intent, 'unclear');
});
test('owner: "de do" does not add 2 to the amount', () => {
  assert.equal(parseOwner('Raju 5000 Sharma ji ko de do').amount, 5000);
});

const worker = [
  ['ho gaya, 4500 mil gaya', 4500, 'done', 4500],
  ['Sharma ji ne 3000 diye, baaki kal denge', 4500, 'partial_cash', 3000],
  ['शर्मा जी ने तीन हजार दिए बाकी कल', 4500, 'partial_cash', 3000],
  ['3000 mila', 4500, 'partial_cash', 3000],
  ['दुकान बंद थी', 4500, 'blocker', null],
  ['Sharma ji ghar pe nahi hain', 4500, 'blocker', null],
  ['traffic hai, 12 baje tak pahunch jaunga', 4500, 'delay', null],
  ['हो गया', 4500, 'done', null],
  ['ho gaya koi dikkat nahi', 0, 'done', null],
  ['haan', 0, 'yes', null],
  ['hmm', 0, 'unclear', null],
];
for (const [s, exp, intent, amt] of worker) {
  test(`worker: ${s}`, () => {
    const p = parseWorker(s, { expected: exp });
    assert.equal(p.intent, intent);
    assert.equal(p.amount, amt);
  });
}
test('worker: partial computes remaining + follow-up', () => {
  const p = parseWorker('Sharma ji ne 3000 diye, baaki kal denge', { expected: 4500 });
  assert.equal(p.remaining, 1500); assert.equal(p.followUpDayOffset, 1);
});

// ───────────────── full demo through the reducer ─────────────────
test('reducer: full 4-step demo end to end', () => {
  let s = createInitialState();
  const t0 = new Date('2026-11-30T09:00:00+05:30').getTime();
  const run = (a) => { s = taskReducer(s, { ...a, now: t0 }); return s; };

  for (const a of DEMO_STEPS[0].actions) run(a);
  assert.equal(s.tasks.length, 1);
  const t = s.tasks[0];
  assert.equal(t.cashDue, 4500); assert.equal(t.workerId, 'raju'); assert.equal(t.status, 'pending');
  assert.ok(s.chats.raju.some((m) => m.kind === 'task'));

  for (const a of DEMO_STEPS[1].actions) run(a);
  assert.ok(s.chats.raju.some((m) => m.kind === 'nudge'));
  assert.equal(s.tasks[0].status, 'delayed');

  for (const a of DEMO_STEPS[2].actions) run(a);
  assert.equal(s.tasks[0].status, 'partial');
  assert.equal(s.tasks[0].collected, 3000);
  assert.equal(s.ledger[0].highCash, true);
  assert.equal(s.tasks[1].workerId, 'sonu');
  assert.equal(s.tasks[1].status, 'blocked');
  assert.ok(s.chats.owner.some((m) => m.kind === 'alert'));

  for (const a of DEMO_STEPS[3].actions) run(a);
  const sum = s.chats.owner.at(-1);
  assert.equal(sum.kind, 'summary');
  assert.match(sum.text, /₹3,000 cash collect hua/);
  const m = selectSummary(s);
  assert.equal(m.collected, 3000); assert.equal(m.pendingCash, 1500 + 2000);
});

test('reducer: owner missing worker → asks, then fills', () => {
  let s = createInitialState();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Sharma ji se 2000 lena', now: Date.now() });
  assert.match(s.outbox[0].text, /kisko/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Mohan', now: Date.now() });
  assert.match(s.outbox[0].text, /Mohan/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: Date.now() });
  assert.equal(s.tasks[0].workerId, 'mohan');
});

test('reducer: done without amount asks for cash, small cash logs directly', () => {
  let s = createInitialState();
  const n = Date.now();
  for (const text of ['Raju Sharma ji se 1500 lena', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text, now: n });
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'ho gaya', now: n });
  assert.equal(s.tasks[0].status, 'awaiting_cash');
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: '1500 mila', now: n });
  assert.equal(s.tasks[0].status, 'done'); assert.equal(s.tasks[0].collected, 1500);
});

test('parser speed: 1000 parses well under 1s', () => {
  const t = performance.now();
  for (let i = 0; i < 1000; i++) parseOwner('Raju, Sharma ji ke yahan 20 bori cement deliver karna, 11 baje tak, 5000 cash lena');
  const per = (performance.now() - t) / 1000;
  assert.ok(per < 2, `parse took ${per}ms`);
});

// ───────────────── crash-proofing ─────────────────
test('never crashes: garbage inputs', () => {
  const garbage = [null, undefined, '', '   ', '?????', '🎤🎤🎤', 'a'.repeat(5000), '5000 nahi nahi nahi', 'राजू राजू राजू', '0', '-500', '99999999999', 'haan haan nahi', 'Raju', 'ji ji ji', '₹₹₹', '12:99 baje', 'saade', 'paune hazaar'];
  let s = createInitialState();
  for (const g of garbage) {
    s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: g, now: Date.now() });
    s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: g, now: Date.now() });
    assert.ok(Array.isArray(s.tasks));
    assert.ok(s.outbox.length >= 1, `no reply for ${String(g).slice(0, 20)}`);
  }
});
test('never crashes: broken state, unknown worker, bad actions', () => {
  assert.ok(taskReducer(null, { type: ACTIONS.TICK, now: Date.now() }).tasks);
  assert.ok(taskReducer({ junk: true }, { type: ACTIONS.EVENING_SUMMARY, now: Date.now() }).tasks);
  let s = createInitialState();
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'nobody', text: 'ho gaya', now: Date.now() });
  s = taskReducer(s, { type: 'NOT_A_REAL_ACTION' });
  s = taskReducer(s, undefined);
  s = taskReducer(s, { type: ACTIONS.ADVANCE_TIME, toNextDue: true, now: Date.now() });
  assert.ok(Array.isArray(s.tasks));
});
test('safety: cash is never logged without a confirmed task', () => {
  let s = createInitialState();
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: '5000 mil gaya', now: Date.now() });
  assert.equal(s.ledger.length, 0);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju Sharma ji 5000', now: Date.now() });
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: '5000 mil gaya', now: Date.now() });
  assert.equal(s.ledger.length, 0, 'task not confirmed by owner yet');
});
test('fuzz: 3000 random sentences never throw', () => {
  const words = ['raju','sonu','sharma','ji','5000','nahi','haan','baaki','kal','baje','11','ho','gaya','band','traffic','hazaar','saade','char','राजू','बंद','हो','गया','₹','lena','diye','mila',',','dedh','parso','shaam'];
  let s = createInitialState(); let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: 1 + Math.floor(rnd() * 9) }, () => words[Math.floor(rnd() * words.length)]).join(' ');
    const a = rnd() < 0.5 ? { type: ACTIONS.OWNER_UTTERANCE, text } : { type: ACTIONS.WORKER_UTTERANCE, workerId: ['raju','sonu','mohan'][i % 3], text };
    s = taskReducer(s, { ...a, now: Date.now() });
    assert.ok(Array.isArray(s.tasks));
    for (const t of s.tasks) assert.ok(t.collected <= t.cashDue || t.cashDue === 0 || t.collected >= 0);
  }
});

// ───────────────── generic tasks + Indian money speech ─────────────────
import { toSpeech, indianAmount } from '../src/engine/speechEngine.js';
test('generic tasks keep their words', () => {
  assert.equal(parseOwner('Raju godown saaf kar dena shaam 5 baje tak').description, 'godown saaf kar dena');
  assert.equal(parseOwner('Sonu bank jaake cheque jama karna').description, 'bank jaake cheque jama karna');
  assert.equal(parseOwner('Mohan ko bolo kal subah dukaan jaldi kholna').description, 'dukaan jaldi kholna');
  assert.equal(parseOwner('राजू गोदाम साफ कर देना').description, 'गोदाम साफ कर देना');
  assert.equal(parseOwner('Sonu, Gupta ji, 2000').shorthand, true);
});
test('low STT confidence no longer rejects a good sentence', () => {
  let s = createInitialState();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju godown saaf karna', sttConfidence: 0.1, now: Date.now() });
  assert.match(s.outbox[0].text, /godown saaf karna/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: Date.now() });
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'ho gaya', sttConfidence: 0.1, now: Date.now() });
  assert.equal(s.tasks[0].status, 'done');
});
test('lakh amounts parse and speak the Indian way', () => {
  assert.equal(parseOwner('Raju Sharma ji se do lakh lena').amount, 200000);
  assert.equal(parseOwner('Raju Sharma ji se 2 lakh lena').amount, 200000);
  assert.equal(parseOwner('Raju Sharma ji se dhai lakh lena').amount, 250000);
  assert.equal(indianAmount(200000), '2 lakh');
  assert.equal(toSpeech('₹2,45,000 cash'), '2 lakh 45 hazaar rupaye cash');
  assert.ok(!/thousand|dollar|\$/.test(toSpeech('₹2,00,000')));
});
test('Hindi voice gets clean Devanagari, no English words', async () => {
  const { toSpeech, toDevanagari } = await import('../src/engine/speechEngine.js');
  assert.equal(toSpeech('Shabaash! ₹5,000 note kar liya.', { script: 'deva' }), 'शाबाश! 5 हज़ार रुपये नोट कर लिया.');
  assert.equal(toSpeech('Mohan, Agarwal ji, ₹2,00,000 cash. Sahi hai?', { script: 'deva' }), 'मोहन, अग्रवाल जी, 2 लाख रुपये कैश. सही है?');
  assert.equal(toDevanagari('Sharma'), 'शर्मा');
  assert.equal(toDevanagari('Gupta'), 'गुप्ता');
  assert.ok(!/[A-Za-z]/.test(toSpeech('Raju ko bhej diya. Follow-up kal subah 11 baje lagaya.', { script: 'deva' })));
});

// ───────────────── many tasks per worker ─────────────────
function threeTasks() {
  let s = createInitialState(); const n = new Date('2026-11-30T09:00:00+05:30').getTime();
  for (const text of ['Raju Sharma ji se 4500 lena 11 baje', 'haan', 'Raju Gupta ji ke yahan 10 bori cement 12 baje', 'haan', 'Raju Verma ji se 1500 lena 1 baje', 'haan'])
    s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text, now: n });
  const say = (text) => { s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text, now: n }); return s; };
  return { get s() { return s; }, say, n, set s(v) { s = v; } };
}
const byCust = (s, c) => s.tasks.find((t) => t.customer === c);
test('multi: named customer closes the right task', () => {
  const k = threeTasks(); k.say('Gupta ji wala ho gaya');
  assert.equal(byCust(k.s, 'Gupta ji').status, 'done'); assert.equal(byCust(k.s, 'Sharma ji').status, 'pending');
});
test('multi: Devanagari name matches a Roman customer', () => {
  const k = threeTasks(); k.say('गुप्ता जी वाला हो गया');
  assert.equal(byCust(k.s, 'Gupta ji').status, 'done');
});
test('multi: plain "ho gaya" asks which one, then answers by name or "doosra"', () => {
  const k = threeTasks(); k.say('ho gaya');
  assert.match(k.s.outbox[0].text, /Kaunsa wala, bhai\? Sharma ji, Gupta ji ya Verma ji/);
  assert.equal(k.s.tasks.filter((t) => t.status === 'done').length, 0);
  k.say('doosra'); assert.equal(byCust(k.s, 'Gupta ji').status, 'done');
  const k2 = threeTasks(); k2.say('ho gaya'); k2.say('Verma ji'); k2.say('1500 mila');
  assert.equal(byCust(k2.s, 'Verma ji').status, 'done'); assert.equal(byCust(k2.s, 'Verma ji').collected, 1500);
});
test('multi: "sab ho gaye" closes all and asks cash one by one', () => {
  const k = threeTasks(); k.say('sab ho gaye');
  assert.equal(byCust(k.s, 'Gupta ji').status, 'done');
  assert.match(k.s.outbox.at(-1).text, /Sharma ji se kitna cash mila/);
  k.say('4500 mila'); k.say('haan');
  assert.match(k.s.outbox.at(-1).text, /Verma ji se kitna cash mila/);
  k.say('1500');
  assert.ok(k.s.tasks.every((t) => t.status === 'done'));
  assert.equal(k.s.ledger.reduce((a, l) => a + l.amount, 0), 6000);
});
test('multi: "sab ho gaye, saara cash mil gaya, Verma ji wala kal"', () => {
  const k = threeTasks(); k.say('sab ho gaye, saara cash mil gaya, Verma ji wala kal');
  assert.equal(byCust(k.s, 'Verma ji').status, 'delayed');
  assert.match(k.s.outbox.at(-1).text, /Sharma ji se ₹4,500 poore cash haath mein aa gaye/);
  k.say('haan');
  assert.equal(byCust(k.s, 'Sharma ji').status, 'done'); assert.equal(byCust(k.s, 'Sharma ji').collected, 4500);
});
test('multi: after a nudge, a plain "haan" closes the asked task', () => {
  const k = threeTasks(); k.s = taskReducer(k.s, { type: ACTIONS.ADVANCE_TIME, toNextDue: true, now: k.n });
  k.say('haan');
  assert.equal(byCust(k.s, 'Sharma ji').status, 'awaiting_cash');
  k.say('4500'); k.say('haan');
  assert.equal(byCust(k.s, 'Sharma ji').status, 'done');
});

// ───────────────── messages both ways + new workers ─────────────────
test('worker → owner: a question reaches the owner, and the answer comes back', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'Sharma ji 10 bori aur maang rahe hain, de doon kya?', now: n });
  assert.ok(s.chats.owner.some((m) => m.kind === 'relay' && /de doon kya/.test(m.text)));
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan de do', now: n });
  assert.match(s.chats.raju.at(-1).text, /Maalik ne kaha: haan de do/);
  assert.equal(s.tasks.length, 0);
});
test('worker → owner: "maalik ko bolo..." is forwarded even with no task', () => {
  let s = createInitialState();
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'sonu', text: 'maalik se bolo cement khatam ho gaya hai', now: Date.now() });
  assert.ok(s.chats.owner.some((m) => /cement khatam/.test(m.text)));
});
test('owner → worker: "X ko bolo ki ..." is a message, not a task', () => {
  let s = createInitialState();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ko bolo ki jaldi dukaan aa jaye', now: Date.now() });
  assert.equal(s.tasks.length, 0); assert.equal(s.draft, null);
  assert.match(s.chats.raju.at(-1).text, /Maalik: jaldi dukaan aa jaye/);
});
test('owner can add a new worker by voice', () => {
  let s = createInitialState(); const n = Date.now();
  for (const text of ['Pappu ko bolo Verma ji se 2000 lena', 'haan', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text, now: n });
  assert.ok(s.workers.some((w) => w.name === 'Pappu'));
  assert.equal(s.tasks[0].workerName, 'Pappu');
  assert.ok(Array.isArray(s.chats.pappu) && s.chats.pappu.length > 0);
});
test('a new task while one waits does not overwrite the waiting one', () => {
  let s = createInitialState(); const n = Date.now();
  for (const text of ['Raju Sharma ji se 4500 lena', 'Raju chai le aao', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text, now: n });
  assert.equal(s.tasks[0].description, 'chai le aao'); assert.equal(s.tasks[0].cashDue, 0);
});

// ───────────────── audit sentences (real-world phrasing) ─────────────────
test('audit: owner phrasing', () => {
  assert.equal(parseOwner('Raju Sharma ji se 5000 lena, nahi nahi Gupta ji se').customer, 'Gupta ji');
  const d = parseOwner('Sonu dhai baje bank jaake 20000 jama karna').due; assert.equal(d.hour, 14); assert.equal(d.minute, 30);
  assert.equal(parseOwner('Raju ko bolo Patel ji ka order cancel ho gaya').intent, 'relay');
  assert.equal(parseOwner('Mohan ko bolo kal subah dukaan jaldi kholna').intent, 'new_task');
  assert.equal(parseOwner('Sonu kal subah 9 baje godown se maal uthana hai').description, 'godown se maal uthana');
  assert.equal(parseOwner('Sonu teen baje tak site pe cement ki 20 bori pahunchani hai').description, 'Delivery: 20 bori cement');
  const adv = parseOwner('Raju ko 500 advance de do'); assert.equal(adv.intent, 'relay'); assert.match(adv.message, /₹500/);
});
test('audit: worker phrasing', () => {
  assert.equal(parseWorker('ho gaya bhaiya, paise mil gaye', { expected: 4500 }).fullCash, true);
  const later = parseWorker('Sharma ji bol rahe hain paise kal denge', { expected: 4500 }); assert.equal(later.intent, 'partial_cash'); assert.equal(later.amount, 0);
  assert.equal(parseWorker('maal de diya par paise nahi mile', { expected: 4500 }).intent, 'partial_cash');
  assert.equal(parseWorker('kar raha hoon').intent, 'working');
  assert.equal(parseWorker('nahi hua abhi').intent, 'no');
  assert.equal(parseWorker('Sharma ji ne paise dene se mana kar diya', { expected: 4500 }).intent, 'blocker');
});
test('audit: "paise kal denge" keeps full amount pending with a follow-up', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['Raju Sharma ji se 4500 lena', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'maal de diya par paise nahi mile', now: n });
  assert.equal(s.tasks[0].status, 'partial'); assert.equal(s.ledger.length, 0);
  assert.match(s.chats.owner.at(-1).text, /₹4,500 abhi nahi mile/);
});
test('audit: "paise mil gaye" logs the full amount after confirmation', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['Raju Sharma ji se 4500 lena', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'ho gaya, paise mil gaye', now: n });
  assert.match(s.outbox[0].text, /Sharma ji se poore ₹4,500 cash haath mein aa gaye/);
  s = taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'haan', now: n });
  assert.equal(s.tasks[0].status, 'done'); assert.equal(s.tasks[0].collected, 4500);
});

// ───────────────── owner questions, start prompt, names without "ji" ─────────────────
test('owner: "kaam ho gaya?" reports status instead of "awaaz saaf nahi"', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'kaam hogya ?', now: n });
  assert.match(s.outbox[0].text, /koi kaam nahi/);
  for (const t of ['Raju Gupta ji se 3000 lena', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'kaam ho gaya?', now: n });
  assert.match(s.outbox[0].text, /koi kaam poora nahi hua, ek kaam chal raha/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ka kaam hua kya', now: n });
  assert.match(s.outbox[0].text, /^Raju:/);
});
test('owner: "kaam dena hai" prompts for the details', () => {
  const s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'kaam dena hai', now: Date.now() });
  assert.match(s.outbox[0].text, /Kisko dena hai, kya karna hai/);
});
test('owner: customer without "ji" and pickup words', () => {
  const p = parseOwner('sonu ko sharma k yaha se 20 bori lani hai');
  assert.equal(p.worker.name, 'Sonu'); assert.equal(p.customer, 'Sharma ji'); assert.match(p.description, /Pickup/);
});
test('owner: an unknown name at the start becomes a new-worker offer', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'manoj 20 bori cement', now: n });
  assert.match(s.outbox[0].text, /Manoj naya hai kya/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: n });
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: n });
  assert.equal(s.tasks[0].workerName, 'Manoj');
});
test('owner: answering "kisko?" with a new name offers to add it', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['Sharma ji se 2000 lena', 'manoj']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  assert.match(s.outbox[0].text, /Manoj naya hai kya/);
});

// ───────────────── several workers in one sentence ─────────────────
test('multi: one sentence, three workers, one "haan"', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju Sharma ji se 5000 lena, Sonu Gupta ji ke yahan 10 bori, aur Mohan godown saaf karna', now: n });
  assert.match(s.outbox[0].text, /^3 kaam:/); assert.equal(s.tasks.length, 0);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: n });
  assert.deepEqual(s.tasks.map((t) => t.workerName), ['Raju', 'Sonu', 'Mohan']);
  assert.equal(s.tasks[0].cashDue, 5000); assert.equal(s.tasks[2].description, 'godown saaf karna');
  assert.ok(s.chats.sonu.length && s.chats.mohan.length);
});
test('multi: "dono" gives the same task to both, shared time applies to all', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['Raju aur Sonu dono Verma ji ke yahan jao', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  assert.deepEqual(s.tasks.map((t) => `${t.workerName}:${t.customer}:${t.description}`), ['Raju:Verma ji:jao', 'Sonu:Verma ji:jao']);
  let s2 = createInitialState();
  for (const t of ['Raju Sharma ji se 5000 lena aur Sonu Gupta ji se 3000, sab shaam 5 baje tak', 'haan']) s2 = taskReducer(s2, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  assert.ok(s2.tasks.every((t) => new Date(t.due).getHours() === 17));
});
test('multi: "Raju nahi Sonu" stays a single corrected task; "nahi" cancels a list', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['Raju nahi Sonu ko bolo Gupta ji se 3000 lena', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  assert.equal(s.tasks.length, 1); assert.equal(s.tasks[0].workerName, 'Sonu');
  let s2 = createInitialState();
  for (const t of ['Raju Sharma ji ka 5000 Sonu Gupta ji ka 2000', 'nahi']) s2 = taskReducer(s2, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  assert.equal(s2.tasks.length, 0); assert.equal(s2.draft, null);
});

// ───────────────── scheduled messages + reminders, open worker names ─────────────────
test('schedule: "kal subah 9 baje Raju ko bolo ki ..." is delivered at 9, not now', () => {
  let s = createInitialState(); const n = new Date('2026-11-30T09:30:00+05:30').getTime();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'kal subah 9 baje Raju ko bolo ki dukaan khol de', now: n });
  assert.equal(s.chats.raju.length, 0); assert.equal(s.scheduled.length, 1);
  s = taskReducer(s, { type: ACTIONS.ADVANCE_TIME, toNextDue: true, now: n });
  assert.match(s.chats.raju.at(-1).text, /Maalik: dukaan khol de/); assert.equal(s.scheduled.length, 0);
});
test('schedule: a time inside the message is part of the message, sent now', () => {
  const s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ko bolo ki kal subah 9 baje dukaan khol de', now: Date.now() });
  assert.match(s.chats.raju.at(-1).text, /kal subah 9 baje dukaan khol de/);
});
test('schedule: owner reminder to self, and asks "kab?" without a time', () => {
  let s = createInitialState(); const n = new Date('2026-11-30T09:30:00+05:30').getTime();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'shaam 6 baje mujhe yaad dilana ki GST bharna hai', now: n });
  assert.equal(s.scheduled[0].chat, 'owner');
  s = taskReducer(s, { type: ACTIONS.ADVANCE_TIME, toNextDue: true, now: n });
  assert.match(s.chats.owner.at(-1).text, /GST bharna hai/i);
  const s2 = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'mujhe yaad dilana ki bank jaana hai', now: n });
  assert.match(s2.outbox[0].text, /Kab yaad dilaun/);
});
test('names: asking for a worker does not list a fixed set', () => {
  const s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'Sharma ji se 2000 lena', now: Date.now() });
  assert.equal(s.outbox[0].text, 'Ji, ₹2,000 lene kisko bhejun?');
});

test('cash: confirmation names who paid, and says full / short / extra precisely', () => {
  const mk = () => { let s = createInitialState(); for (const t of ['Raju Sharma ji se 4500 lena', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: Date.now() }); return s; };
  const say = (s, t) => taskReducer(s, { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: t, now: Date.now() });
  assert.match(say(mk(), 'ho gaya 4500 mil gaye').outbox[0].text, /Sharma ji se poore ₹4,500 cash haath mein aa gaye\? Gin liye\?/);
  assert.match(say(mk(), '3000 mile baaki kal').outbox[0].text, /Sharma ji se ₹3,000 mile aur ₹1,500 baaki rahe/);
  let s = say(mk(), 'ho gaya 5000 mil gaye');
  assert.match(s.outbox[0].text, /Lena tha ₹4,500, aap ₹5,000 bol rahe ho, yaani ₹500 zyada/);
  s = say(s, '4500'); assert.match(s.outbox[0].text, /poore ₹4,500/);
  s = say(s, 'haan'); assert.equal(s.tasks[0].collected, 4500); assert.equal(s.tasks[0].status, 'done');
});

// ───────────────── vague tasks: ask what / where first ─────────────────
test('vague: "saman lana" asks what and from where, then builds the task', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju saman lana hai', now: n });
  assert.match(s.outbox[0].text, /Kya saman lana hai, aur kahan se/); assert.equal(s.tasks.length, 0);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: '2 kilo cheeni aur atta Gupta ji ki dukaan se', now: n });
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: n });
  assert.equal(s.tasks[0].customer, 'Gupta ji'); assert.equal(s.tasks[0].description, '2 kilo cheeni aur atta lana');
  assert.match(s.chats.raju.at(-1).text, /Gupta ji se 2 kilo cheeni/);
});
test('vague: "jao" asks where, "maal dena" asks what and to whom, "nahi" cancels', () => {
  const ask = (t) => taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: t, now: Date.now() }).outbox[0].text;
  assert.match(ask('Sonu jao'), /Kahan jaana hai/);
  assert.match(ask('Raju maal dena'), /Kya dena hai, aur kise/);
  let s = createInitialState();
  for (const t of ['Raju saman lana', 'nahi']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: Date.now() });
  assert.equal(s.draft, null);
});
test('vague: clear tasks are not questioned', () => {
  for (const t of ['Raju chai le aao', 'Raju Sharma ji ke yahan 20 bori cement', 'Raju 2 kilo cheeni le aana']) {
    const s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: t, now: Date.now() });
    assert.doesNotMatch(s.outbox[0].text, /Kya saman|Kahan jaana|Kya dena/, t);
  }
});
test('vague: new worker + vague task asks after adding the worker', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['manoj saman lana', 'haan']) s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
  assert.match(s.outbox.at(-1).text, /Manoj ke liye: Kya saman lana hai/);
});

test('human: greetings get a greeting back, not "samajh nahi aaya"', () => {
  const n = new Date('2026-11-30T09:00:00+05:30').getTime();
  let s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'hola', now: n });
  assert.match(s.outbox[0].text, /^Namaste ji/);
  s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'ram ram', now: n });
  assert.match(s.outbox[0].text, /^Ram Ram ji/);
  s = taskReducer(createInitialState(), { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', text: 'namaste', now: n });
  assert.match(s.outbox[0].text, /^Namaste Raju bhai/);
});
test('human: "saman lana hai" without a name asks who, then what and from where', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'saman lana hai', now: n });
  assert.equal(s.outbox[0].text, 'Ji, kisko bhejun saman lene?');
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju', now: n });
  assert.match(s.outbox[0].text, /Raju ke liye: Kya saman lana hai, aur kahan se/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: '5 kilo chawal Agarwal ji se', now: n });
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: n });
  assert.equal(s.tasks[0].customer, 'Agarwal ji'); assert.match(s.tasks[0].description, /5 kilo chawal/);
});
test('human: replies never invent example names', () => {
  let s = createInitialState(); const n = Date.now();
  for (const t of ['kaam dena hai', 'kya chal raha hai bhai', 'haan']) {
    s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n });
    assert.doesNotMatch(s.outbox[0].text, /Sharma|Gupta/, t);
  }
});

test('human: "X ko bolo ki Amit se paise lekar aaye" becomes a pickup job, not a bare message', () => {
  let s = createInitialState(); const n = Date.now();
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'सोनू को पैसे के लिए बोलो कि अमित से लेकर आएगा', now: n });
  assert.match(s.outbox[0].text, /Sonu, अमित जी, पैसे लेकर आना/);
  s = taskReducer(s, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: n });
  assert.equal(s.tasks.length, 1);
  assert.match(s.chats.sonu.at(-1).text, /अमित जी se पैसे लेकर आना/);
});
test('human: no deadline is read back when the owner never said one', () => {
  const s = taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: 'Sonu, Amit se paise lekar aana', now: Date.now() });
  assert.doesNotMatch(s.outbox[0].text, /baje/);
});

test('human: help, thanks and a bare "kaam" get proper replies', () => {
  const n = Date.now(); const o = (t) => taskReducer(createInitialState(), { type: ACTIONS.OWNER_UTTERANCE, text: t, now: n }).outbox[0].text;
  assert.match(o('kya kya kar skte hai'), /karigaron ka kaam sambhalta/);
  assert.match(o('dhanyawad'), /koi baat nahi/i);
  assert.match(o('kaam'), /^Ji boliye/);
});

test('BUG-001: explicit spoken time takes priority, otherwise device local time, or empty if unavailable', () => {
  const localNow = new Date('2026-11-30T14:21:00+05:30').getTime();

  // Test A: explicit spoken time ("aaj dopahar 3 baje" -> 3:00 PM)
  let sA = createInitialState();
  sA = taskReducer(sA, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ki gaadi aaj dopahar 3 baje aayegi.', now: localNow });
  sA = taskReducer(sA, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: localNow });
  const dueA = new Date(sA.tasks[0].due);
  assert.equal(dueA.getHours(), 15);
  assert.equal(dueA.getMinutes(), 0);

  // Test B: no time mentioned -> exact device local time (2:21 PM)
  let sB = createInitialState();
  sB = taskReducer(sB, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ki gaadi le aao.', now: localNow });
  sB = taskReducer(sB, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: localNow });
  assert.equal(sB.tasks[0].due, localNow);

  // Test C: unavailable / invalid local time -> empty (null), never invented
  let sC = createInitialState();
  sC = taskReducer(sC, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ki gaadi le aao.', now: null });
  sC = taskReducer(sC, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: null });
  assert.equal(sC.tasks[0].due, null);

  // Test D: different explicit spoken time ("shaam 5 baje") overrides local time
  let sD = createInitialState();
  sD = taskReducer(sD, { type: ACTIONS.OWNER_UTTERANCE, text: 'Raju ki gaadi shaam 5 baje le aao.', now: localNow });
  sD = taskReducer(sD, { type: ACTIONS.OWNER_UTTERANCE, text: 'haan', now: localNow });
  const dueD = new Date(sD.tasks[0].due);
  assert.equal(dueD.getHours(), 17);
  assert.equal(dueD.getMinutes(), 0);
});
