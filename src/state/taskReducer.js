// taskReducer.js — BolKaam's pure state machine.
// Use with React: const [state, dispatch] = useReducer(taskReducer, undefined, () => loadState() ?? createInitialState())
// After every dispatch, read state.outbox → render + speak those messages (it's cleared on the next action).

import { parseOwner, parseWorker, DEFAULT_WORKERS, formatINR, dueToText, normalize, mentionsOwner, isQuestion, looksLikeName, splitByWorkers, isGreeting, isThanks } from '../engine/bolkaamParser.js';
import { toDevanagari } from '../engine/speechEngine.js';

export const HIGH_CASH = 2000;               // ≥ this needs a spoken "haan" from the worker
const SESSION_MS = 24 * 60 * 60 * 1000;      // WhatsApp free service window
const STORAGE_KEY = 'bolkaam:v1';

export const ACTIONS = {
  OWNER_UTTERANCE: 'OWNER_UTTERANCE',   // { text, now, sttConfidence?, latencyMs? }
  WORKER_UTTERANCE: 'WORKER_UTTERANCE', // { workerId, text, now, sttConfidence?, latencyMs? }
  ADVANCE_TIME: 'ADVANCE_TIME',         // { now, ms } or { now, toNextDue: true }
  TICK: 'TICK',                         // { now }  — call every ~30s to fire missed-deadline nudges
  EVENING_SUMMARY: 'EVENING_SUMMARY',   // { now }
  RESET: 'RESET',
};

export function createInitialState(workers = DEFAULT_WORKERS) {
  const chats = { owner: [] };
  workers.forEach((w) => (chats[w.id] = []));
  return {
    workers, tasks: [], ledger: [], chats,
    draft: null,                 // owner task waiting for "haan"
    pendingCash: {},             // workerId → { taskId, amount, intent, remaining, followUpDayOffset } or { bulk: [...] }
    pendingPick: {},             // workerId → { text } while we ask "Kaunsa kaam?"
    lastAsked: {},               // workerId → taskId BolKaam last asked about (so a plain "haan" closes it)
    lastQuestion: null,          // workerId whose message the owner hasn't answered yet
    scheduled: [],               // messages and reminders to deliver later: { id, chat, text, at, kind }
    lastInbound: {},             // chatId → ms (for 24h free-session tracking)
    cost: { free: 0, batched: 0 },
    simOffsetMs: 0, seq: 1, outbox: [],
  };
}

// ───────────────────────── helpers ─────────────────────────
const clone = (s) => ({
  ...s, workers: [...s.workers], tasks: s.tasks.map((t) => ({ ...t })), ledger: [...s.ledger],
  chats: Object.fromEntries(Object.entries(s.chats).map(([k, v]) => [k, [...v]])),
  pendingCash: { ...s.pendingCash }, pendingPick: { ...(s.pendingPick || {}) }, scheduled: [...(s.scheduled || [])], lastAsked: { ...(s.lastAsked || {}) }, lastInbound: { ...s.lastInbound }, cost: { ...s.cost }, outbox: [],
});
const nextId = (s, p) => `${p}${s.seq++}`;
const workerById = (s, id) => s.workers.find((w) => w.id === id);
const remainingCash = (t) => Math.max(0, (t.cashDue || 0) - (t.collected || 0));
const OPEN = ['pending', 'overdue', 'delayed', 'partial', 'awaiting_cash', 'blocked'];

function isValidMs(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) && !Number.isNaN(new Date(ms).getTime());
}

function dueToMs(due, now) {
  if (!isValidMs(now)) return null;
  if (!due || due.hour === null || due.hour === undefined) {
    if (due && due.dayOffset) {
      const d = new Date(now);
      d.setDate(d.getDate() + due.dayOffset);
      return d.getTime();
    }
    return now;
  }
  const d = new Date(now);
  d.setDate(d.getDate() + (due.dayOffset || 0));
  d.setHours(due.hour, due.minute || 0, 0, 0);
  if (!due.dayOffset && d.getTime() < now) d.setDate(d.getDate() + 1); // "11 baje" said at 2pm → tomorrow
  return d.getTime();
}
function msToText(ms, now) {
  if (!isValidMs(ms) || !isValidMs(now)) return '';
  const a = new Date(now), b = new Date(ms);
  const dayOffset = Math.round((new Date(b).setHours(0, 0, 0, 0) - new Date(a).setHours(0, 0, 0, 0)) / 864e5);
  return dueToText({ dayOffset, hour: b.getHours(), minute: b.getMinutes() });
}

// chat: 'owner' | workerId ; from: 'owner' | 'worker' | 'bot'
function say(s, chat, text, now, { kind = 'info', costTag = null, speak = true, meta = {} } = {}) {
  let tag = costTag;
  if (!tag) tag = s.lastInbound[chat] && now - s.lastInbound[chat] < SESSION_MS ? 'free' : 'batched';
  s.cost[tag === 'free' ? 'free' : 'batched']++;
  const msg = { id: nextId(s, 'm'), chat, from: 'bot', text, at: now, kind, costTag: tag, ...meta };
  s.chats[chat] = [...(s.chats[chat] || []), msg];
  if (speak) s.outbox.push(msg);
  return msg;
}
function heard(s, chat, from, text, now, meta = {}) {
  s.lastInbound[chat] = now;
  s.chats[chat] = [...(s.chats[chat] || []), { id: nextId(s, 'm'), chat, from, text, at: now, ...meta }];
}

function echoDraft(d, now) {
  const parts = [d.worker?.name || '?'];
  if (d.customer) parts.push(d.customer);
  if (d.description && !['Delivery + cash', 'Cash collection', 'Kaam', 'Delivery'].includes(d.description)) parts.push(imperative(d.description.replace(/^(Delivery|Pickup): /, '')));
  if (d.dueSaid !== false) {
    const whenText = msToText(d.dueMs, now);
    if (whenText) parts.push(whenText);
  }
  if (d.amount) parts.push(`${formatINR(d.amount)} cash`);
  return `${parts.join(', ')}. ${['Sahi hai?', 'Theek hai na?', 'Bhej doon?'][(d.raw || '').length % 3]}`;
}
const imperative = (x) => (x || '').replace(/\b(lekar|leke|le) (aaye|aayega|aaega|aao|aaiye)\b/g, '$1 aana')
  .replace(/(लेकर|लेके|ले) (आएगा|आयेगा|आए|आये|आओ|आइए)(?=\s|$)/gu, '$1 आना');
