// speechEngine.js — safe, low-latency voice I/O on the browser's built-in Web Speech API.
// No keys, no server. Never throws: on Firefox / no mic / denied permission it reports a
// friendly Hinglish error and the UI falls back to the text box.
//
// Latency tricks built in:
//  • push-to-talk: stop() is called on button release, so we don't wait for silence detection
//  • interim results stream to the UI while the person is still speaking
//  • if the browser ends without a "final" result, we use the last interim (saves failed takes)
//  • voices are pre-loaded at startup; speak() cancels any queued audio first

import { applySelfCorrections, mergeSegments } from './bolkaamParser.js';

const W = typeof window !== 'undefined' ? window : undefined;
const Recognition = W && (W.SpeechRecognition || W.webkitSpeechRecognition);
const synth = W && W.speechSynthesis;

export const isSTTSupported = () => !!Recognition;
export const isTTSSupported = () => !!synth;
export const now = () => (W?.performance ? W.performance.now() : Date.now());

export const ERROR_TEXT = {
  unsupported: 'Is browser mein voice nahi chalega — Chrome use kariye ya neeche type kariye.',
  'not-allowed': 'Mic ki permission dijiye (address bar mein 🔒 → Microphone → Allow).',
  'service-not-allowed': 'Mic ki permission dijiye.',
  'no-speech': 'Kuch sunai nahi diya — button dabakar boliye.',
  'audio-capture': 'Mic nahi mila — mic lagaiye ya type kariye.',
  network: 'Internet check kariye — ya neeche type kariye.',
  aborted: '',
  timeout: 'Awaaz saaf nahi aayi, ek baar phir boliye.',
};

// ───────────────────────── TTS ─────────────────────────
let voices = [];
let voicesReady = null;

export function preloadVoices() {
  if (!synth) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const grab = () => { voices = synth.getVoices(); if (voices.length) resolve(voices); };
    grab();
    synth.addEventListener?.('voiceschanged', grab);
    setTimeout(() => resolve(voices = synth.getVoices()), 1500);
  });
  return voicesReady;
}

export function pickVoice(lang = 'hi-IN') {
  const v = voices.length ? voices : synth?.getVoices() || [];
  const base = lang.split('-')[0];
  return v.find((x) => x.lang === lang && /google/i.test(x.name))
    || v.find((x) => x.lang === lang)
    || v.find((x) => x.lang?.startsWith(base))
    || v.find((x) => x.lang === 'en-IN')
    || null;
}

