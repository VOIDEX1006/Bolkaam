# BoloKaam — dukaan ka kaam, awaaz se

A voice-first task and cash-tracking web application built around the daily workflow of Indian small shopkeepers and their helpers.

**Live Demo:** https://bolkaam.vercel.app/

![BoloKaam Application Preview](docs/screenshots/bolokaam-app-preview.png)

---

## About BoloKaam

In small Indian shops, godowns, and local supply businesses, owners assign deliveries, pickups, and cash collections verbally—either face-to-face or through quick WhatsApp voice messages—while keeping accounts in a red *bahi-khata* (*rokad bahi*). Typing structured forms or switching between multiple apps slows down work during busy hours.

BoloKaam models that exact routine in the browser:

- **Owner view (left):** The shop owner speaks a job in plain Hinglish or Hindi, sees live transcription with mid-sentence self-correction, and confirms before sending.
- **Khata ledger (center):** Every confirmed task, due time, status update, and rupee collected updates a digital *rokad bahi* automatically.
- **Worker view (right):** The assigned worker receives the job as a playable voice note and replies by voice when the work is done, delayed, or partially paid.

Everything runs client-side with zero API keys, zero backend servers, and no external LLM calls.

---

## Key Features

- **Hindi & Hinglish Speech Recognition (`hi-IN`):** Understands Roman Hinglish (`"Raju, Sharma ji se 5000 cash lena"`) and Devanagari (`"राजू शर्मा जी से 5000 कैश लेना"`), Indian number formats (`dhai hazaar`, `5k`, `2 lakh`), and natural time expressions (`aaj dopahar 3 baje`, `kal subah 10 baje`).
- **WhisperFlow-Style Live Transcription & Self-Correction:** Displays interim speech live while recording, preserves words across brief pauses, and updates superseded values when the speaker corrects themselves (`"नहीं नहीं सॉरी"`, `"मेरा मतलब"`, `"गलत"`, `"sorry"`, `"actually"`).
- **Spoken Confirmations & Summaries (Hindi TTS):** Reads back confirmations, worker tasks, deadline nudges, and evening summaries using browser Speech Synthesis, converting Hinglish text to Devanagari for natural Hindi pronunciation.
- **Automatic *Rokad Bahi* Ledger:** Tracks pending, delayed, overdue, partial-cash, blocked, and completed tasks along with collected cash, pending balances, and scheduled reminders.
- **No-Mic Demo & Keyboard Fallback:** Includes a 4-step interactive demo bar (`Kaam dena, galti sudharna`, `Time nikal gaya`, `Aadha cash, dukaan band`, `Shaam ka hisaab`) and a keyboard input toggle for browsers without Web Speech API support.

---

## How the Workflow Works

1. **Assign by voice:** On the owner's phone, hold or tap the mic button and speak a job (for example, `"Raju, Sharma ji ke yahan 20 bori cement deliver karna, 11 baje tak, 5000 cash lena"`).
2. **Live transcription & correction:** Spoken words appear live in the chat window. If you correct a figure mid-sentence—such as `"राजू दो सौ रुपया, नहीं नहीं सॉरी, तीन सौ रुपया"`—the live transcript and final parsed amount update to `₹300` without keeping `₹200`.
3. **Confirm before dispatch:** BoloKaam summarizes the parsed worker, customer, task, time, and cash amount and asks `"Sahi hai?"`. Saying `"haan"` creates the task and sends a voice note to the worker's phone.
4. **Time handling:** Explicit spoken times take priority. If no time is mentioned, the task records the device's local time at creation (or leaves the time empty if unavailable).
5. **Worker updates & cash logging:** Switching to the worker's phone (`Raju`, `Sonu`, `Mohan`, or any newly added worker), the worker replies by voice—for example, `"ho gaya, 3000 mil gaya"` or `"dukaan band थी"`. High-cash collections (`>= ₹2,000`) prompt a confirmation before updating the cash ledger.
6. **Status & evening summary:** Asking `"kya chal raha hai?"` gives a spoken status check, and **Shaam ka hisaab** triggers an end-of-day summary.