function workerTaskText(t, now) {
  const bits = [`${t.workerName} bhai,`];
  const bringing = /^Pickup/.test(t.description || '') || /(^|\s)(lana|lani|laana|lekar|leke|le aana|le aao|uthana|लाना|लानी|लेकर|लेके|ले आना)(\s|$)/.test(t.description || '');
  if (t.customer) bits.push(bringing ? `${t.customer} se` : `${t.customer} ke yahan`);
  const said = t.dueSaid !== false;
  if (t.description && !['Delivery + cash', 'Cash collection', 'Kaam', 'Delivery'].includes(t.description)) bits.push(imperative(t.description.replace(/^(Delivery|Pickup): /, '')) + (said ? ',' : '.'));
  if (said) {
    const whenText = msToText(t.due, now);
    if (whenText) bits.push(whenText + ' tak.');
  }
  if (t.cashDue) bits.push(`${formatINR(t.cashDue)} cash lena hai.`);
  return bits.join(' ');
}
function latestOpenTask(s, workerId) {
  const open = s.tasks.filter((t) => t.workerId === workerId && OPEN.includes(t.status));
  return open.sort((a, b) => b.createdAt - a.createdAt)[0] || null;
}
function logCash(s, t, amount, now) {
  if (!amount) return;
  t.collected = (t.collected || 0) + amount;
  s.ledger.push({ id: nextId(s, 'l'), taskId: t.id, workerId: t.workerId, workerName: t.workerName,
    customer: t.customer, amount, at: now, highCash: amount >= HIGH_CASH });
}