// "₹4,500" → "4500 rupaye" so the Hindi voice reads money naturally; strip emojis.
// ───────────────────────── Hinglish → Devanagari (for natural Hindi voice) ─────────────────────────
// Bot text stays Roman Hinglish on screen. Before speaking with a Hindi voice we convert it to
// Devanagari, so it sounds like a local speaker — not an English voice reading Hindi words.
const DEVA_WORDS = {
  raju: 'राजू', sonu: 'सोनू', mohan: 'मोहन', ko: 'को', bhej: 'भेज', diya: 'दिया', diye: 'दिए', sahi: 'सही', hai: 'है', hain: 'हैं',
  badal: 'बदल', ye: 'ये', kaam: 'काम', kisko: 'किसको', dena: 'देना', ya: 'या', cancel: 'कैंसल', boliye: 'बोलिए', theek: 'ठीक',
  kar: 'कर', naya: 'नया', jaise: 'जैसे', awaaz: 'आवाज़', saaf: 'साफ़', nahi: 'नहीं', aayi: 'आई', ek: 'एक', baar: 'बार', phir: 'फिर',
  pehle: 'पहले', kya: 'क्या', kitna: 'कितना', cash: 'कैश', ke: 'के', ka: 'का', ki: 'की', yahan: 'यहाँ', tak: 'तक', lena: 'लेना',
  aaj: 'आज', kal: 'कल', parso: 'परसों', subah: 'सुबह', dopahar: 'दोपहर', shaam: 'शाम', raat: 'रात', baje: 'बजे', abhi: 'अभी',
  aapke: 'आपके', paas: 'पास', koi: 'कोई', shabaash: 'शाबाश', customer: 'कस्टमर', se: 'से', mila: 'मिला', mile: 'मिले', note: 'नोट',
  liya: 'लिया', baaki: 'बाकी', yaad: 'याद', dilaunga: 'दिलाऊँगा', maalik: 'मालिक', bata: 'बता', time: 'टाइम', wala: 'वाला',
  ruka: 'रुका', late: 'लेट', ab: 'अब', reminder: 'रिमाइंडर', aage: 'आगे', badha: 'बढ़ा', 'follow-up': 'फॉलो-अप', follow: 'फॉलो',
  up: 'अप', lagaya: 'लगाया', mil: 'मिल', gaye: 'गए', the: 'थे', update: 'अपडेट', hua: 'हुआ', maine: 'मैंने', dila: 'दिला',
  complete: 'कम्प्लीट', din: 'दिन', pending: 'पेंडिंग', mein: 'में', dikkat: 'दिक्कत', collect: 'कलेक्ट', ho: 'हो', gaya: 'गया',
  delivery: 'डिलीवरी', pickup: 'पिकअप', bori: 'बोरी', cement: 'सीमेंट', rupaye: 'रुपये', lakh: 'लाख', hazaar: 'हज़ार', crore: 'करोड़',
  ji: 'जी', aur: 'और', phir: 'फिर', boliye: 'बोलिए', saath: 'साथ', godown: 'गोडाउन', dukaan: 'दुकान', band: 'बंद', thi: 'थी',
  bank: 'बैंक', cheque: 'चेक', jama: 'जमा', karna: 'करना', jaldi: 'जल्दी', kholna: 'खोलना', maal: 'माल', deliver: 'डिलीवर',
  sharma: 'शर्मा', gupta: 'गुप्ता', verma: 'वर्मा', mishra: 'मिश्रा', patel: 'पटेल', agarwal: 'अग्रवाल', singh: 'सिंह',
  jawab: 'जवाब', de: 'दे', raha: 'रहा', rahi: 'रही', aap: 'आप', call: 'कॉल', kariye: 'करिए', karo: 'करो', dekh: 'देख', jao: 'जाओ',
  peti: 'पेटी', carton: 'कार्टन', packet: 'पैकेट', order: 'ऑर्डर', payment: 'पेमेंट', bill: 'बिल', site: 'साइट', gaadi: 'गाड़ी',
  traffic: 'ट्रैफिक', pahunch: 'पहुँच', jaunga: 'जाऊँगा', sirf: 'सिर्फ', aadha: 'आधा', kuch: 'कुछ', sunai: 'सुनाई',
  button: 'बटन', sambhalta: 'संभालता', karigaron: 'कारीगरों', haazir: 'हाज़िर', hamesha: 'हमेशा', sunaunga: 'सुनाऊँगा', dilana: 'दिलाना', namaste: 'नमस्ते', suprabhat: 'सुप्रभात', shubh: 'शुभ', sandhya: 'संध्या', ram: 'राम', bhejun: 'भेजूँ', lene: 'लेने', doon: 'दूँ',
  karwana: 'करवाना', kaafi: 'काफ़ी', itna: 'इतना', chal: 'चल', rahe: 'रहे', aapke: 'आपके', dete: 'देते', hain: 'हैं', chahein: 'चाहें', bhai: 'भाई', achha: 'अच्छा', zaroor: 'ज़रूर', pakka: 'पक्का', maaf: 'माफ़', kijiye: 'कीजिए', paaya: 'पाया', thoda: 'थोड़ा',
  rehne: 'रहने', chaliye: 'चलिए', pahuncha: 'पहुँचा', di: 'दी', khabar: 'ख़बर', wahi: 'वही', batayenge: 'बताएँगे', aage: 'आगे', dhyan: 'ध्यान',
  aana: 'आना', aaram: 'आराम', badhiya: 'बढ़िया', atka: 'अटका', batao: 'बताओ', likh: 'लिख', saaf: 'साफ़', baaki: 'बाकी', sunaunga: 'सुनाऊँगा',
  jaise: 'जैसे', karigaron: 'कारीगरों', unhe: 'उन्हें', bhi: 'भी', leta: 'लेता', hoon: 'हूँ', sabko: 'सबको', unka: 'उनका', sudhaar: 'सुधार', pahunchega: 'पहुँचेगा', dunga: 'दूँगा', dilana: 'दिलाना', tha: 'था', karigar: 'कारीगर', boliye: 'बोलिए', gst: 'जीएसटी', bharna: 'भरना', khol: 'खोल', ne: 'ने', kaha: 'कहा', bhej: 'भेज', jawab: 'जवाब', aate: 'आते', hi: 'ही', bataunga: 'बताऊँगा', kehna: 'कहना',
  ho: 'हो', karigar: 'कारीगर', list: 'लिस्ट', jod: 'जोड़', doon: 'दूँ', naam: 'नाम', chhod: 'छोड़', bina: 'बिना', pichla: 'पिछला',
  jaise: 'जैसे', chai: 'चाय', aao: 'आओ', aa: 'आ', jaye: 'जाए', khatam: 'ख़त्म', maang: 'माँग', rahe: 'रहे', dabakar: 'दबाकर', aaya: 'आया', samajh: 'समझ', ok: 'ओके', haan: 'हाँ', batch: 'बैच', free: 'फ्री', task: 'टास्क',
};
const CONS = { kh: 'ख', gh: 'घ', chh: 'छ', ch: 'च', jh: 'झ', th: 'थ', dh: 'ध', ph: 'फ', bh: 'भ', sh: 'श', k: 'क', g: 'ग', c: 'क',
  j: 'ज', t: 'ट', d: 'ड', n: 'न', p: 'प', f: 'फ़', b: 'ब', m: 'म', y: 'य', r: 'र', l: 'ल', v: 'व', w: 'व', s: 'स', h: 'ह', z: 'ज़', q: 'क', x: 'क्स' };