---

## Voice Processing & Self-Correction

- **Rule-based parser (`src/engine/bolkaamParser.js`):** Tokenizes and normalizes Devanagari digits, currency markers (`₹`, `rs`, `rupaye`), Indian multipliers (`sau`, `hazaar`, `lakh`), time periods (`subah`, `dopahar`, `shaam`, `raat`), and intents (`new_task`, `relay`, `status`, `greet`, `thanks`, `help`, `done`, `partial_cash`, `delay`, `blocker`).
- **Self-correction (`applySelfCorrections`):** Scans for Hindi and Hinglish correction markers (`नहीं`, `नहीं नहीं`, `सॉरी`, `मेरा मतलब`, `मतलब`, `गलत`, `अरे नहीं`, `nahi`, `sorry`, `matlab`, `actually`, `balki`) followed by a replacement amount or time, replacing only the superseded phrase while leaving normal negations such as `"शर्मा जी घर पर नहीं हैं"` intact.
- **Session continuity (`src/engine/speechEngine.js`):** Handles unexpected browser `onend` pauses by merging `committed` and `currentChunk` segments via `mergeSegments` (with a `MAX_EMPTY_RESTARTS = 6` loop guard) and drives the 22-bar `MicWaveform` from `SpeechRecognition` activity events (`onsoundstart`, `onspeechstart`, `onresult`) without opening a competing `getUserMedia` stream.

---

## Technical Architecture

```
Microphone ─► Web Speech API (hi-IN) ─► Live Transcript + Self-Correction
                                                    │
                                                    ▼
   Khata (localStorage: bolkaam:v1) ◄── Pure Task Reducer ◄── Hinglish Parser (< 1 ms)
                                                    │
                                                    ▼
                                          Outbox ─► Hindi TTS (SpeechSynthesis)
```

### Technology Stack