// ───────────────────────── owner ─────────────────────────
function onOwner(s, { text, now, sttConfidence, latencyMs }) {
  heard(s, 'owner', 'owner', text, now, { latencyMs });
  const p = parseOwner(text, { workers: s.workers });
  const d = s.draft;

  // several tasks waiting for one "haan"
  if (d && d.multi) {
    if (p.intent === 'yes') {
      s.draft = null;
      d.multi.forEach((x) => createTask(s, x, now, { quiet: true }));
      return say(s, 'owner', vary(s, [`Ji, ${listNames2(d.multi.map((x) => x.worker.name))} ko kaam bata diya.`, `Ho gaya. ${listNames2(d.multi.map((x) => x.worker.name))}, sabko unka kaam pahuncha diya.`]), now, { kind: 'ok' });
    }
    if (p.intent === 'no') { s.draft = null; return say(s, 'owner', 'Koi baat nahi, rehne diya. Ek-ek karke bata dijiye.', now); }
    if (p.intent !== 'new_task') return say(s, 'owner', `${echoMulti(d.multi, now)} Haan ya nahi boliye.`, now, { kind: 'confirm' });
    s.draft = null;   // a fresh instruction replaces the waiting list
  }

  // several workers in one sentence → several tasks
  const parts = p.intent === 'new_task' ? splitByWorkers(text, s.workers) : null;
  if (parts) {
    const drafts = parts.map((part) => {
      const q = parseOwner(part.text, { workers: s.workers });
      return { worker: part.worker, customer: q.customer, amount: q.amount, description: q.description, items: q.items, due: q.due, shorthand: q.shorthand, raw: part.text };
    });
    const lastDue = drafts.at(-1).due;
    drafts.forEach((x) => { if (!x.due && lastDue) x.due = lastDue; x.dueSaid = !!(x.due && (x.due.hour != null || x.due.dayOffset)); x.dueMs = dueToMs(x.due, now); delete x.due; });
    s.draft = { multi: drafts };
    return say(s, 'owner', echoMulti(drafts, now), now, { kind: 'confirm' });
  }

  // owner → worker plain message
  if (p.intent === 'relay') {
    let w = p.worker;
    if (!w && p.newWorker) w = addWorker(s, p.newWorker);
    if (!w) return say(s, 'owner', askWho(s, s.draft), now, { kind: 'ask' });
    const at = p.due ? dueToMs(p.due, now) : 0;
    if (at > now + 60 * 1000) {
      s.scheduled.push({ id: nextId(s, 'sc'), chat: w.id, text: `Maalik: ${p.message}`, at, kind: 'relay', to: w.name });
      return say(s, 'owner', vary(s, [`Ji, ${msToText(at, now)} ${w.name} ko bata dunga.`, `Theek hai, ${w.name} ko ${msToText(at, now)} yaad se bol dunga.`]), now, { kind: 'ok' });
    }
    say(s, w.id, `Maalik: ${p.message}`, now, { kind: 'relay' });
    return say(s, 'owner', vary(s, [`Ji, ${w.name} ko bata diya.`, `${w.name} tak baat pahuncha di.`, `Bol diya ${w.name} ko.`]), now, { kind: 'ok' });
  }
  if (p.intent === 'remind_self') {
    if (!p.due) return say(s, 'owner', 'Zaroor. Kab yaad dilaun? Jaise "shaam 6 baje yaad dilana ki GST bharna hai".', now, { kind: 'ask' });
    const at = dueToMs(p.due, now);
    s.scheduled.push({ id: nextId(s, 'sc'), chat: 'owner', text: `Yaad dilana tha: ${p.message}`, at, kind: 'reminder', to: 'aapko' });
    return say(s, 'owner', vary(s, [`Ji, ${msToText(at, now)} yaad dila dunga.`, `Pakka, ${msToText(at, now)} bata dunga.`]), now, { kind: 'ok' });
  }
  if (p.intent === 'thanks' && !d) return say(s, 'owner', vary(s, ['Ji, koi baat nahi! Aur kuch ho to boliye.', 'Ji, hamesha haazir. Aur koi kaam?']), now, { kind: 'ok' });
  if (p.intent === 'help' && !d) {
    return say(s, 'owner', 'Ji, main aapke karigaron ka kaam sambhalta hoon. Boliye kisko kya karna hai aur kitna cash lena hai, main unhe awaaz mein bata dunga. Unka jawab aur paise ka hisaab aapko sunaunga. Kabhi bhi puchiye "kya chal raha hai".', now, { kind: 'ok' });
  }
  if (p.intent === 'greet' && !d) {
    const h = new Date(now).getHours();
    const ramram = /ram ram|राम राम/.test(normalize(text));
    const hello = ramram ? 'Ram Ram ji!' : h < 12 ? 'Namaste ji, suprabhat!' : h < 17 ? 'Namaste ji!' : 'Namaste ji, shubh sandhya!';
    const open = s.tasks.filter((t) => t.status !== 'done').length;
    const tail = open ? ` Abhi ${open} kaam chal rahe hain. Kuch naya dena hai?` : ' Bataiye, aaj kya kaam karwana hai?';
    return say(s, 'owner', hello + tail, now, { kind: 'ok' });
  }
  if (p.intent === 'start') return say(s, 'owner', 'Ji boliye. Kisko dena hai, kya karna hai, aur paise lene hain to kitne?', now, { kind: 'ask' });
  if (p.intent === 'status' && !d) return say(s, 'owner', statusText(s, p.worker), now, { kind: 'summary' });

  // owner answering a worker's question ("haan de do", "nahi, kal")
  const qw = s.lastQuestion && workerById(s, s.lastQuestion);
  if (qw && !d && (p.intent === 'yes' || p.intent === 'no' || p.intent === 'unclear' || p.intent === 'correction'
      || (p.intent === 'new_task' && !p.worker && !p.newWorker && !p.workerSuggestion))) {
    s.lastQuestion = null;
    say(s, qw.id, `Maalik ne kaha: ${text.trim()}`, now, { kind: 'relay' });
    return say(s, 'owner', vary(s, [`Ji, ${qw.name} ko bata diya.`, `${qw.name} ko aapka jawab pahuncha diya.`]), now, { kind: 'ok' });
  }

  if (d && d.needs === 'detail') {
    if (p.intent === 'no') { s.draft = null; return say(s, 'owner', 'Theek hai, rehne diya.', now); }
    if (p.intent === 'yes' || (p.intent === 'unclear' && normalize(text).replace(/[^a-z0-9ऀ-ॿ]/g, '').length < 2)) return say(s, 'owner', `${d.worker.name} ke liye: ${vagueAsk(d) || 'thoda bataiye, kya karna hai?'}`, now, { kind: 'ask' });
    if (!(p.intent === 'new_task' && p.worker && p.worker.id !== d.worker.id)) {
      mergeDetail(s, d, text, now);
      return say(s, 'owner', echoDraft(d, now), now, { kind: 'confirm' });
    }
  }
  const oneWord = normalize(text).split(' ').filter(Boolean);
  if (d && !d.worker && !d.newWorker && oneWord.length === 1 && looksLikeName(oneWord[0], s.workers)) {
    d.newWorker = /^[a-z]/.test(oneWord[0]) ? oneWord[0][0].toUpperCase() + oneWord[0].slice(1) : oneWord[0];
    return say(s, 'owner', `${d.newWorker} naya hai kya? "Haan" boliye to unhe bhi jod leta hoon.`, now, { kind: 'ask' });
  }
  if (d && !d.worker && !d.workerSuggestion && !d.newWorker && (p.intent === 'unclear' || (p.intent === 'new_task' && !p.worker && !p.customer && p.amount === null))) {
    d.asked = (d.asked || 0) + 1;
    if (d.asked >= 2) { s.draft = null; return say(s, 'owner', 'Chaliye, abhi rehne dete hain. Jab chahein, karigar ka naam lekar kaam bata dijiye.', now, { kind: 'warn' }); }
    return say(s, 'owner', `${askWho(s, s.draft)} Ya "cancel" boliye.`, now, { kind: 'ask' });
  }
  if (d && d.worker && p.intent === 'unclear') return say(s, 'owner', `${echoDraft(d, now)} Haan ya nahi boliye.`, now, { kind: 'confirm' });
  if (d) {
    if (p.intent === 'yes') {
      if (!d.worker && d.newWorker) {
        const nm = normalize(d.newWorker);
        d.worker = addWorker(s, d.newWorker); d.newWorker = null;
        if (d.description) d.description = d.description.split(' ').filter((w) => normalize(w) !== nm).join(' ') || 'Kaam';
        const ask1 = vagueAsk(d);
        if (ask1) { d.needs = 'detail'; return say(s, 'owner', `${d.worker.name} ke liye: ${ask1}`, now, { kind: 'ask' }); }
        return say(s, 'owner', echoDraft(d, now), now, { kind: 'confirm' });
      }
      if (!d.worker && d.workerSuggestion) { d.worker = { id: d.workerSuggestion.id, name: d.workerSuggestion.name }; d.workerSuggestion = null; return say(s, 'owner', echoDraft(d, now), now, { kind: 'confirm' }); }
      if (!d.worker) { d.asked = (d.asked || 0) + 1; if (d.asked >= 2) { s.draft = null; return say(s, 'owner', 'Chaliye, abhi rehne dete hain. Jab chahein, karigar ka naam lekar kaam bata dijiye.', now, { kind: 'warn' }); } return say(s, 'owner', `${askWho(s, s.draft)} Ya "cancel" boliye.`, now, { kind: 'ask' }); }
      return createTask(s, d, now);
    }
    if (p.intent === 'no') {
      if (d.workerSuggestion || d.newWorker) { d.workerSuggestion = null; d.newWorker = null; return say(s, 'owner', askWho(s, s.draft), now, { kind: 'ask' }); }
      s.draft = null;
      return say(s, 'owner', vary(s, ['Theek hai, rehne diya.', 'Koi baat nahi, cancel kar diya.']), now);
    }
    const fieldsOnly = p.intent === 'new_task' && !p.customer && !p.items && ['Kaam', 'Delivery + cash', 'Cash collection'].includes(p.description);
    if (p.intent === 'correction' || (fieldsOnly && (p.worker || p.amount !== null || p.due))) {
      const nd = { ...d };
      if (p.amount !== null) nd.amount = p.amount;
      if (p.due) { nd.dueMs = dueToMs(p.due, now); nd.dueSaid = true; }
      if (p.worker) { nd.worker = p.worker; nd.workerSuggestion = null; }
      nd.corrected = true;
      s.draft = nd;
      if (!nd.worker) return say(s, 'owner', askWho(s, s.draft), now, { kind: 'ask' });
      const askD = !d.worker ? vagueAsk(nd) : null;
      if (askD) { nd.needs = 'detail'; return say(s, 'owner', `${nd.worker.name} ke liye: ${askD}`, now, { kind: 'ask' }); }
      return say(s, 'owner', `${vary(s, ['Achha, badal diya.', 'Theek, sudhaar diya.'])} ${echoDraft(nd, now)}`, now, { kind: 'confirm', meta: { correctedFrom: p.amountCorrectedFrom } });
    }
  }

  if (p.intent === 'correction' && !d) return say(s, 'owner', 'Pehle kaam bata dijiye: kisko, kya, kitna cash.', now, { kind: 'ask' });
  if (p.intent === 'yes' || p.intent === 'no') return say(s, 'owner', 'Ji, bataiye kya karwana hai?', now, { kind: 'ask' });
  if (p.intent === 'unclear') {
    const heardWords = normalize(text).replace(/[^a-z0-9ऀ-ॿ ]/g, '').trim();
    if (heardWords.length < 2) return say(s, 'owner', 'Maaf kijiye, awaaz saaf nahi aayi. Ek baar phir boliye?', now, { kind: 'warn' });
    return say(s, 'owner', vary(s, ['Maaf kijiye, ye samajh nahi aaya. Kaam dena ho to bas karigar ka naam aur kaam boliye.', 'Thoda phir se bataiye? Kisko, kya karna hai, bas itna kaafi hai.']), now, { kind: 'warn' });
  }

  // new task draft
  if (d && d.worker) say(s, 'owner', `Pichla kaam (${d.worker.name}${d.customer ? ', ' + d.customer : ''}) abhi nahi bheja, naya le raha hoon.`, now, { kind: 'warn', speak: false });
  const draft = { worker: p.worker, workerSuggestion: p.workerSuggestion, newWorker: p.newWorker, customer: p.customer, amount: p.amount,
    description: p.description, items: p.items, shorthand: p.shorthand, dueMs: dueToMs(p.due, now), dueSaid: !!(p.due && (p.due.hour != null || p.due.dayOffset)),
    corrected: !!p.amountCorrectedFrom, raw: text };
  s.draft = draft;
  if (!p.worker && p.workerSuggestion) return say(s, 'owner', `${p.workerSuggestion.name} kaha aapne, ya ${cap(p.workerSuggestion.heard)}?`, now, { kind: 'ask' });
  if (!p.worker && p.newWorker) return say(s, 'owner', `${p.newWorker} naya hai kya? "Haan" boliye to unhe bhi jod leta hoon.`, now, { kind: 'ask' });
  const ask0 = vagueAsk(draft);
  if (ask0) { draft.needs = 'detail'; return say(s, 'owner', `${draft.worker.name} ke liye: ${ask0}`, now, { kind: 'ask' }); }
  if (!p.worker) return say(s, 'owner', askWho(s, s.draft), now, { kind: 'ask' });
  return say(s, 'owner', echoDraft(draft, now), now, { kind: 'confirm', meta: { correctedFrom: p.amountCorrectedFrom, shorthand: p.shorthand } });
}
const cap = (w) => w[0].toUpperCase() + w.slice(1);
// A human doesn't say the same sentence every time. Deterministic: picks by message count, so replays match.
const vary = (s, options) => options[(s.seq || 0) % options.length];
function statusText(s, worker) {
  const ts = s.tasks.filter((t) => !worker || t.workerId === worker.id);
  if (!ts.length) return worker ? `${worker.name} ko abhi koi kaam nahi diya.` : 'Abhi tak koi kaam nahi diya gaya.';
  const done = ts.filter((t) => t.status === 'done');
  const open = ts.filter((t) => t.status !== 'done');
  const label = (t) => `${worker ? '' : t.workerName + ' '}${t.customer ? t.customer + ' wala' : ((t.description || 'kaam').replace(/^(Delivery|Pickup): /, ''))}${t.status === 'blocked' ? ' (ruka)' : t.status === 'partial' ? ` (${formatINR(Math.max(0, t.cashDue - t.collected))} baaki)` : t.status === 'overdue' ? ' (late)' : ''}`;
  let out = !open.length ? (done.length === 1 ? "Jo kaam diya tha, ho gaya." : `Sab ${done.length} kaam ho gaye.`) : !done.length ? `Abhi koi kaam poora nahi hua, ${open.length === 1 ? 'ek kaam chal raha hai' : open.length + ' chal rahe hain'}:` : `${done.length} ho gaye, ${open.length} abhi baaki:`;
  if (open.length) out += ` ${open.slice(0, 3).map(label).join(', ')}${open.length > 3 ? ` aur ${open.length - 3}` : ''}.`;
  const cash = s.ledger.filter((l) => !worker || l.workerId === worker.id).reduce((a, l) => a + l.amount, 0);
  if (cash) out += ` ${formatINR(cash)} cash aaya.`;
  return worker ? `${worker.name}: ${out}` : out;
}

