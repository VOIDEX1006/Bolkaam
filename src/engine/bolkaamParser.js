// bolkaamParser.js — BolKaam's on-device Hinglish brain.
// Pure functions, no network, no keys. Runs in <5ms per sentence.
// Handles Roman Hinglish ("Raju 5000 cash lena") AND Devanagari output
// from Chrome's hi-IN recogniser ("राजू 5000 कैश लेना").

// ───────────────────────── normalisation ─────────────────────────
const DEV_DIGITS = '०१२३४५६७८९';

export function normalize(text = '') {
  let t = String(text).toLowerCase();
  t = t.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
  t = t.replace(/़/g, '');            // drop nukta: हज़ार → हजार
  t = t.replace(/ँ/g, 'ं');      // chandrabindu → anusvara: हाँ → हां
  t = t.replace(/₹\s*/g, ' rs ');
  t = t.replace(/\brs\.?(?=\d)/g, 'rs ');
  t = t.replace(/(\d),(?=\d)/g, '$1');     // 5,000 / 1,50,000 → digits
  t = t.replace(/(\d)\s*k\b/g, '$1k');
  t = t.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
  t = t.replace(/[।|!?;"“”'‘’()\-–—]/g, ' ');
  t = t.replace(/,/g, ' , ');
  t = t.replace(/(\d)(?=(?!k\b)[a-zऀ-ॿ])/g, '$1 ');   // 5000rs → 5000 rs (keeps 5k)
  t = t.replace(/(\d{1,2}):(\d{2})/g, '$1 : $2');
  return t.replace(/\s+/g, ' ').trim();
}

const tokenize = (t) => t.split(' ').filter(Boolean);
const normList = (arr) => arr.map((p) => normalize(p));
const has = (padded, phrases) => phrases.some((p) => padded.includes(` ${p} `));

// ───────────────────────── vocabulary ─────────────────────────
const UNITS = {};
[
  [1, 'ek', 'एक'], [2, 'do', 'दो'], [3, 'teen', 'tin', 'तीन'], [4, 'char', 'chaar', 'चार'],
  [5, 'paanch', 'panch', 'पांच', 'पाच'], [6, 'chhe', 'chhah', 'cheh', 'छह', 'छः', 'छे'],
  [7, 'saat', 'सात'], [8, 'aath', 'आठ'], [9, 'nau', 'नौ'], [10, 'das', 'दस'],
  [11, 'gyarah', 'gyara', 'ग्यारह'], [12, 'barah', 'bara', 'बारह'], [13, 'terah', 'तेरह'],
  [14, 'chaudah', 'चौदह'], [15, 'pandrah', 'पंद्रह', 'पन्द्रह'], [16, 'solah', 'सोलह'],
  [17, 'satrah', 'सत्रह'], [18, 'atharah', 'अठारह'], [19, 'unnis', 'उन्नीस'],
  [20, 'bees', 'बीस'], [25, 'pachchis', 'pachis', 'पच्चीस'], [30, 'tees', 'तीस'],
  [40, 'chalis', 'chaalis', 'चालीस'], [50, 'pachas', 'pachaas', 'पचास'], [60, 'साठ'],
  [70, 'sattar', 'सत्तर'], [80, 'assi', 'अस्सी'], [90, 'nabbe', 'नब्बे'],
].forEach(([n, ...ws]) => normList(ws).forEach((w) => (UNITS[w] = n)));

const MULT = {};
[[100, 'sau', 'सौ'], [1000, 'hazaar', 'hazar', 'hajar', 'hajaar', 'हजार', 'हज़ार', 'thousand'],
 [100000, 'lakh', 'lac', 'लाख']].forEach(([n, ...ws]) => normList(ws).forEach((w) => (MULT[w] = n)));

const FIXED_FRAC = {};
[[1.5, 'dedh', 'डेढ़', 'डेढ'], [2.5, 'dhai', 'dhaai', 'ढाई']]
  .forEach(([n, ...ws]) => normList(ws).forEach((w) => (FIXED_FRAC[w] = n)));
const MODIFIER = {};
[[0.5, 'saade', 'sade', 'saadhe', 'साढ़े', 'साढे'], [-0.25, 'paune', 'पौने'], [0.25, 'sava', 'सवा']]
  .forEach(([n, ...ws]) => normList(ws).forEach((w) => (MODIFIER[w] = n)));

const TIME_WORDS = new Set(normList(['baje', 'bje', 'बजे', 'baj', 'o clock']));
const MONEY_AFTER = new Set(normList(['rs', 'rupaye', 'rupay', 'rupees', 'rupee', 'rupiya', 'रुपये', 'रुपए', 'रुपया', 'cash', 'कैश', 'nakad', 'नकद']));
const QTY_UNITS = new Set(normList(['bori', 'बोरी', 'bag', 'bags', 'carton', 'कार्टन', 'peti', 'पेटी', 'packet', 'पैकेट',
  'kilo', 'kg', 'किलो', 'piece', 'pcs', 'pc', 'dabba', 'डब्बा', 'box', 'litre', 'liter', 'लीटर', 'ton', 'टन', 'quintal', 'क्विंटल', 'trolley', 'ट्रॉली']));
const NUM_CONTEXT = new Set([...TIME_WORDS, ...MONEY_AFTER, ...QTY_UNITS]);

const CORRECTION = normList(['nahi', 'nahin', 'nhi', 'नहीं', 'नही', 'galat', 'गलत', 'matlab', 'मतलब', 'sorry', 'सॉरी', 'सोरी', 'actually', 'balki', 'बल्कि']);
const YES = new Set(normList(['haan', 'han', 'ha', 'haa', 'haanji', 'हां', 'हाँ', 'हा', 'sahi', 'सही', 'theek', 'thik', 'ठीक',
  'ok', 'okay', 'okk', 'confirm', 'yes', 'bilkul', 'बिल्कुल', 'बिलकुल', 'done']));
const NO = new Set(normList(['nahi', 'nahin', 'nhi', 'no', 'नहीं', 'नही', 'cancel', 'रद्द', 'mat', 'मत', 'galat', 'गलत']));

const DAY = { aaj: 0, आज: 0, kal: 1, कल: 1, parso: 2, parson: 2, परसों: 2, परसो: 2 };
const PERIOD = {};
[['am', 'subah', 'subha', 'सुबह', 'morning'], ['noon', 'dopahar', 'dophar', 'दोपहर'],
 ['pm', 'shaam', 'sham', 'शाम', 'evening'], ['night', 'raat', 'रात']]
  .forEach(([p, ...ws]) => normList(ws).forEach((w) => (PERIOD[w] = p)));

const ACT_DELIVER = normList(['deliver', 'delivery', 'डिलीवर', 'डिलीवरी', 'pahunchana', 'pahuchana', 'पहुंचाना', 'पहुँचाना',
  'de aana', 'de ana', 'दे आना', 'bhejna', 'भेजना', 'maal', 'माल', 'saman', 'samaan', 'सामान', 'chhodna', 'छोड़ना']);
const ACT_COLLECT = normList(['lena', 'le lena', 'लेना', 'ले लेना', 'collect', 'vasool', 'vasul', 'वसूल', 'le aana', 'ले आना', 'payment', 'पेमेंट']);
const ACT_PICKUP = normList(['uthana', 'उठाना', 'pickup', 'pick up', 'lana', 'laana', 'lani', 'laani', 'lane', 'laane', 'le aani', 'le aana', 'leke aana', 'le ke aana',
  'लाना', 'लानी', 'लाने', 'ले आना', 'ले आनी', 'उठानी', 'lekar aana', 'leke aana', 'lekar aao', 'lekar aaye', 'lekar aayega', 'lekar aaega',
  'le aaye', 'le aayega', 'le aaega', 'लेकर आना', 'लेके आना', 'लेकर आओ', 'लेकर आए', 'लेकर आये', 'लेकर आएगा', 'लेकर आयेगा', 'ले आए', 'ले आएगा', 'ले आयेगा']);

// Worker-reply vocab
const W_NEGATED_OK = normList(['koi dikkat nahi', 'कोई दिक्कत नहीं', 'no problem', 'koi problem nahi', 'कोई प्रॉब्लम नहीं', 'sab theek', 'सब ठीक']);
const W_DONE = normList(['ho gaya', 'ho gya', 'hogaya', 'ho gayi', 'ho gai', 'हो गया', 'हो गई', 'हो गयी', 'de diya', 'de diye', 'दे दिया',
  'दे दिए', 'kar diya', 'कर दिया', 'pahuncha diya', 'पहुंचा दिया', 'mil gaya', 'mil gaye', 'mil gye', 'मिल गया', 'मिल गए',
  'mila', 'मिला', 'mile', 'मिले', 'done', 'complete', 'ho chuka', 'हो चुका', 'khatam', 'खत्म', 'deliver ho', 'डिलीवर हो']);
const W_PARTIAL = normList(['baaki', 'baki', 'बाकी', 'bacha', 'बचा', 'sirf', 'सिर्फ', 'hi diye', 'ही दिए', 'hi diya', 'ही दिया',
  'adha', 'aadha', 'आधा', 'kal denge', 'कल देंगे', 'kal dega', 'कल देगा', 'baad mein', 'बाद में', 'thoda diya', 'थोड़ा दिया']);
const W_BLOCKER = normList(['band', 'बंद', 'ghar pe nahi', 'ghar par nahi', 'घर पे नहीं', 'घर पर नहीं', 'nahi mile', 'नहीं मिले',
  'mana', 'मना', 'refuse', 'kharab', 'खराब', 'puncture', 'पंचर', 'dikkat', 'दिक्कत', 'problem', 'प्रॉब्लम', 'pareshani',
  'परेशानी', 'galat address', 'गलत पता', 'phone nahi utha', 'फोन नहीं उठा', 'nahi utha', 'नहीं उठा', 'cancel', 'jhagda', 'झगड़ा',
  'accident', 'एक्सीडेंट', 'paisa nahi', 'पैसा नहीं', 'paise nahi', 'पैसे नहीं']);
const W_MONEY = normList(['paise', 'paisa', 'paisey', 'cash', 'payment', 'rokda', 'पैसे', 'पैसा', 'कैश', 'पेमेंट', 'रोकड़ा']);
const W_LATER = normList(['kal denge', 'kal dega', 'kal dunga', 'kal de denge', 'baad mein denge', 'baad mein dega', 'parso denge', 'parso dega',
  'kal dene', 'कल देंगे', 'कल देगा', 'बाद में देंगे', 'परसों देंगे', 'nahi mile', 'nahi mila', 'nahi diye', 'nahi diya', 'नहीं मिले', 'नहीं मिला', 'नहीं दिए', 'नहीं दिया']);
const W_REFUSE = normList(['mana', 'मना', 'refuse', 'jhagda', 'झगड़ा', 'dene se mana']);
const W_WORKING = normList(['kar raha', 'kar rahi', 'kar rahe', 'ho raha', 'chal raha', 'nikal gaya', 'nikal raha', 'ja raha', 'jaa raha', 'aa raha',
  'pahunch gaya', 'कर रहा', 'हो रहा', 'निकल गया', 'निकल रहा', 'जा रहा', 'आ रहा', 'पहुंच गया', 'on the way']);
const W_DELAY = normList(['traffic', 'ट्रैफिक', 'late', 'लेट', 'der', 'देर', 'jaam', 'जाम', 'pahunch jaunga', 'pahunchunga',
  'पहुंच जाऊंगा', 'पहुंचूंगा', 'raste mein', 'रास्ते में', 'thoda time', 'थोड़ा टाइम', 'ghante mein', 'घंटे में', 'minute mein', 'मिनट में',
  'abhi nahi', 'अभी नहीं', 'baad mein jaunga', 'बाद में जाऊंगा']);

export const DEFAULT_WORKERS = [
  { id: 'raju', name: 'Raju', aliases: ['raju', 'राजू', 'राजु', 'rajoo'] },
  { id: 'sonu', name: 'Sonu', aliases: ['sonu', 'सोनू', 'सोनु'] },
  { id: 'mohan', name: 'Mohan', aliases: ['mohan', 'मोहन'] },
];

const CUSTOMER_STOP = new Set(normList(['haan', 'han', 'ha', 'हां', 'हाँ', 'ok', 'sahi', 'theek', 'bhai', 'seth', 'सेठ', 'ji', 'जी', 'nahi', 'नहीं']));

// ───────────────────────── numbers ─────────────────────────
function readNumber(tokens, i) {
  let total = 0, cur = null, mod = 0, j = i, used = false, lastWasMult = false;
  while (j < tokens.length) {
    const tok = tokens[j], next = tokens[j + 1];
    const k = tok.match(/^(\d+(?:\.\d+)?)k$/);
    if (k) { total += parseFloat(k[1]) * 1000; used = true; j++; break; }
    if (/^\d+(\.\d+)?$/.test(tok)) {
      if (cur !== null) break;
      if (used && !lastWasMult) break;
      cur = parseFloat(tok); used = true; lastWasMult = false; j++; continue;
    }
    if (MODIFIER[tok] !== undefined && next && (UNITS[next] !== undefined || /^\d/.test(next))) {
      mod = MODIFIER[tok]; j++; continue;
    }
    if (FIXED_FRAC[tok] !== undefined && cur === null) {
      cur = FIXED_FRAC[tok]; used = true; lastWasMult = false; j++; continue;
    }
    if (UNITS[tok] !== undefined && cur === null && (!used || lastWasMult)) {
      if (MULT[next] !== undefined || NUM_CONTEXT.has(next) || mod) {
        cur = UNITS[tok]; used = true; lastWasMult = false; j++; continue;
      }
      break;
    }
    if (MULT[tok] !== undefined && (cur !== null || !used)) {
      total += ((cur ?? 1) + mod) * MULT[tok]; cur = null; mod = 0; used = true; lastWasMult = true; j++; continue;
    }
    break;
  }
  if (!used) return null;
  const rawValue = total + (cur !== null ? cur + mod : 0);
  return { value: Math.round(rawValue), raw: rawValue, start: i, end: j };
}

function findNumbers(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length;) {
    const n = readNumber(tokens, i);
    if (n) {
      const after = tokens[n.end], before = tokens[n.start - 1];
      let kind = 'plain';
      if (TIME_WORDS.has(after) || after === ':') kind = 'time';
      else if (QTY_UNITS.has(after)) kind = 'qty';
      else if (MONEY_AFTER.has(after) || before === 'rs') kind = 'money';
      out.push({ ...n, kind });
      i = n.end;
    } else i++;
  }
  return out;
}

function hasCorrectionBetween(tokens, a, b) {
  for (let i = a.end; i < b.start; i++) if (CORRECTION.includes(tokens[i])) return true;
  return false;
}

// Pick the cash amount, honouring mid-sentence fixes ("5000 nahi 4500").
function pickAmount(tokens, nums) {
  const cands = nums.filter((n) => n.kind === 'money' || (n.kind === 'plain' && n.value >= 50));
  if (!cands.length) return { amount: null, correctedFrom: null };
  for (let i = cands.length - 1; i > 0; i--) {
    if (hasCorrectionBetween(tokens, cands[i - 1], cands[i])) {
      return { amount: cands[i].value, correctedFrom: cands[i - 1].value };
    }
  }
  const strong = cands.filter((c) => c.kind === 'money');
  const pool = strong.length ? strong : cands;
  return { amount: pool.reduce((m, c) => (c.value > m.value ? c : m)).value, correctedFrom: null };
}

// ───────────────────────── time ─────────────────────────
function pickDue(tokens, nums) {
  let dayOffset = null, period = null;
  tokens.forEach((t) => {
    if (DAY[t] !== undefined) dayOffset = DAY[t];
    if (PERIOD[t]) period = PERIOD[t];
  });
  const times = nums.filter((n) => n.kind === 'time');
  let t = null, correctedFrom = null;
  if (times.length) {
    t = times[times.length - 1];
    if (times.length > 1 && hasCorrectionBetween(tokens, times[times.length - 2], t)) correctedFrom = times[times.length - 2].value;
  }
  if (!t && dayOffset === null && !period) return null;
  let hour = t ? Math.floor(t.raw ?? t.value) : null, minute = t && t.raw % 1 ? Math.round((t.raw % 1) * 60) : 0;
  if (t && tokens[t.end] === ':' && /^\d{2}$/.test(tokens[t.end + 1] || '')) minute = parseInt(tokens[t.end + 1], 10);
  if (t && tokens[t.start - 1] && MODIFIER[tokens[t.start - 1]] === 0.5) minute = 30;
  if (hour !== null) {
    if (period === 'pm' || period === 'night') { if (hour < 12) hour += 12; }
    else if (period === 'noon') { if (hour < 6) hour += 12; }
    else if (period === 'am') { if (hour === 12) hour = 0; }
    else if (hour >= 1 && hour <= 7) hour += 12;   // shop context: "5 baje" = 5 PM
  } else if (period) {
    hour = { am: 10, noon: 13, pm: 18, night: 20 }[period];
  }
  return { dayOffset: dayOffset ?? 0, hour, minute, hourCorrectedFrom: correctedFrom };
}

// ───────────────────────── names ─────────────────────────
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function findWorker(tokens, workers) {
  const hits = [];
  workers.forEach((w) => {
    const aliases = normList(w.aliases || [w.name]);
    tokens.forEach((t, i) => { if (aliases.includes(t)) hits.push({ i, w }); });
  });
  if (hits.length) {
    hits.sort((a, b) => a.i - b.i);
    let pick = hits[0];
    // "Raju nahi, Sonu" → Sonu
    for (let k = hits.length - 1; k > 0; k--) {
      const between = tokens.slice(hits[k - 1].i + 1, hits[k].i);
      if (between.some((t) => CORRECTION.includes(t))) { pick = hits[k]; break; }
    }
    return { worker: { id: pick.w.id, name: pick.w.name }, suggestion: null };
  }
  for (const w of workers) {
    const aliases = normList(w.aliases || [w.name]).filter((a) => /^[a-z]+$/.test(a));
    const near = tokens.find((t) => /^[a-z]{4,}$/.test(t) && aliases.some((a) => lev(t, a) === 1)
      && !CUSTOMER_STOP.has(t) && !UNITS[t] && !MULT[t]);
    if (near) return { worker: null, suggestion: { id: w.id, name: w.name, heard: near } };
  }
  return { worker: null, suggestion: null };
}

function findCustomer(norm, workers) {
  const workerAliases = new Set(workers.flatMap((w) => normList(w.aliases || [w.name])));
  const re = /([a-zऀ-ॿ]+)\s+(ji|जी)(?=\s|$)/gu;
  const hits = [];
  let m;
  while ((m = re.exec(norm))) {
    const name = m[1];
    if (CUSTOMER_STOP.has(name) || workerAliases.has(name)) continue;
    hits.push({ name, at: m.index, end: m.index + m[0].length });
  }
  if (!hits.length) {
    const re2 = /(?:^|\s)([a-zऀ-ॿ]+)\s+(?:ke|k|ki|ka|के|की|का)\s+(?:yahan|yaha|yahaan|yhan|ghar|dukaan|dukan|shop|godown|site|यहां|यहाँ|यहा|घर|दुकान)(?=\s|$)/u;
    const m2 = norm.match(re2);
    const nm = m2 && m2[1];
    const notName = new Set(normList(['unke', 'uske', 'mere', 'apne', 'unki', 'uski', 'meri', 'apni', 'is', 'us', 'sab', 'kisi', 'उनके', 'उसके', 'मेरे', 'अपने', 'kaam', 'काम']));
    if (nm && !CUSTOMER_STOP.has(nm) && !workerAliases.has(nm) && !notName.has(nm) && !UNITS[nm] && !MULT[nm]) {
      return /^[a-z]/.test(nm) ? nm[0].toUpperCase() + nm.slice(1) + ' ji' : `${nm} जी`;
    }
    const PLACE = new Set(normList(['market', 'bazaar', 'bazar', 'mandi', 'godown', 'dukaan', 'dukan', 'shop', 'ghar', 'yahan', 'wahan', 'udhar', 'idhar',
      'bank', 'store', 'paise', 'paisa', 'saman', 'samaan', 'kaam', 'unse', 'usse', 'kahan', 'kisi', 'sab', 'aaj', 'kal', 'pehle', 'baad', 'subah', 'shaam',
      'मार्केट', 'बाजार', 'बाज़ार', 'मंडी', 'गोदाम', 'दुकान', 'घर', 'यहां', 'वहां', 'बैंक', 'पैसे', 'पैसा', 'सामान', 'काम', 'आज', 'कल', 'सुबह', 'शाम', 'कहां', 'कहाँ']));
    const pad = ` ${norm} `;
    const bringing = has(pad, ACT_PICKUP) || has(pad, ACT_COLLECT) || /(lekar|leke|लेकर|लेके)/.test(norm);
    const m3 = bringing && norm.match(/(?:^|\s)([a-zऀ-ॿ]+)\s+(?:se|से)(?=\s|$)/u);
    const n3 = m3 && m3[1];
    if (n3 && n3.length > 1 && !CUSTOMER_STOP.has(n3) && !workerAliases.has(n3) && !notName.has(n3) && !PLACE.has(n3) && !UNITS[n3] && !MULT[n3]) {
      return /^[a-z]/.test(n3) ? n3[0].toUpperCase() + n3.slice(1) + ' ji' : `${n3} जी`;
    }
    return null;
  }
  let pick = hits[0];
  for (let k = hits.length - 1; k > 0; k--) {
    const between = norm.slice(hits[k - 1].end, hits[k].at).split(' ');
    if (between.some((t) => CORRECTION.includes(t))) { pick = hits[k]; break; }
  }
  const name = pick.name;
  return /^[a-z]/.test(name) ? name[0].toUpperCase() + name.slice(1) + ' ji' : `${name} जी`;
}

function findItems(tokens, nums) {
  const q = nums.find((n) => n.kind === 'qty');
  if (!q) return null;
  const unit = tokens[q.end];
  let item = tokens[q.end + 1];
  const skip = new Set(normList(['ka', 'ki', 'ke', 'का', 'की', 'के', ',', 'deliver', 'डिलीवर', 'de', 'दे', 'le', 'ले', 'se', 'से', 'tak', 'तक']));
  // a verb = a known verb stem with a verb ending ("lani", "pahunchani", "dena") — not any word ending in -ni ("cheeni")
  const verbish = (w) => !w || skip.has(w) || !!DAY[w]
    || (/^(pahunch|pahuch|bhej|utha|laa|la|le|de|kar|rakh|chhod|khol|पहुं|पहुँच|भेज|उठा|ला|ले|दे|कर|रख)/.test(w) && /(na|ni|ne|o|kar|ना|नी|ने|ो|कर)$/.test(w));
  if (verbish(item)) {
    const before = tokens[q.start - 1], noun = tokens[q.start - 2];
    item = ['ka', 'ki', 'ke', 'का', 'की', 'के'].includes(before) && noun && !verbish(noun) ? noun : null;
  }
  return [q.value, unit, item].filter(Boolean).join(' ');
}


// Leftover words = the actual task ("godown saaf karna") once names, money, time and fillers are removed.
const FILLER = new Set(normList(['ko', 'ke', 'ka', 'ki', 'ne', 'yahan', 'yaha', 'wahan', 'bolo', 'bol', 'kehna', 'kaho', 'please',
  'tak', 'hain', 'bhai', 'bhaiya', 'dono', 'teeno', 'sab', 'sabhi', 'दोनों', 'तीनों', 'सब', 'सभी', 'ji', ',', ':', 'जी', 'को', 'से', 'के', 'का', 'की', 'ने', 'यहां', 'यहाँ', 'बोलो', 'और', 'तक', 'है', 'हैं',
  'rs', 'cash', 'कैश', 'rupaye', 'रुपये', 'रुपए', 'aaj', 'आज', 'kal', 'कल', 'parso', 'परसों', 'subah', 'सुबह',
  'shaam', 'sham', 'शाम', 'dopahar', 'दोपहर', 'raat', 'रात', 'baje', 'बजे', 'bje', 'nahi', 'नहीं', 'sorry', 'matlab']));
function leftoverTask(tokens, nums, workers, customer) {
  const skip = new Set();
  nums.forEach((n) => { for (let i = n.start; i < n.end; i++) skip.add(i); if (n.kind === 'time' || n.kind === 'money') skip.add(n.end); });
  const aliases = new Set(workers.flatMap((w) => normList(w.aliases || [w.name])));
  const custWord = customer ? normalize(customer).split(' ')[0] : null;
  const words = tokens.filter((t, i) => !skip.has(i) && !aliases.has(t) && t !== custWord && !FILLER.has(t)
    && MODIFIER[t] === undefined && FIXED_FRAC[t] === undefined && MULT[t] === undefined);
  const EDGE = new Set(normList(['se', 'से', 'hai', 'है', 'ko', 'को', 'aur', 'और', 'pe', 'par', 'पे', 'पर']));
  while (words.length && EDGE.has(words[0])) words.shift();
  while (words.length && EDGE.has(words.at(-1))) words.pop();
  return words.slice(0, 7).join(' ') || null;
}

// Owner → worker plain message ("Raju ko bolo ki jaldi aa jaye") and worker → owner ("maalik ko bolo ...").
const RELAY_MARK = normList(['bolo ki', 'bol do ki', 'batao ki', 'bata do ki', 'keh do ki', 'kehna ki', 'kaho ki', 'kehdo', 'keh do', 'message',
  'बोलो कि', 'बोल दो कि', 'बताओ कि', 'बता दो कि', 'कह दो कि', 'कहना कि', 'कह दो', 'मैसेज']);
const OWNER_WORDS = normList(['maalik', 'malik', 'maalik ji', 'seth', 'sethji', 'seth ji', 'boss', 'sir', 'sahab', 'saheb', 'मालिक', 'सेठ', 'सेठजी', 'साहब', 'सर', 'बॉस']);
const QUESTION = normList(['kya', 'kyun', 'kitna', 'kitne', 'kab', 'kahan', 'kaise', 'chahiye', 'de doon', 'de du', 'kar doon', 'kar du', 'le loon',
  'le lu', 'karna hai', 'क्या', 'क्यों', 'कितना', 'कितने', 'कब', 'कहां', 'कहाँ', 'कैसे', 'चाहिए', 'दे दूं', 'दे दूँ', 'कर दूं', 'कर दूँ', 'ले लूं']);
const NOT_A_NAME = new Set(normList(['usko', 'unko', 'sabko', 'mujhe', 'humko', 'tumko', 'aapko', 'isko', 'kisi', 'kisko', 'sab', 'customer',
  'dukaan', 'godown', 'ghar', 'site', 'bank', 'maal', 'cash', 'paise', 'उसको', 'सबको', 'मुझे', 'किसको', 'दुकान', 'घर']));

export function relayText(text) {
  const norm = ` ${normalize(text)} `;
  for (const m of RELAY_MARK) {
    const i = norm.indexOf(` ${m} `);
    if (i >= 0) { const rest = norm.slice(i + m.length + 2).trim(); if (rest) return rest; }
  }
  return null;
}
// time said before the message ("kal subah 9 baje Raju ko bolo ki ...") = when to deliver it
function timeOutside(fullNorm, message) {
  const at = message ? fullNorm.lastIndexOf(message) : -1;
  const pre = at > 0 ? fullNorm.slice(0, at) : fullNorm;
  const tk = tokenize(pre);
  return pickDue(tk, findNumbers(tk));
}
const REMIND_SELF = normList(['yaad dilana', 'yaad dila dena', 'yaad karana', 'yaad kara dena', 'remind karna', 'remind kar dena', 'याद दिलाना', 'याद दिला देना']);
const ME = new Set(normList(['mujhe', 'muje', 'mujhko', 'humko', 'hume', 'mereko', 'मुझे', 'मुझको', 'हमें']));
export function mentionsOwner(text) { const n = ` ${normalize(text)} `; return OWNER_WORDS.some((w) => n.includes(` ${w} `)); }
export function isQuestion(text) { const n = ` ${normalize(text)} `; return /\?/.test(text) || QUESTION.some((w) => n.includes(` ${w} `)); }

const VOCAB = new Set([...normList(['ek', 'do', 'kal', 'aaj', 'parso', 'subah', 'shaam', 'raat', 'abhi', 'jaldi', 'turant', 'maal', 'saman', 'cement',
  'sariya', 'bori', 'peti', 'cash', 'paise', 'kaam', 'haan', 'nahi', 'ok', 'theek', 'sab', 'aur', 'phir', 'please', 'bhai', 'bhaiya', 'ji', 'ko', 'se', 'ke',
  'yahan', 'ghar', 'dukaan', 'godown', 'site', 'bank', 'order', 'delivery', 'pickup', 'payment', 'advance', 'hisaab', 'status', 'update', 'kya', 'hua',
  'gaya', 'hogya', 'kitna', 'kahan', 'kab', 'kaise', 'mujhe', 'humko', 'usko', 'unko', 'cancel', 'nhi', 'hai'])]);
export function looksLikeName(w, workers = DEFAULT_WORKERS, customer = null) {
  if (!w) return false;
  const known = new Set(workers.flatMap((x) => normList(x.aliases || [x.name])));
  const custWord = customer ? normalize(customer).split(' ')[0] : null;
  if (known.has(w) || w === custWord || VOCAB.has(w) || NOT_A_NAME.has(w) || CUSTOMER_STOP.has(w) || FILLER.has(w)) return false;
  if (UNITS[w] !== undefined || MULT[w] !== undefined || DAY[w] !== undefined || PERIOD[w] || MODIFIER[w] !== undefined || FIXED_FRAC[w] !== undefined) return false;
  if (CORRECTION.includes(w) || YES.has(w) || NO.has(w) || QTY_UNITS.has(w) || TIME_WORDS.has(w) || MONEY_AFTER.has(w)) return false;
  if ([...ACT_DELIVER, ...ACT_PICKUP, ...ACT_COLLECT].some((a) => a === w || a.split(' ')[0] === w)) return false;
  return /^([a-z]{3,12}|[ऀ-ॿ]{2,10})$/.test(w);
}

// A name the owner used that isn't on the staff list yet ("Pappu ko bolo ...").
function newWorkerName(tokens, workers, customer) {
  const known = new Set(workers.flatMap((w) => normList(w.aliases || [w.name])));
  const custWord = customer ? normalize(customer).split(' ')[0] : null;
  const i = tokens.findIndex((t, k) => (t === 'ko' || t === 'को') && k > 0);
  const cand = i > 0 ? tokens[i - 1] : null;
  if (!cand || known.has(cand) || cand === custWord || NOT_A_NAME.has(cand) || CUSTOMER_STOP.has(cand)) return null;
  if (!/^([a-z]{3,}|[\u0900-\u097f]{2,})$/.test(cand) || UNITS[cand] !== undefined || MULT[cand] !== undefined || DAY[cand] !== undefined) return null;
  if (tokens[i - 2] && /^(ji|जी)$/.test(tokens[i])) return null;
  return /^[a-z]/.test(cand) ? cand[0].toUpperCase() + cand.slice(1) : cand;
}

const GREET = normList(['hi', 'hii', 'hello', 'helo', 'hey', 'hola', 'namaste', 'namaskar', 'pranam', 'ram ram', 'jai ram ji ki', 'good morning',
  'good evening', 'gm', 'suprabhat', 'salaam', 'salam', 'sat sri akal', 'नमस्ते', 'नमस्कार', 'प्रणाम', 'राम राम', 'हेलो', 'हाय', 'सलाम']);
export function isGreeting(text) {
  const n = normalize(text); const t = n.split(' ').filter(Boolean);
  return t.length > 0 && t.length <= 5 && GREET.some((g) => ` ${n} `.includes(` ${g} `));
}
const THANKS = normList(['dhanyawad', 'dhanyavad', 'dhanyabad', 'shukriya', 'thanks', 'thank you', 'thankyou', 'thank u', 'thnx', 'thx', 'badhiya', 'bahut badhiya',
  'mast', 'shabaash', 'shabash', 'धन्यवाद', 'शुक्रिया', 'थैंक यू', 'थैंक्स', 'बढ़िया', 'बहुत बढ़िया', 'शाबाश']);
export function isThanks(text) {
  const n = normalize(text); const t = n.split(' ').filter(Boolean);
  return t.length > 0 && t.length <= 5 && THANKS.some((g) => ` ${n} `.includes(` ${g} `));
}
const HELP = normList(['kya kya kar', 'kya kar sakte', 'kya kar skte', 'kya kar sakta', 'kya kar skta', 'kya karta hai', 'kya karte ho', 'kaise use', 'kaise chalate',
  'kaise chalana', 'kaise kaam karta', 'help', 'madad', 'kya kya hota', 'kya kya ho sakta', 'tum kaun', 'aap kaun', 'kaun ho', 'kya hai ye', 'ye kya hai',
  'क्या क्या कर', 'क्या कर सकते', 'क्या कर सकता', 'कैसे चलाते', 'कैसे चलाना', 'कैसे इस्तेमाल', 'मदद', 'हेल्प', 'तुम कौन', 'आप कौन', 'ये क्या है']);
export function isHelp(text) { const n = ` ${normalize(text)} `; return HELP.some((g) => n.includes(` ${g} `) || n.includes(` ${g}`)); }
const STATUS_Q = normList(['ho gaya', 'ho gya', 'hogya', 'hogaya', 'hua kya', 'hua', 'ho gaya kya', 'kya hua', 'kahan tak', 'kitna cash', 'kitna aaya',
  'kitna mila', 'kya chal raha', 'kya scene', 'kaisa chal raha', 'sab theek', 'hisaab', 'hisab', 'status', 'update', 'kaam ka kya', 'हो गया', 'हुआ', 'क्या हुआ', 'कितना कैश', 'कितना आया', 'हिसाब', 'अपडेट']);
const START_Q = normList(['kaam dena hai', 'kaam dena', 'naya kaam', 'task dena hai', 'kaam deni hai', 'ek kaam hai', 'काम देना है', 'काम देना', 'नया काम']);

// ───────────────────────── public API ─────────────────────────
export function isYes(text) {
  const tokens = tokenize(normalize(text));
  if (!tokens.length || tokens.length > 5) return false;
  return tokens.some((t) => YES.has(t)) && !tokens.some((t) => NO.has(t));
}

export function isNo(text) {
  const tokens = tokenize(normalize(text));
  if (!tokens.length || tokens.length > 4) return false;
  return tokens.some((t) => NO.has(t)) && findNumbers(tokens).length === 0;
}

/**
 * Parse an OWNER utterance into a task draft or a correction.
 * @returns {{intent:'new_task'|'correction'|'yes'|'no'|'unclear', worker, workerSuggestion,
 *   customer, amount, amountCorrectedFrom, due, description, items, shorthand, missing, confidence, raw}}
 */
export function parseOwner(text, { workers = DEFAULT_WORKERS } = {}) {
  const raw = String(text || '');
  const norm = normalize(raw);
  const tokens = tokenize(norm);
  const padded = ` ${norm} `;
  const base = { raw, worker: null, workerSuggestion: null, customer: null, amount: null, amountCorrectedFrom: null,
    due: null, description: null, items: null, shorthand: false, missing: [], confidence: 0 };
  if (norm.replace(/[^a-z0-9ऀ-ॿ]/g, '').length < 2) return { ...base, intent: 'unclear' };
  if (isGreeting(raw)) return { ...base, intent: 'greet', confidence: 0.95 };
  if (isThanks(raw)) return { ...base, intent: 'thanks', confidence: 0.95 };
  if (isHelp(raw)) return { ...base, intent: 'help', confidence: 0.9 };
  if (/^(kaam|kam|काम|kaam hai|काम है|naya kaam|ek kaam)$/.test(norm.trim())) return { ...base, intent: 'start', confidence: 0.9 };
  if (isYes(raw)) return { ...base, intent: 'yes', confidence: 0.95 };
  if (isNo(raw)) return { ...base, intent: 'no', confidence: 0.9 };

  const nums = findNumbers(tokens);
  const { worker, suggestion } = findWorker(tokens, workers);
  const customer = findCustomer(norm, workers);
  const noTaskData = !nums.some((n) => n.kind === 'money' || n.kind === 'qty' || (n.kind === 'plain' && n.value >= 50)) && !customer;
  if (noTaskData && has(padded, START_Q)) return { ...base, intent: 'start', confidence: 0.9 };
  if (noTaskData && tokens.length <= 7 && has(padded, STATUS_Q)) return { ...base, intent: 'status', worker, confidence: 0.85 };
  const { amount, correctedFrom } = pickAmount(tokens, nums);
  const due = pickDue(tokens, nums);
  const items = findItems(tokens, nums);

  const deliver = has(padded, ACT_DELIVER) || !!items;
  const collect = has(padded, ACT_COLLECT);
  const pickup = has(padded, ACT_PICKUP);
  const anyAction = deliver || collect || pickup;

  if (tokens.some((t) => ME.has(t)) && has(padded, REMIND_SELF)) {
    const mk = REMIND_SELF.find((m) => padded.includes(` ${m} `));
    let msg = padded.slice(padded.indexOf(` ${mk} `) + mk.length + 2).trim().replace(/^(ki|कि)\s+/, '');
    if (!msg) msg = tokens.filter((t) => !ME.has(t)).join(' ');
    return { ...base, intent: 'remind_self', message: msg, due: timeOutside(norm, msg), confidence: 0.9 };
  }
  let relay = relayText(raw);
  if (!relay && amount === null && !items && !has(padded, ACT_DELIVER) && !has(padded, ACT_COLLECT) && !has(padded, ACT_PICKUP)) {
    const soft = normList(['ko bolo', 'ko batao', 'ko bata do', 'ko bol do', 'ko keh do', 'ko kehna', 'को बोलो', 'को बताओ', 'को बता दो', 'को कह दो']);
    // news ("order cancel ho gaya") = message; an instruction ("dukaan kholna", "jao") or a time = task
    const instruction = (w) => /(na|ni|ne|o|ao|iye|ना|नी|ने|ो|ओ|िए|एं)$/.test(w || '');
    for (const m of soft) {
      const i = padded.indexOf(` ${m} `);
      if (i < 0) continue;
      const rest = padded.slice(i + m.length + 2).trim();
      const last = rest.split(' ').filter((w) => !['hai', 'है', 'hain', 'हैं'].includes(w)).at(-1);
      if (rest.split(' ').length >= 2 && !instruction(last) && !pickDue(tokens, findNumbers(tokens))) { relay = rest; break; }
    }
  }
  // money the owner GIVES the worker (advance, salary) is a message, not cash to collect
  const PAY_WORKER = normList(['advance', 'एडवांस', 'tankhwah', 'tankha', 'salary', 'pagaar', 'pagar', 'तनख्वाह', 'तनखा', 'सैलरी', 'पगार', 'kharcha', 'खर्चा']);
  if (worker && has(padded, PAY_WORKER) && !customer) {
    return { ...base, intent: 'relay', worker, message: `${amount !== null ? formatINR(amount) + ' ' : ''}${leftoverTask(tokens, nums, workers, null) || 'advance'}`.trim(), confidence: 0.85 };
  }
  const TASKY = normList(['lekar', 'leke', 'le kar', 'paise', 'paisa', 'cash', 'लेकर', 'लेके', 'पैसे', 'पैसा', 'कैश']);
  if (relay && worker && !arguments[1]?.noRetask) {
    const rp = ` ${normalize(relay)} `;
    if (has(rp, ACT_PICKUP) || has(rp, ACT_COLLECT) || has(rp, ACT_DELIVER) || has(rp, TASKY) || has(padded, TASKY)) {
      const SAYWORDS = new Set(normList(['ko', 'bolo', 'bol', 'bolna', 'bol do', 'batao', 'bata', 'do', 'kaho', 'keh', 'kehna', 'ki', 'ke', 'liye', 'lie',
        'को', 'बोलो', 'बोल', 'बोलना', 'बताओ', 'बता', 'दो', 'कहो', 'कह', 'कि', 'के', 'लिए']));
      const stripped = tokens.filter((t) => !SAYWORDS.has(t)).join(' ');
      const again = parseOwner(stripped, { workers, noRetask: true });
      if (again.intent === 'new_task' && again.worker) return { ...again, raw };
    }
  }
  if (relay && amount === null && !items && (worker || newWorkerName(tokens, workers, null))) {
    if (!worker) return { ...base, intent: 'relay', worker: null, newWorker: newWorkerName(tokens, workers, null), message: relay, due: timeOutside(norm, relay), confidence: 0.8 };
    return { ...base, intent: 'relay', worker, message: relay, due: timeOutside(norm, relay), confidence: 0.9 };
  }
  let newWorker = !worker && !suggestion ? newWorkerName(tokens, workers, customer) : null;
  if (!worker && !suggestion && !newWorker && (amount !== null || items || customer || has(padded, ACT_DELIVER) || has(padded, ACT_PICKUP) || has(padded, ACT_COLLECT))) {
    const first = tokens[0];
    if (looksLikeName(first, workers, customer)) newWorker = /^[a-z]/.test(first) ? first[0].toUpperCase() + first.slice(1) : first;
  }
  const startsWithFix = CORRECTION.includes(tokens[0]);
  if (!worker && !customer && !anyAction && (startsWithFix || tokens.length <= 5) && (amount !== null || due)) {
    return { ...base, intent: 'correction', amount, amountCorrectedFrom: correctedFrom, due, confidence: 0.85 };
  }
  if (!worker && !suggestion && !newWorker && !customer && !anyAction && amount === null && !due) {
    return { ...base, intent: 'unclear', confidence: 0.2 };
  }

  const shorthand = !anyAction && !!(worker || suggestion) && (!!customer || amount !== null) && tokens.length <= 7
    && !leftoverTask(tokens, nums, workers, customer);
  let description;
  if (shorthand) description = 'Delivery + cash';
  else if (pickup) description = items ? `Pickup: ${items}` : (leftoverTask(tokens, nums, workers, customer) || 'Pickup');
  else if (deliver) description = items ? `Delivery: ${items}` : (leftoverTask(tokens, nums, workers, customer) || 'Delivery');
  else if (collect && amount !== null) description = 'Cash collection';
  else if (collect) description = leftoverTask(tokens, nums, workers, customer) || 'Kaam';
  else description = leftoverTask(tokens, nums, workers, customer) || 'Kaam';

  const missing = [];
  if (!worker) missing.push('worker');
  let confidence = 0.35 + (worker ? 0.25 : 0) + (amount !== null ? 0.15 : 0) + (customer ? 0.1 : 0) + (due ? 0.1 : 0) + (anyAction ? 0.05 : 0);
  return { ...base, intent: 'new_task', worker, workerSuggestion: suggestion, newWorker, customer, amount,
    amountCorrectedFrom: correctedFrom, due, description, items, shorthand, missing,
    confidence: Math.min(1, Math.round(confidence * 100) / 100) };
}

/**
 * Several workers in one sentence → one text per worker.
 * "Raju Sharma ji se 5000 lena, Sonu Gupta ji ke yahan 10 bori, Mohan godown saaf karna"
 * Returns null when there are fewer than 2 different workers, or when the second name is a fix ("Raju nahi Sonu").
 */
export function splitByWorkers(text, workers = DEFAULT_WORKERS) {
  const tokens = tokenize(normalize(text));
  const hits = [];
  tokens.forEach((t, i) => {
    const w = workers.find((x) => normList(x.aliases || [x.name]).includes(t));
    if (w) hits.push({ i, w });
  });
  if (new Set(hits.map((h) => h.w.id)).size < 2) return null;
  for (let k = 1; k < hits.length; k++) {
    if (tokens.slice(hits[k - 1].i + 1, hits[k].i).some((t) => CORRECTION.includes(t))) return null;
  }
  if (relayText(text)) return null;
  const JOIN = new Set(normList(['aur', 'और', 'or', 'and', 'phir', 'फिर', ',', 'dono', 'दोनों', 'teeno', 'तीनों', 'ko', 'को', 'bhi', 'भी']));
  const parts = hits.map((h, k) => {
    const end = k + 1 < hits.length ? hits[k + 1].i : tokens.length;
    const body = tokens.slice(h.i + 1, end);
    const empty = body.every((t) => JOIN.has(t));
    return { worker: { id: h.w.id, name: h.w.name }, text: [h.w.name, ...body].join(' '), empty };
  });
  // "Raju aur Sonu dono Sharma ji ke yahan jao" → an empty part shares the next part's task
  for (let k = parts.length - 2; k >= 0; k--) {
    if (parts[k].empty && !parts[k + 1].empty) {
      const nextBody = parts[k + 1].text.split(' ').slice(1).join(' ');
      parts[k].text = `${parts[k].worker.name} ${nextBody}`; parts[k].empty = false;
    }
  }
  const real = parts.filter((x) => !x.empty);
  return real.length >= 2 ? real : null;
}

/**
 * Parse a WORKER reply. `expected` = cash still due on the task (0 if none).
 * @returns {{intent:'done'|'partial_cash'|'blocker'|'delay'|'yes'|'no'|'cash_report'|'unclear',
 *   amount, remaining, followUpDayOffset, newDue, reason, raw}}
 */
export function parseWorker(text, { expected = 0 } = {}) {
  const raw = String(text || '');
  let norm = normalize(raw);
  W_NEGATED_OK.forEach((p) => { norm = ` ${norm} `.replace(` ${p} `, ' ').trim(); });
  const tokens = tokenize(norm);
  const padded = ` ${norm} `;
  const base = { raw, amount: null, remaining: null, followUpDayOffset: null, newDue: null, reason: null };
  if (norm.replace(/[^a-z0-9ऀ-ॿ]/g, '').length < 2) return { ...base, intent: 'unclear' };

  const nums = findNumbers(tokens);
  const money = nums.filter((n) => n.kind === 'money' || (n.kind === 'plain' && n.value >= 50));
  const due = pickDue(tokens, nums);

  // first amount = what was collected; a fix ("3000 nahi 3500") overrides
  let amount = null;
  if (money.length) {
    amount = money[0].value;
    for (let i = money.length - 1; i > 0; i--) {
      if (hasCorrectionBetween(tokens, money[i - 1], money[i])) { amount = money[i].value; break; }
    }
  }

  const blocker = has(padded, W_BLOCKER);
  const delay = has(padded, W_DELAY);
  const partialMarker = has(padded, W_PARTIAL);
  const done = has(padded, W_DONE);

  if (isYes(raw) && amount === null) return { ...base, intent: 'yes' };
  if (isNo(raw)) return { ...base, intent: 'no' };

  const moneyTalk = has(padded, W_MONEY);
  // "paise kal denge" / "maal de diya par paise nahi mile" → delivered, cash still due
  if (amount === null && moneyTalk && has(padded, W_LATER) && !has(padded, W_REFUSE)) {
    return { ...base, intent: 'partial_cash', amount: 0, remaining: expected || null, cashLater: true,
      followUpDayOffset: due && due.dayOffset > 0 ? due.dayOffset : 1 };
  }

  if (blocker && !(done && amount !== null)) {
    return { ...base, intent: 'blocker', amount, reason: raw.trim() };
  }
  const short = expected > 0 && amount !== null && amount < expected;
  if (amount !== null && (partialMarker || short)) {
    const remaining = expected > 0 ? Math.max(0, expected - amount) : null;
    if (remaining === 0) return { ...base, intent: 'done', amount };
    return { ...base, intent: 'partial_cash', amount, remaining,
      followUpDayOffset: due && due.dayOffset > 0 ? due.dayOffset : 1 };
  }
  if (done) return { ...base, intent: 'done', amount, fullCash: amount === null && moneyTalk && !/(nahi|नहीं)/.test(norm) };
  if (has(padded, W_WORKING) && !delay) return { ...base, intent: 'working' };
  if (delay) {
    return { ...base, intent: 'delay', newDue: due && due.hour !== null ? due : null, reason: raw.trim() };
  }
  if (amount !== null) return { ...base, intent: 'cash_report', amount };
  return { ...base, intent: 'unclear' };
}

// Formatting helpers shared with UI
export const formatINR = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
export function dueToText(due) {
  if (!due) return '';
  const day = ['aaj', 'kal', 'parso'][due.dayOffset] ?? `${due.dayOffset} din baad`;
  if (due.hour === null || due.hour === undefined) return day;
  const h12 = due.hour % 12 === 0 ? 12 : due.hour % 12;
  const part = due.hour < 4 ? 'raat' : due.hour < 12 ? 'subah' : due.hour < 16 ? 'dopahar' : due.hour < 20 ? 'shaam' : 'raat';
  return `${day} ${part} ${h12}${due.minute ? ':' + String(due.minute).padStart(2, '0') : ''} baje`;
}

// ───────────────────────── live transcript & self-correction ─────────────────────────
/** Merge two transcript segments without duplicating overlapping boundary words. */
export function mergeSegments(prev = '', next = '') {
  const a = String(prev).trim();
  const b = String(next).trim();
  if (!a) return b;
  if (!b) return a;
  const wa = a.split(/\s+/);
  const wb = b.split(/\s+/);
  const maxOverlap = Math.min(4, wa.length, wb.length);
  for (let k = maxOverlap; k >= 1; k--) {
    const tail = wa.slice(-k).map((w) => normalize(w)).join(' ');
    const head = wb.slice(0, k).map((w) => normalize(w)).join(' ');
    if (tail && tail === head) {
      return [...wa, ...wb.slice(k)].join(' ');
    }
  }
  return `${a} ${b}`;
}

const CORRECTION_RE = /(?:^|[\s,])((?:अरे\s+नहीं|नहीं\s+नहीं|मेरा\s+मतलब|arey?\s+nahi|nahi\s+nahi|mera\s+matlab|नहीं|नही|सॉरी|सोरी|मतलब|गलत|बल्कि|nahi|nahin|nhi|sorry|matlab|galat|actually|balki)(?:\s*[,।]?\s*(?:नहीं|नही|सॉरी|सोरी|मतलब|गलत|nahi|nahin|sorry|matlab|galat))*)(?=[\s,]|$)/iu;

/**
 * Apply WhisperFlow-style Hindi/Hinglish self-corrections to a live or final transcript.
 * Replaces only the superseded amount/time phrase when followed by a correction marker + new value.
 */
export function applySelfCorrections(text = '') {
  let current = String(text).trim();
  if (!current) return '';

  for (let pass = 0; pass < 5; pass++) {
    const m = CORRECTION_RE.exec(current);
    if (!m) break;

    const matchStart = m.index;
    const matchEnd = matchStart + m[0].length;
    const leftRaw = current.slice(0, matchStart).replace(/[,\s]+$/, '').trim();
    const rightRaw = current.slice(matchEnd).replace(/^[,\s]+/, '').trim();
    if (!leftRaw || !rightRaw) break;

    const leftTokens = tokenize(normalize(leftRaw));
    const rightTokens = tokenize(normalize(rightRaw));
    const leftNums = findNumbers(leftTokens);
    const rightNums = findNumbers(rightTokens);
    if (!leftNums.length || !rightNums.length) break;

    const rightHasTime = rightNums.some((n) => n.kind === 'time');
    const leftTimes = leftNums.filter((n) => n.kind === 'time');
    const target = rightHasTime && leftTimes.length
      ? leftTimes[leftTimes.length - 1]
      : leftNums[leftNums.length - 1];

    // Map normalized token index back to raw words in leftRaw (excluding standalone commas)
    const rawWords = leftRaw.split(/\s+/).filter(Boolean);
    let prefixWords = [];
    let normCount = 0;
    for (let i = 0; i < rawWords.length; i++) {
      const wordToks = tokenize(normalize(rawWords[i]));
      if (normCount >= target.start) break;
      prefixWords.push(rawWords[i]);
      normCount += wordToks.length;
    }
    const prefix = prefixWords.join(' ').replace(/[,\s]+$/, '').trim();
    current = prefix ? `${prefix} ${rightRaw}` : rightRaw;
  }

  return current.replace(/\s+/g, ' ').trim();
}