const VOW = [['aa', 'आ', 'ा'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ee', 'ई', 'ी'], ['ii', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['uu', 'ऊ', 'ू'],
  ['a', 'अ', ''], ['i', 'इ', 'ि'], ['u', 'उ', 'ु'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो']];
const CONS_KEYS = Object.keys(CONS).sort((a, b) => b.length - a.length);

// Phonetic fallback for words not in the dictionary (customer names, task words).
export function romanToDeva(word) {
  const w = word.toLowerCase();
  let out = '', i = 0, prevCons = false;
  while (i < w.length) {
    const c = CONS_KEYS.find((k) => w.startsWith(k, i));
    if (c) { if (prevCons) out += '्'; out += CONS[c]; prevCons = true; i += c.length; continue; }
    const v = VOW.find(([k]) => w.startsWith(k, i));
    if (v) {
      const atEnd = i + v[0].length >= w.length;
      if (prevCons) out += v[0] === 'a' && atEnd && w.length > 2 ? 'ा' : v[2];
      else out += v[1];
      prevCons = false; i += v[0].length; continue;
    }
    out += w[i]; prevCons = false; i++;
  }
  return out;
}

export function toDevanagari(text = '') {
  return String(text).replace(/[A-Za-z][A-Za-z-]*/g, (word) => {
    const k = word.toLowerCase();
    if (DEVA_WORDS[k]) return DEVA_WORDS[k];
    if (k.includes('-')) return k.split('-').map((p) => DEVA_WORDS[p] || romanToDeva(p)).join('-');
    return romanToDeva(k);
  });
}

// 200000 → "2 lakh", 4500 → "4 hazaar 500", 12500000 → "1 crore 25 lakh" (Indian system, never "thousand"/"dollar")
export function indianAmount(n) {
  n = Math.round(Number(n) || 0);
  if (n < 1000) return String(n);
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const hazaar = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${crore} crore`);
  if (lakh) parts.push(`${lakh} lakh`);
  if (hazaar) parts.push(`${hazaar} hazaar`);
  if (n) parts.push(String(n));
  return parts.join(' ');
}

// script 'deva' → for a Hindi voice (numbers stay digits: the Hindi voice reads 4500 as "चार हज़ार पाँच सौ").
// script 'latn' → for an English/Indian-English voice (amounts spelled the Indian way: "4 hazaar 500").
export function toSpeech(text = '', { script = 'latn' } = {}) {
  let t = String(text)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[“”"]/g, '')
    .replace(/\$/g, '');
  if (script === 'deva') {
    return toDevanagari(t.replace(/₹\s?([\d,]+)/g, (_, n) => `${indianAmount(n.replace(/,/g, ''))} rupaye`)).replace(/\s+/g, ' ').trim();
  }
  return t
    .replace(/₹\s?([\d,]+)/g, (_, n) => `${indianAmount(n.replace(/,/g, ''))} rupaye`)
    .replace(/\$/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[“”"]/g, '')
    .trim();
}

/** Speak text. Resolves when finished (or after a safety timeout). Never rejects. */
export function speak(text, { lang = 'hi-IN', rate = 1.05, pitch = 1, onStart } = {}) {
  return new Promise((resolve) => {
    if (!synth || !text) return resolve(false);
    try {
      synth.cancel();
      const v = pickVoice(lang);
      const hindiVoice = !!v && /^hi/i.test(v.lang);
      const u = new SpeechSynthesisUtterance(toSpeech(text, { script: hindiVoice ? 'deva' : 'latn' }));
      u.lang = hindiVoice ? v.lang : (v?.lang || lang); u.rate = rate; u.pitch = pitch;
      if (v) u.voice = v;
      const safety = setTimeout(() => resolve(true), Math.min(15000, 1500 + text.length * 90));
      u.onstart = () => onStart?.();
      u.onend = u.onerror = () => { clearTimeout(safety); resolve(true); };
      synth.speak(u);
    } catch { resolve(false); }
  });
}

/** Speak a list of messages one after another (e.g. state.outbox). */
export async function speakQueue(messages = [], opts) {
  for (const m of messages) await speak(typeof m === 'string' ? m : m.text, opts);
}

export const stopSpeaking = () => { try { synth?.cancel(); } catch { /* ignore */ } };

// ───────────────────────── STT (push-to-talk) ─────────────────────────
/**
 * const ptt = createPushToTalk({ lang:'hi-IN', onInterim, onFinal, onError, onState })
 * mic button: onPointerDown → ptt.start(); onPointerUp → ptt.stop()
 * onFinal({ transcript, confidence, latencyMs })  // latencyMs = release → final text
 *
 * Every recording is its own session. A session's timers and late browser events can never
 * touch the next session (that was the "works 3-4 times, then 'sunai nahi diya'" bug).
 */
export function createPushToTalk({ lang = 'hi-IN', onInterim, onFinal, onError, onState, onActivity } = {}) {
  if (!Recognition) {
    return { supported: false, start: () => onError?.('unsupported', ERROR_TEXT.unsupported), stop() {}, abort() {}, get listening() { return false; } };
  }
  const MAX_EMPTY_RESTARTS = 6;
  let sid = 0, current = null, listening = false;

  function clearRecHandlers(r) {
    if (!r) return;
    r.onresult = r.onerror = r.onend = r.onstart = null;
    r.onsoundstart = r.onsoundend = r.onspeechstart = r.onspeechend = null;
  }

  function retire(sess) {
    if (!sess) return;
    sess.dead = true;
    clearTimeout(sess.guard);
    clearTimeout(sess.restartTimer);
    clearRecHandlers(sess.rec);
    try { sess.rec?.abort(); } catch { /* ignore */ }
  }

  function start() {
    if (current && !current.dead && !current.delivered && !current.releaseAt && listening) return;
    // a released recording still waiting for its final text is delivered now, never dropped
    if (current && current.releaseAt && !current.delivered && !current.dead) {
      current.finish(mergeSegments(current.committed, current.currentChunk), current.lastConfidence);
    }
    retire(current);
    stopSpeaking();
    const sess = {
      id: ++sid, rec: null, committed: '', currentChunk: '', lastInterim: '', lastConfidence: 0,
      delivered: false, releaseAt: 0, guard: null, restartTimer: null, dead: false, fatalError: false,
      emptyRestarts: 0, sound: false, speech: false,
    };
    current = sess;

    const finish = (transcript, confidence = 0) => {
      if (sess.delivered || sess.dead) return;
      sess.delivered = true;
      clearTimeout(sess.guard);
      clearTimeout(sess.restartTimer);
      clearRecHandlers(sess.rec);
      listening = false;
      onState?.('idle');
      onActivity?.({ sound: false, speech: false, pulse: 0 });
      const cleaned = applySelfCorrections((transcript || '').trim());
      if (!cleaned) { onError?.('no-speech', ERROR_TEXT['no-speech']); return; }
      onFinal?.({ transcript: cleaned, confidence, latencyMs: sess.releaseAt ? Math.round(now() - sess.releaseAt) : 0 });
    };
    sess.finish = finish;

    const attachAndStart = () => {
      if (sess.dead || sess.delivered || sess.fatalError) return;
      const r = new Recognition();
      sess.rec = r;
      r.lang = lang; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;

      r.onsoundstart = () => { if (!sess.dead) { sess.sound = true; onActivity?.({ sound: true, speech: sess.speech, pulse: 0 }); } };
      r.onsoundend = () => { if (!sess.dead) { sess.sound = false; onActivity?.({ sound: false, speech: sess.speech, pulse: 0 }); } };
      r.onspeechstart = () => { if (!sess.dead) { sess.speech = true; onActivity?.({ sound: true, speech: true, pulse: Date.now() }); } };
      r.onspeechend = () => { if (!sess.dead) { sess.speech = false; onActivity?.({ sound: sess.sound, speech: false, pulse: 0 }); } };

      r.onresult = (e) => {
        if (sess.dead || sess.delivered) return;
        let finalText = '', interim = '', conf = 0;
        for (let i = 0; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) { finalText += res[0].transcript + ' '; conf = res[0].confidence; } else interim += res[0].transcript;
        }
        sess.currentChunk = (finalText + interim).trim();
        if (conf) sess.lastConfidence = conf;
        if (sess.currentChunk) sess.emptyRestarts = 0;
        const combined = mergeSegments(sess.committed, sess.currentChunk);
        sess.lastInterim = combined;
        onInterim?.(applySelfCorrections(combined));
        onActivity?.({ sound: true, speech: true, pulse: Date.now() });
        if (sess.releaseAt && finalText && !interim) finish(combined, sess.lastConfidence);
      };
      r.onerror = (e) => {
        if (sess.delivered || sess.dead || e.error === 'aborted') return;
        if (e.error === 'no-speech' && (!sess.releaseAt || sess.lastInterim)) return;
        sess.fatalError = true;
        sess.delivered = true;
        clearTimeout(sess.guard);
        clearTimeout(sess.restartTimer);
        listening = false;
        onState?.('idle');
        onActivity?.({ sound: false, speech: false, pulse: 0 });
        onError?.(e.error, ERROR_TEXT[e.error] ?? ERROR_TEXT.timeout);
      };
      r.onend = () => {
        if (sess.delivered || sess.dead || sess.fatalError) return;
        const hadChunk = !!sess.currentChunk;
        sess.committed = mergeSegments(sess.committed, sess.currentChunk);
        sess.currentChunk = '';
        sess.lastInterim = sess.committed;
        if (sess.releaseAt) {
          finish(sess.committed, sess.lastConfidence);
          return;
        }
        sess.emptyRestarts = hadChunk ? 0 : sess.emptyRestarts + 1;
        if (sess.emptyRestarts > MAX_EMPTY_RESTARTS) {
          finish(sess.committed, sess.lastConfidence);
          return;
        }
        clearRecHandlers(r);
        sess.restartTimer = setTimeout(() => {
          if (!sess.dead && !sess.delivered && !sess.releaseAt && !sess.fatalError) attachAndStart();
        }, 80);
      };

      try {
        r.start();
        if (!listening) { listening = true; onState?.('listening'); }
      } catch {
        sess.fatalError = true;
        sess.delivered = true;
        listening = false;
        onState?.('idle');
        onActivity?.({ sound: false, speech: false, pulse: 0 });
        onError?.('not-allowed', ERROR_TEXT['not-allowed']);
      }
    };

    attachAndStart();
  }

  function stop() {
    const sess = current;
    if (!sess || sess.delivered || sess.releaseAt) return;
    sess.releaseAt = now();
    clearTimeout(sess.restartTimer);
    onState?.('processing');
    onActivity?.({ sound: false, speech: false, pulse: 0 });
    try { sess.rec?.stop(); } catch { /* ignore */ }
    sess.guard = setTimeout(() => {
      if (sess.dead) return;
      try { sess.rec?.abort(); } catch { /* ignore */ }
      sess.finish(mergeSegments(sess.committed, sess.currentChunk), sess.lastConfidence);
    }, 1800);
  }

  return {
    supported: true, start, stop,
    abort: () => {
      if (current) {
        current.delivered = true;
        retire(current);
        listening = false;
        onState?.('idle');
        onActivity?.({ sound: false, speech: false, pulse: 0 });
      }
    },
    get listening() { return listening; },
  };
}

/** Quick check for the UI banner. */
export function voiceCapabilities() {
  return {
    stt: isSTTSupported(), tts: isTTSSupported(),
    secure: W ? (W.isSecureContext ?? true) : false,   // mic needs https or localhost
    hindiVoice: !!pickVoice('hi-IN') && pickVoice('hi-IN').lang.startsWith('hi'),
  };
}