function addWorker(s, name) {
  const base = normalize(name).replace(/[^a-z0-9\u0900-\u097f]/g, '') || 'karigar';
  let id = base, k = 2; while (s.workers.some((w) => w.id === id)) id = base + k++;
  const w = { id, name, aliases: [normalize(name)] };
  s.workers = [...s.workers, w];
  s.chats[id] = s.chats[id] || [];
  say(s, 'owner', `${name} ko apne karigaron mein jod liya.`, Date.now(), { kind: 'ok', speak: false });
  return { id, name };
}
function askWho(s, d) {
  const desc = ` ${normalize((d && d.description) || '').replace(/^(delivery|pickup): /, '')} `;
  if (d && (/^Pickup/.test(d.description || '') || / (lana|lani|laana|le aana|le aao|uthana|लाना|ले आना) /.test(desc))) return 'Ji, kisko bhejun saman lene?';
  if (d && (/^Delivery/.test(d.description || '') || / (dena|de aana|pahunchana|bhejna|देना) /.test(desc))) return 'Ji, kisko bhejun dene ke liye?';
  if (d && d.amount) return `Ji, ${formatINR(d.amount)} lene kisko bhejun?`;
  if (d && d.customer) return `Ji, ${d.customer} ke yahan kisko bhejun?`;
  return 'Ji, ye kaam kisko doon?';
}

