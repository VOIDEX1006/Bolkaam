# BolKaam — dukaan ka kaam, awaaz se

**Voice-first task and cash tracker for Indian small shop owners and their workers.**
Built for the Scaler × Wispr Flow *India Runs on Voice — Build for Bharat* hackathon (Theme: Livelihoods & small business).

The owner speaks a job in plain Hinglish. The worker hears it as a voice note and replies by voice. Every task and every rupee lands in a red *bahi-khata* ledger automatically — no typing, no app to learn.

## Run it (one command, no keys)

```bash
docker compose up
```

Open **http://localhost:3000** in Chrome (desktop or Android). No `.env`, no API keys — see `.env.example`.

Without Docker:

```bash
npm install
npm run dev
```

> Voice needs Chrome/Edge (Web Speech API, `hi-IN`). Allow the microphone. If the mic is unavailable, tap ⌨ to type instead.

## The core flow (try this)

1. On the **owner's phone**, hold the mic and say: *"hola"*. BolKaam greets back.
2. Say a job: *"Manoj, Verma ji ki dukaan se 2 bori cement lana, 2 baje tak, 3000 cash dena"*. BolKaam reads it back and asks *"Bhej doon?"*. Say *"haan"*.
3. The **worker's phone** gets a voice note. As the worker, say *"ho gaya, 3000 de diye"*.
4. BolKaam confirms the exact amount with the owner, and the khata updates: task done, cash recorded.
5. Ask *"kya chal raha hai?"* any time for a spoken status, or run the **Shaam ka hisaab** demo step for the evening summary.

Vague jobs get a question back (*"saman lana hai"* → *"Ji, kisko bhejun saman lene?"* → *"Kya saman lana hai, aur kahan se?"*), so nothing half-understood is ever sent to a worker.

## What it handles

- Plain Hinglish and Devanagari speech, Indian numbers (*dhai hazaar, 2 lakh*), times (*dhai baje, shaam 5 baje*)
- Any worker name — new names are added after one confirmation
- Several jobs to several workers in one sentence
- Mid-sentence corrections (*"5000… nahi nahi 4500"*)
- Partial cash, extra cash, blockers (*"dukaan band thi"*), delays
- Scheduled messages (*"kal subah 9 baje Raju ko bolo ki dukaan khol de"*) and owner reminders (*"shaam 6 baje mujhe yaad dilana ki GST bharna hai"*)
- Deadline nudges and an evening summary spoken back in Hindi, with amounts in lakh/hazaar

## How it works

```
mic ─► Web Speech API (hi-IN) ─► rule-based Hinglish parser (<1 ms) ─► task reducer (pure state machine)
                                                                          │
                     Hindi TTS (Devanagari) ◄── outbox ◄──────────────────┘ ─► khata (localStorage)
```

- `src/engine/bolkaamParser.js` — intent, worker, customer, items, amount, due time
- `src/state/taskReducer.js` — tasks, ledger, confirmations, scheduling, summaries
- `src/engine/speechEngine.js` — push-to-talk STT and Hindi TTS
- `src/components/` — WhatsApp-style phones and the khata

No server, no LLM call in the loop: replies are instant and work on a cheap Android phone.

## Tests

```bash
node --test tests/engine.test.js tests/mic.test.js
```

76 tests, plus a 20,000-action fuzz run with zero crashes.

## Limits (honest)

- Prototype: owner and worker phones are simulated side by side in one browser; data stays in the browser.
- Speech recognition quality depends on the browser and mic.
- The parser is rule-based; unusual phrasing gets a clarifying question instead of a guess.

## Next

Real WhatsApp Business API delivery, per-shop accounts, UPI payment matching, and an LLM fallback for phrasing the rules miss.

---
Built by Naitik — spoken, not typed, with Wispr Flow.