- **Frontend:** React 19 (`react`, `react-dom`), Vite 8 (`vite`, `@vitejs/plugin-react`), CSS3 (`src/App.css`, `src/index.css`)
- **Typography:** `@fontsource/tiro-devanagari-hindi` for the *rokad bahi* ledger
- **Voice I/O:** Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition` for `hi-IN` STT, `SpeechSynthesis` for Hindi/Indian-English TTS)
- **State & Persistence:** Pure reducer (`src/state/taskReducer.js`) backed by browser `localStorage` (`bolkaam:v1`)
- **Quality & Tooling:** `oxlint` for static linting, Node.js built-in test runner (`node --test`), optional Docker (`node:22-slim` + `serve`)

---

## Project Structure

```text
Bolkaam/
├── docs/
│   └── screenshots/
│       └── bolokaam-app-preview.png   # Application preview screenshot
├── public/                            # Static icons (favicon.svg, icons.svg)
├── src/
│   ├── components/
│   │   ├── ErrorBoundary.jsx          # Crash-recovery boundary
│   │   ├── Khata.jsx                  # Red-cloth rokad bahi ledger view
│   │   ├── MicWaveform.jsx            # 22-bar recognition-activity waveform
│   │   ├── Phone.jsx                  # Owner & worker phone chat interface
│   │   ├── VoiceNote.jsx              # Playable voice-note message bubble
│   │   └── formatters.js              # INR & local time formatting helpers
│   ├── engine/
│   │   ├── bolkaamParser.js           # Hinglish/Devanagari parser & self-correction
│   │   ├── demoScenarios.js           # 4-step built-in demo actions
│   │   ├── speechEngine.js            # Push-to-talk STT & Devanagari TTS
│   │   └── waveformAudio.js           # Waveform bar-height & RMS math
│   ├── state/
│   │   └── taskReducer.js             # Pure task, cash, reminder & summary reducer
│   ├── App.jsx                        # Main stage (Owner Phone, Khata, Worker Phone)
│   ├── App.css                        # Layout, phone & khata styling
│   └── useVoice.js                    # React hook wrapping createPushToTalk
├── tests/
│   ├── engine.test.js                 # Parser, reducer, BUG-001 & 3,000-sentence fuzz tests
│   └── mic.test.js                    # Mic session, waveform & WhisperFlow correction tests
├── Dockerfile                         # Optional multi-stage production container
├── docker-compose.yml                 # Optional container runner (port 3000)
├── package.json
└── vite.config.js
```

---

## Installation and Running Locally

### Prerequisites

- **Node.js** (v20+ recommended; verified on Node v24) and **npm**
- **Google Chrome** or **Microsoft Edge** (required for Web Speech API microphone recognition; other browsers fall back to keyboard input and the built-in demo)
- No `.env` file or API keys are required (`.env.example` documents optional future variables only).

### Local Development

```bash
git clone git@github.com:VOIDEX1006/Bolkaam.git
cd Bolkaam
npm ci
npm run dev
```

Open the local URL printed by Vite (by default **http://localhost:5173**). Allow microphone access when prompted, or use the top demo bar / keyboard toggle (`⌨`) to test without a microphone.

### Production Build & Preview

```bash
npm run build
npm run preview
```

### Optional: Docker

If you prefer running the production build in a container:

```bash
docker compose up
```

This builds the Vite app and serves `dist/` on **http://localhost:3000**.

---

## Automated Testing

Run the full test suite and linter:

```bash
node --test tests/*.test.js
npm run lint
```

- **Unit & Integration Tests:** **83 passing tests** across `tests/engine.test.js` and `tests/mic.test.js`, covering Hinglish/Devanagari parsing, multi-worker tasks, cash confirmations, BUG-001 time assignment, BUG-002 waveform level mapping, WhisperFlow self-correction scenarios, unexpected `onend` session recovery, and a **3,000-sentence fuzz run** with zero crashes.
- **Production Build:** Verified via `npm run build` (`vite build`).
- **Note on Hardware Testing:** Automated tests exercise the parser, reducer, waveform math, and mocked `SpeechRecognition` sessions in Node.js; physical microphone behavior depends on the host browser, OS audio permissions, and Chrome/Android Speech Services availability.

---

## Current Limitations

- **Simulated two-phone view:** Owner and worker phones run side by side in a single browser session using `localStorage`, rather than over live WhatsApp messaging.
- **Browser speech dependency:** Real-time voice recognition relies on Chrome/Edge's Web Speech API (`hi-IN`) and an active internet connection for browser speech services.
- **Rule-based coverage:** Unusual phrasing outside the rule-based grammar triggers a clarifying question instead of guessing.
- **Physical mobile verification:** Live Android Chrome microphone testing on physical devices should be spot-checked directly on https://bolkaam.vercel.app/.

---

## Hackathon Background

BoloKaam was built for **Scaler × Flow — Build for Bharat (Round 2)**, which challenged participants to build a working voice-first prototype for India focused on completing one core workflow end-to-end rather than shipping a broad, unfinished product.

Local shop and worker coordination was chosen because voice is already the default medium for small Indian businesses, yet task follow-ups and cash tallies remain scattered across phone calls and paper notebooks. BoloKaam keeps the familiar *bahi-khata* mental model while making voice the primary input.

---

## Development Team

- **Naitik Sharma** ([VOIDEX1006](https://github.com/VOIDEX1006)) — Original author; designed and built the core voice-first application, Hinglish/Devanagari parser, task reducer state machine, speech synthesis engine, and *bahi-khata* UI.
- **Lekhak Prasad Sinha** ([lekhakprasadsinha-bit](https://github.com/lekhakprasadsinha-bit)) — Frontend and debugging contributor; implemented time-assignment fixes, live microphone waveform visualization, WhisperFlow-style live transcription and self-correction handling, `.gitignore` hardening, and regression tests.

---

## Future Improvements

- Real WhatsApp Business Cloud API integration for asynchronous owner-to-worker delivery.
- Multi-shop accounts with backend persistence instead of browser-only `localStorage`.
- UPI payment reconciliation alongside cash tracking.
- Optional LLM fallback for out-of-grammar phrasing while keeping fast on-device rules as the primary path.