const listNames2 = (n) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} aur ${n.at(-1)}` : n[0]);
function echoMulti(list, now) {
  const part = (x) => {
    const bits = [x.worker.name];
    if (x.customer) bits.push(x.customer);
    if (x.description && !['Delivery + cash', 'Cash collection', 'Kaam', 'Delivery'].includes(x.description)) bits.push(x.description.replace(/^(Delivery|Pickup): /, ''));
    if (x.amount) bits.push(formatINR(x.amount));
    return bits.join(', ');
  };
  const sameDue = list[0].dueMs !== null && list.every((x) => x.dueMs === list[0].dueMs);
  const whenText = sameDue && list[0].dueSaid !== false ? msToText(list[0].dueMs, now) : '';
  return `${list.length} kaam: ${list.map(part).join('; ')}${whenText ? `; ${whenText} tak` : ''}. Sahi hai?`;
}

// "saman lana", "maal dena", "jao" — a person would ask what / where before sending this.
const PLACEHOLDER = new Set(['saman', 'samaan', 'maal', 'kuch', 'cheez', 'chiz', 'item', 'सामान', 'माल', 'कुछ', 'चीज़', 'चीज']);
const GENERIC = new Set([...PLACEHOLDER, 'lana', 'laana', 'lani', 'le', 'aana', 'aao', 'ana', 'dena', 'de', 'dene', 'pahunchana', 'pahuchana', 'bhejna',
  'karna', 'kar', 'kaam', 'jao', 'jana', 'jaana', 'hai', 'uthana', 'leke', 'lekar', 'ko', 'se', 'लाना', 'ले', 'आना', 'देना', 'दे', 'करना', 'जाओ', 'जाना', 'है', 'काम']);
function vagueAsk(d) {
  if (!d.worker || d.customer || d.items || d.amount) return null;
  const words = normalize((d.description || '').replace(/^(Delivery|Pickup): /, '')).split(' ').filter(Boolean);
  if (words.length && !words.every((w) => GENERIC.has(w))) return null;
  const desc = ` ${words.join(' ')} `;
  if (/ (lana|laana|lani|le|aana|uthana|लाना|ले|आना) /.test(desc) || d.description === 'Pickup') return 'Kya saman lana hai, aur kahan se?';
  if (/ (dena|de|pahunchana|pahuchana|bhejna|देना|दे) /.test(desc) || d.description === 'Delivery') return 'Kya dena hai, aur kise?';
  if (/ (jao|jana|jaana|जाओ|जाना) /.test(desc)) return 'Kahan jaana hai?';
  return 'Thoda bataiye, kya karna hai?';
}
function mergeDetail(s, d, text, now) {
  const q = parseOwner(text, { workers: s.workers });
  if (q.customer) d.customer = q.customer;
  if (q.amount !== null) d.amount = q.amount;
  if (q.due) { d.dueMs = dueToMs(q.due, now); d.dueSaid = true; }
  // the words that say WHAT: items, or the reply without the customer / time / fillers
  const custWord = q.customer ? normalize(q.customer).split(' ')[0] : null;
  const DROP = new Set(['ki', 'ka', 'ke', 'se', 'ko', 'dukaan', 'dukan', 'yahan', 'ghar', 'ji', 'की', 'का', 'के', 'से', 'को', 'दुकान', 'जी', 'yaha', ',',
    'baje', 'बजे', 'rs', 'cash', 'कैश', 'rupaye', 'रुपये', 'tak', 'तक', 'hai', 'है']);
  const all = normalize(text).split(' ').filter(Boolean);
  const moneyWords = new Set(q.amount !== null ? [String(q.amount), 'lena', 'लेना'] : []);
  const toks = all.filter((w, i) => w !== custWord && !DROP.has(w) && !moneyWords.has(w)
    && !(/^\d+$/.test(w) && ['baje', 'बजे'].includes(all[i + 1])) && !(q.due && ['aaj', 'kal', 'parso', 'subah', 'shaam', 'dopahar', 'raat', 'आज', 'कल', 'सुबह', 'शाम'].includes(w)));
  while (toks.length && ['aur', 'और'].includes(toks.at(-1))) toks.pop();
  const what = toks.join(' ');
  const verb = normalize((d.description || '').replace(/^(Delivery|Pickup): /, '')).split(' ').filter((w) => !PLACEHOLDER.has(w)).join(' ');
  if (what) d.description = `${what}${verb && !what.includes(verb) ? ' ' + verb : ''}`.trim();
  d.needs = null;
  return d;
}

function createTask(s, d, now, { quiet = false } = {}) {
  const t = { id: nextId(s, 't'), workerId: d.worker.id, workerName: d.worker.name, customer: d.customer,
    description: d.description, cashDue: d.amount || 0, collected: 0, due: d.dueMs, dueSaid: d.dueSaid !== false, status: 'pending',
    nudged: false, highCash: (d.amount || 0) >= HIGH_CASH, shorthand: d.shorthand, createdAt: now,
    history: [{ at: now, event: 'created', by: 'owner' }] };
  s.tasks.push(t);
  s.draft = null;
  if (!quiet) say(s, 'owner', vary(s, [`Ji, ${t.workerName} ko bata diya.`, `Ho gaya, ${t.workerName} tak pahuncha diya.`, `${t.workerName} ko bhej diya. Hone par batata hoon.`]), now, { kind: 'ok' });
  say(s, t.workerId, workerTaskText(t, now), now, { kind: 'task', costTag: s.lastInbound[t.workerId] && now - s.lastInbound[t.workerId] < SESSION_MS ? 'free' : 'batched', meta: { taskId: t.id } });
  return t;
}

// ───────────────────────── worker ─────────────────────────
// ── which task is the worker talking about? ──
const BULK = new Set(normList(['sab', 'saare', 'sare', 'saara', 'sabhi', 'sabhee', 'sab ke sab', 'सब', 'सारे', 'सारा', 'सभी']));
const ORDINAL = { pehla: 0, pahla: 0, pehle: 0, 'पहला': 0, 'पहले': 0, doosra: 1, dusra: 1, doosre: 1, 'दूसरा': 1, 'दूसरे': 1, teesra: 2, tisra: 2, 'तीसरा': 2, chautha: 3, 'चौथा': 3 };
const CASH_FULL = normList(['cash', 'paisa', 'paise', 'paise bhi', 'कैश', 'पैसा', 'पैसे', 'payment', 'पेमेंट']);
function normList(a) { return a.map((x) => normalize(x)); }
function tokensOf(text) { return normalize(text).split(' ').filter(Boolean); }
function customerKeys(t) {
  if (!t.customer) return [];
  const w = normalize(t.customer).split(' ')[0];
  const keys = [w];
  if (/^[a-z]/.test(w)) { try { keys.push(normalize(toDevanagari(w))); } catch { /* ignore */ } }
  return keys;
}
const mentions = (t, toks) => customerKeys(t).some((k) => toks.includes(k));
const openTasksOf = (s, workerId) => s.tasks.filter((t) => t.workerId === workerId && OPEN.includes(t.status)).sort((a, b) => a.createdAt - b.createdAt);
const taskName = (t) => t.customer ? t.customer : (t.description && !['Kaam', 'Delivery + cash'].includes(t.description) ? t.description.replace(/^Delivery: /, '') : 'kaam');
const listNames = (ts) => { const n = ts.map(taskName); return n.length > 1 ? `${n.slice(0, -1).join(', ')} ya ${n.at(-1)}` : n[0]; };

function onWorker(s, { workerId, text, now, sttConfidence, latencyMs }) {
  const w = workerById(s, workerId);
  if (!w) return;
  heard(s, workerId, 'worker', text, now, { latencyMs });

  // 1) waiting for a high-cash "haan" (single task or bulk)
  const pc = s.pendingCash[workerId];
  if (pc) {
    const p0 = parseWorker(text, { expected: 0 });
    if (pc.bulk) {
      if (p0.intent === 'yes') { delete s.pendingCash[workerId]; return applyBulkCash(s, workerId, pc.bulk, now); }
      if (p0.intent === 'no' || p0.amount !== null) { delete s.pendingCash[workerId]; pc.bulk.forEach(({ taskId }) => { const t = s.tasks.find((x) => x.id === taskId); if (t) t.status = 'awaiting_cash'; }); return askNextCash(s, workerId, now, 'Theek hai, ek-ek karke bataiye.'); }
    } else {
      const task = s.tasks.find((t) => t.id === pc.taskId);
      if (task) {
        if (p0.intent === 'yes') { delete s.pendingCash[workerId]; return applyCash(s, task, pc, now); }
        if (p0.amount !== null) { const r = classifyCash(task, p0.amount, pc.followUpDayOffset); s.pendingCash[workerId] = { ...r, taskId: task.id }; return say(s, workerId, cashConfirm(task, p0.amount), now, { kind: 'confirm' }); }
        if (p0.intent === 'no') { delete s.pendingCash[workerId]; return say(s, workerId, 'Theek hai, kitna cash mila? Phir se boliye.', now, { kind: 'ask' }); }
      }
    }
    delete s.pendingCash[workerId];
  }

  const open = openTasksOf(s, workerId);
  if (isThanks(text) && !s.pendingCash[workerId]) return say(s, workerId, `Koi baat nahi ${w.name} bhai!`, now, { kind: 'ok' });
  if (isGreeting(text)) {
    const ramram = /ram ram|राम राम/.test(normalize(text));
    return say(s, workerId, `${ramram ? 'Ram Ram' : 'Namaste'} ${w.name} bhai! ${open.length ? `Aapke ${open.length} kaam baaki hain.` : 'Abhi koi kaam nahi hai, aayega to bataunga.'}`, now, { kind: 'ok' });
  }
  const probeW = parseWorker(text, { expected: 0 });
  const wordsN = tokensOf(text).length;
  const forward = (mentionsOwner(text) && !['done', 'partial_cash', 'blocker', 'delay', 'cash_report'].includes(probeW.intent))
    || (isQuestion(text) && wordsN >= 3 && !['done', 'partial_cash', 'cash_report'].includes(probeW.intent))
    || (!open.length && wordsN >= 2 && !['yes', 'no'].includes(probeW.intent));
  if (forward && !s.pendingPick[workerId]) {
    s.lastQuestion = workerId;
    say(s, 'owner', `${w.name} keh raha hai: "${text.trim()}"`, now, { kind: 'relay' });
    return say(s, workerId, vary(s, ['Theek hai, maalik tak baat pahuncha di. Jawab aate hi bataunga.', 'Maalik ko bata diya. Jaise hi jawab aaye, sunaunga.']), now, { kind: 'ok' });
  }
  if (!open.length) return say(s, workerId, 'Abhi koi kaam baaki nahi hai. Maalik ko kuch kehna ho to bol dijiye.', now);
  const toks = tokensOf(text);
  let routedText = text;
  let task = null;

  // 2) answering our "Kaunsa kaam?"
  const pick = s.pendingPick[workerId];
  if (pick) {
    const byName = open.filter((t) => mentions(t, toks));
    const ord = toks.map((t) => ORDINAL[t]).find((x) => x !== undefined);
    const choice = byName.length === 1 ? byName[0] : (ord !== undefined ? pick.order?.map((id) => open.find((t) => t.id === id)).filter(Boolean)[ord] : null);
    if (choice) { task = choice; routedText = pick.text; delete s.pendingPick[workerId]; }
    else if (!toks.some((t) => BULK.has(t))) {
      const p1 = parseWorker(text, { expected: 0 });
      if (p1.intent === 'no') { delete s.pendingPick[workerId]; return say(s, workerId, 'Theek hai. Jab ho jaaye, customer ka naam lekar bata dena.', now); }
      if (p1.intent === 'unclear' || p1.intent === 'yes') return say(s, workerId, `Customer ka naam boliye: ${listNames(open)}?`, now, { kind: 'ask' });
      delete s.pendingPick[workerId];   // it's a fresh report; route it below
    }
  }

  // 3) "sab ho gaye" — close everything (except the ones named as pending)
  if (!task && toks.some((t) => BULK.has(t)) && open.length > 1) {
    const pb = parseWorker(routedText, { expected: 0 });
    if (['done', 'cash_report', 'partial_cash', 'yes'].includes(pb.intent) || /ho gay|हो गए|हो गये|complete|done/.test(normalize(routedText))) {
      return handleBulk(s, workerId, open, routedText, now);
    }
  }

  // 4) named customer → that task
  if (!task) {
    const byName = open.filter((t) => mentions(t, toks));
    if (byName.length >= 1) task = byName.at(-1);
  }
  // 5) only one open task, or the one we just asked about, or the one waiting for cash
  if (!task) {
    const probe = parseWorker(text, { expected: 0 });
    const asked = open.find((t) => t.id === s.lastAsked[workerId]);
    const waitingCash = open.filter((t) => t.status === 'awaiting_cash');
    if (open.length === 1) task = open[0];
    else if (waitingCash.length && probe.amount !== null) task = waitingCash[0];
    else if (asked) task = asked;
    else if (['unclear'].includes(probe.intent)) return say(s, workerId, 'Kaam ho gaya ya koi dikkat hai? Customer ka naam lekar boliye.', now, { kind: 'ask' });
    else {
      s.pendingPick[workerId] = { text, order: open.map((t) => t.id) };
      return say(s, workerId, `Kaunsa wala, bhai? ${listNames(open)}?`, now, { kind: 'ask' });
    }
  }

  delete s.lastAsked[workerId];
  let p = parseWorker(routedText, { expected: remainingCash(task) });
  // a plain "haan" right after BolKaam asked "ho gaya kya?" means done
  if (p.intent === 'yes') p = { ...p, intent: 'done' };

  switch (p.intent) {
    case 'blocker': {
      task.status = 'blocked';
      task.history.push({ at: now, event: 'blocker', note: p.reason });
      s.lastQuestion = workerId;
      say(s, workerId, vary(s, ['Theek hai, maalik ko bata diya. Wahi batayenge aage kya karna hai.', 'Koi baat nahi, maalik ko khabar kar di.']), now);
      return say(s, 'owner', `${task.workerName} bata raha hai: "${p.reason}". ${task.customer ? task.customer + ' wala kaam' : 'Kaam'} ruka hua hai.`, now, { kind: 'alert', meta: { taskId: task.id } });
    }
    case 'delay': {
      const old = task.due;
      task.due = p.newDue ? dueToMs(p.newDue, now) : Math.max(now, task.due) + 60 * 60 * 1000;
      task.status = 'delayed'; task.nudged = false;
      task.history.push({ at: now, event: 'delay', from: old, to: task.due });
      say(s, workerId, vary(s, [`Koi baat nahi, ${msToText(task.due, now)} tak kar dena.`, `Theek hai, time ${msToText(task.due, now)} kar diya. Dhyan se aana.`]), now);
      return say(s, 'owner', `${task.workerName} thoda late hai, ab ${msToText(task.due, now)} tak pahunchega. Reminder bhi aage kar diya.`, now, { kind: 'info', meta: { taskId: task.id } });
    }
    case 'partial_cash':
    case 'done':
    case 'cash_report': {
      const rem = remainingCash(task);
      if (p.intent === 'done' && p.fullCash && rem > 0) p = { ...p, amount: rem };
      if (p.intent === 'done' && p.amount === null) {
        if (rem > 0) { task.status = 'awaiting_cash'; s.lastAsked[workerId] = task.id; return say(s, workerId, `${vary(s, ['Shabaash!', 'Badhiya!'])} ${task.customer || 'Customer'} se kitna cash mila?`, now, { kind: 'ask' }); }
        return applyCash(s, task, { amount: 0, intent: 'done' }, now);
      }
      const r = classifyCash(task, p.amount, p.followUpDayOffset);
      if (p.amount >= HIGH_CASH) {
        s.pendingCash[workerId] = { ...r, taskId: task.id };
        return say(s, workerId, cashConfirm(task, p.amount), now, { kind: 'confirm', meta: { highCash: true } });
      }
      return applyCash(s, task, r, now);
    }
    case 'working':
      return say(s, workerId, vary(s, ['Theek hai, aaram se. Ho jaaye to bata dena.', 'Achha. Ho jaaye to ek baar bol dena.']), now, { kind: 'ok' });
    case 'no':
      return say(s, workerId, 'Theek hai. Koi dikkat ho to bata dena, main time par yaad dila dunga.', now, { kind: 'ok' });
    case 'yes':
      return say(s, workerId, vary(s, ['Kaam ho gaya, ya koi dikkat aa gayi?', 'Batao bhai, kaam hua ya kuch atka hai?']), now, { kind: 'ask' });
    default:
      return say(s, workerId, vary(s, ['Kaam ho gaya, ya koi dikkat aa gayi?', 'Batao bhai, kaam hua ya kuch atka hai?']), now, { kind: 'ask' });
  }
}

// Exact money check before anything goes into the khata: from whom, how much, full or short.
function cashConfirm(task, amount) {
  const who = task.customer || 'customer';
  const due = remainingCash(task);
  const tail = '"Haan" bolo to khate mein likh dunga, galat ho to sahi amount bolo.';
  if (due > 0 && amount === due) return `${who} se poore ${formatINR(amount)} cash haath mein aa gaye? Gin liye? ${tail}`;
  if (due > 0 && amount < due) return `${who} se ${formatINR(amount)} mile aur ${formatINR(due - amount)} baaki rahe, theek? ${tail}`;
  if (due > 0 && amount > due) return `Lena tha ${formatINR(due)}, aap ${formatINR(amount)} bol rahe ho, yaani ${formatINR(amount - due)} zyada. Sahi hai? ${tail}`;
  return `${who} se ${formatINR(amount)} cash mile? ${tail}`;
}

function classifyCash(task, amount, followUpDayOffset) {
  const rem = remainingCash(task);
  if (rem > 0 && amount < rem) return { amount, intent: 'partial_cash', remaining: rem - amount, followUpDayOffset: followUpDayOffset || 1 };
  return { amount, intent: 'done' };
}

function applyCash(s, task, r, now) {
  logCash(s, task, r.amount, now);
  if (r.intent === 'partial_cash') {
    const d = new Date(now); d.setDate(d.getDate() + (r.followUpDayOffset || 1)); d.setHours(11, 0, 0, 0);
    task.status = 'partial'; task.due = d.getTime(); task.nudged = false;
    task.history.push({ at: now, event: 'partial', amount: r.amount, remaining: remainingCash(task) });
    if (!r.amount) {
      say(s, task.workerId, `Theek hai. ${formatINR(remainingCash(task))} baaki likh liya, ${msToText(task.due, now)} yaad dila dunga.`, now, { kind: 'ok' });
      return say(s, 'owner', `${task.workerName} ne ${task.customer ? task.customer + ' ka' : ''} kaam kar diya, par ${formatINR(remainingCash(task))} abhi nahi mile. ${cap(msToText(task.due, now))} yaad dila dunga.`, now, { kind: 'info', meta: { taskId: task.id } });
    }
    say(s, task.workerId, `${formatINR(r.amount)} likh liya. ${formatINR(remainingCash(task))} baaki hai, ${msToText(task.due, now)} yaad dila dunga.`, now, { kind: 'ok' });
    return say(s, 'owner', `${task.workerName} ko ${task.customer || 'customer'} se ${formatINR(r.amount)} mile, ${formatINR(remainingCash(task))} baaki hai. ${cap(msToText(task.due, now))} phir yaad dilaunga.`, now, { kind: 'info', meta: { taskId: task.id } });
  }
  task.status = 'done';
  task.history.push({ at: now, event: 'done', amount: r.amount });
  say(s, task.workerId, r.amount ? vary(s, [`Shabaash ${task.workerName} bhai! ${formatINR(r.amount)} likh liya.`, `Badhiya kaam. ${formatINR(r.amount)} note ho gaya.`]) : vary(s, [`Shabaash ${task.workerName} bhai!`, 'Badhiya, kaam ho gaya.']), now, { kind: 'ok' });
  const m = say(s, 'owner', `${task.workerName} ne ${task.customer ? task.customer + ' ka' : 'apna'} kaam kar diya${r.amount ? `, ${formatINR(r.amount)} bhi mil gaye (${task.workerName} ne gin ke confirm kiya)` : ''}.`, now, { kind: 'ok', meta: { taskId: task.id } });
  if (s.tasks.some((t) => t.workerId === task.workerId && t.status === 'awaiting_cash')) askNextCash(s, task.workerId, now);
  return m;
}

function askNextCash(s, workerId, now, prefix = '') {
  const next = s.tasks.find((t) => t.workerId === workerId && t.status === 'awaiting_cash');
  if (!next) return null;
  s.lastAsked[workerId] = next.id;
  return say(s, workerId, `${prefix ? prefix + ' ' : ''}${taskName(next)} se kitna cash mila?`, now, { kind: 'ask' });
}

function handleBulk(s, workerId, open, text, now) {
  const toks = tokensOf(text);
  const except = open.filter((t) => mentions(t, toks));
  const closing = open.filter((t) => !except.includes(t));
  const nt = ` ${normalize(text)} `;
  const fullCash = CASH_FULL.some((c) => nt.includes(` ${c} `)) && /mil|मिल|de diy|दे दि|aa gay|आ गए/.test(nt);
  const noCash = closing.filter((t) => remainingCash(t) === 0);
  const withCash = closing.filter((t) => remainingCash(t) > 0);

  noCash.forEach((t) => { t.status = 'done'; t.history.push({ at: now, event: 'done', bulk: true }); });
  except.forEach((t) => {
    const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(11, 0, 0, 0);
    t.due = d.getTime(); t.status = 'delayed'; t.nudged = false; t.history.push({ at: now, event: 'delay', bulk: true });
  });

  const exceptText = except.length ? ` ${listNames(except).replace(' ya ', ' aur ')} wala kal.` : '';
  if (withCash.length && fullCash) {
    const bulk = withCash.map((t) => ({ taskId: t.id, amount: remainingCash(t) }));
    const total = bulk.reduce((a, b) => a + b.amount, 0);
    if (noCash.length) say(s, 'owner', `${workerById(s, workerId).name} ne ${listNames(noCash).replace(' ya ', ' aur ')} wala kaam kar diya.`, now, { kind: 'ok' });
    if (total >= HIGH_CASH) {
      s.pendingCash[workerId] = { bulk };
      const each = withCash.map((t) => `${taskName(t)} se ${formatINR(remainingCash(t))}`);
      const line = each.length === 1 ? `${each[0]} poore cash haath mein aa gaye?` : `${listNames2(each)}, kul ${formatINR(total)} cash haath mein aa gaye?`;
      return say(s, workerId, `${line} Gin liye? "Haan" bolo to khate mein likh dunga.${exceptText}`, now, { kind: 'confirm', meta: { highCash: true } });
    }
    return applyBulkCash(s, workerId, bulk, now, exceptText);
  }
  withCash.forEach((t) => { t.status = 'awaiting_cash'; });
  const closedNames = `${closing.length} kaam ho gaye.`;
  say(s, 'owner', `${workerById(s, workerId).name} ke ${closing.length} kaam ho gaye${except.length ? `, ${listNames(except).replace(' ya ', ' aur ')} wala kal` : ''}.`, now, { kind: 'ok' });
  if (withCash.length) return askNextCash(s, workerId, now, `Shabaash, ${closedNames}${exceptText} Ab cash bataiye:`);
  return say(s, workerId, `Shabaash bhai, ${closing.length} kaam ho gaye.${exceptText}`, now, { kind: 'ok' });
}

function applyBulkCash(s, workerId, bulk, now, exceptText = '') {
  let total = 0;
  bulk.forEach(({ taskId, amount }) => {
    const t = s.tasks.find((x) => x.id === taskId);
    if (!t) return;
    logCash(s, t, amount, now); total += amount;
    t.status = 'done'; t.history.push({ at: now, event: 'done', amount, bulk: true });
  });
  say(s, workerId, `Shabaash bhai! ${bulk.length} kaam ho gaye, ${formatINR(total)} likh liya.${exceptText}`, now, { kind: 'ok' });
  return say(s, 'owner', `${workerById(s, workerId).name} ke ${bulk.length} kaam ho gaye, kul ${formatINR(total)} mile.`, now, { kind: 'ok' });
}

// ───────────────────────── time ─────────────────────────
function runScheduled(s, now) {
  const due = s.scheduled.filter((x) => x.at <= now);
  if (!due.length) return;
  s.scheduled = s.scheduled.filter((x) => x.at > now);
  due.forEach((x) => {
    if (x.chat !== 'owner' && !s.chats[x.chat]) return;
    say(s, x.chat, x.text, now, { kind: x.kind === 'reminder' ? 'alert' : 'relay', costTag: 'batched' });
    if (x.chat !== 'owner') say(s, 'owner', `${x.to} ko bata diya: "${x.text.replace(/^Maalik: /, '')}"`, now, { kind: 'ok', speak: false });
  });
}

function runDeadlines(s, now) {
  if (!isValidMs(now)) return;
  runScheduled(s, now);
  s.tasks.forEach((t) => {
    if (!['pending', 'delayed', 'partial'].includes(t.status) || t.nudged || !isValidMs(t.due) || t.due > now) return;
    t.nudged = true;
    if (t.dueSaid === false && t.status === 'pending') {   // no deadline was given: a friendly check-in, not "late"
      t.history.push({ at: now, event: 'checkin' });
      s.lastAsked[t.workerId] = t.id;
      say(s, t.workerId, `${t.workerName} bhai, ${t.customer ? t.customer + ' wala' : 'woh'} kaam kaisa chal raha hai? Ho gaya ho to bata dena.`, now, { kind: 'nudge', costTag: 'batched' });
      return;
    }
    if (t.status !== 'partial') t.status = 'overdue';
    t.history.push({ at: now, event: 'nudge' });
    const ask = t.status === 'partial'
      ? `${t.workerName} bhai, ${t.customer || 'customer'} se ${formatINR(remainingCash(t))} baaki the. Mil gaye kya?`
      : `${t.workerName} bhai, ${t.customer ? t.customer + ' wala' : 'woh'} kaam ho gaya kya?`;
    s.lastAsked[t.workerId] = t.id;
    say(s, t.workerId, ask, now, { kind: 'nudge', costTag: 'batched' });
    say(s, 'owner', `${t.workerName} ka ${t.customer ? t.customer + ' wala ' : ''}kaam time par nahi hua, maine use yaad dila diya.`, now, { kind: 'warn', costTag: 'batched', speak: false, meta: { taskId: t.id } });
  });
}

export function selectSummary(s) {
  const t = s.tasks;
  const done = t.filter((x) => x.status === 'done').length;
  const blocked = t.filter((x) => x.status === 'blocked').length;
  const collected = s.ledger.reduce((a, l) => a + l.amount, 0);
  const pendingCash = t.filter((x) => x.status !== 'done').reduce((a, x) => a + remainingCash(x), 0);
  return { total: t.length, done, open: t.length - done - blocked, blocked, collected, pendingCash,
    highCashCount: s.ledger.filter((l) => l.highCash).length, cost: s.cost };
}

function onSummary(s, now) {
  const m = selectSummary(s);
  let text = `Aaj ka hisaab: ${m.total} kaam diye, ${m.done} ho gaye, ${m.open} baaki.`;
  if (m.blocked) text += ` ${m.blocked} mein dikkat aayi.`;
  text += ` ${formatINR(m.collected)} cash collect hua`;
  text += m.pendingCash ? `, ${formatINR(m.pendingCash)} lena baaki hai.` : '. Sab hisaab saaf hai.';
  return say(s, 'owner', text, now, { kind: 'summary', costTag: 'batched' });
}

// ───────────────────────── reducer ─────────────────────────
// Crash-proof wrapper: if anything inside throws, the app keeps the previous state
// and tells the user to repeat — it never shows a white screen or saves bad data.
export function taskReducer(state, action) {
  try {
    return coreReducer(state, action);
  } catch (err) {
    try { console.error('[BolKaam] recovered from error:', err); } catch { /* ignore */ }
    const s = { ...state, outbox: [] };
    const chat = action?.workerId && state?.chats?.[action.workerId] ? action.workerId : 'owner';
    const msg = { id: `err${Date.now()}`, chat, from: 'bot', text: 'Samajh nahi aaya, ek baar phir boliye.', at: Date.now(), kind: 'warn', costTag: 'free' };
    s.chats = { ...state.chats, [chat]: [...(state.chats?.[chat] || []), msg] };
    s.outbox = [msg];
    return s;
  }
}

function isValidState(s) {
  return s && Array.isArray(s.tasks) && Array.isArray(s.ledger) && s.chats && typeof s.chats === 'object'
    && Array.isArray(s.workers) && s.chats.owner && typeof s.seq === 'number';
}

function coreReducer(state, action) {
  if (!isValidState(state)) state = createInitialState();
  if (!state.pendingPick || !state.lastAsked || state.lastQuestion === undefined || !state.scheduled) state = { ...state, pendingPick: state.pendingPick || {}, lastAsked: state.lastAsked || {}, lastQuestion: state.lastQuestion ?? null, scheduled: state.scheduled || [] };
  if (!action || typeof action !== 'object') return state;
  if (action.type === ACTIONS.RESET) return createInitialState(state?.workers);
  if ((action.type === ACTIONS.OWNER_UTTERANCE || action.type === ACTIONS.WORKER_UTTERANCE) && typeof action.text !== 'string') {
    action = { ...action, text: String(action.text ?? '') };
  }
  if (typeof action.text === 'string' && action.text.length > 500) action = { ...action, text: action.text.slice(0, 500) };
  const s = clone(state);
  const rawNow = action.now === undefined ? Date.now() : action.now;
  const now = isValidMs(rawNow) ? rawNow + s.simOffsetMs : NaN;
  switch (action.type) {
    case ACTIONS.OWNER_UTTERANCE: onOwner(s, { ...action, now }); break;
    case ACTIONS.WORKER_UTTERANCE: onWorker(s, { ...action, now }); break;
    case ACTIONS.ADVANCE_TIME: {
      let ms = action.ms || 0;
      if (action.toNextDue) {
        const next = [...s.tasks.filter((t) => ['pending', 'delayed', 'partial'].includes(t.status) && !t.nudged && isValidMs(t.due)).map((t) => t.due), ...s.scheduled.map((x) => x.at)].sort((a, b) => a - b)[0];
        if (next) ms = Math.max(0, next - now) + 60 * 1000;
      }
      s.simOffsetMs += ms;
      runDeadlines(s, now + ms);
      break;
    }
    case ACTIONS.TICK: runDeadlines(s, now); break;
    case ACTIONS.EVENING_SUMMARY: onSummary(s, now); break;
    default: return state;
  }
  return s;
}

// ───────────────────────── persistence ─────────────────────────
export function loadState() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = { ...JSON.parse(raw), outbox: [] };
    return isValidState(s) ? s : null;      // corrupted save → start fresh instead of crashing
  } catch { return null; }
}
export function saveState(state) {
  try { globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ ...state, outbox: [] })); } catch { /* storage full or blocked — app keeps working */ }
}
export function clearState() { try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch { /* ignore */ } }
