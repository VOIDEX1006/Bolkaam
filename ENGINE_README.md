# BolKaam engine — integration guide (for Antigravity)

Four files, zero dependencies, zero API keys. Drop them into your Vite project:

```
src/engine/bolkaamParser.js   Hinglish + Devanagari → structured task / worker intent (<1ms)
src/engine/speechEngine.js    Push-to-talk STT + Hindi TTS on the browser Web Speech API
src/engine/demoScenarios.js   4 one-click judge demo steps (no mic needed)
src/state/taskReducer.js      Pure state machine: tasks, cash ledger, follow-ups, nudges, summary
tests/engine.test.js          31 tests — run: node --test tests/engine.test.js
```

## Wiring in App.jsx (give this to Antigravity)

```jsx
import { useReducer, useEffect, useRef } from 'react';
import { taskReducer, createInitialState, loadState, saveState, ACTIONS, selectSummary } from './state/taskReducer';
import { createPushToTalk, preloadVoices, speakQueue } from './engine/speechEngine';
import { DEMO_STEPS, playDemoStep } from './engine/demoScenarios';

const [state, dispatch] = useReducer(taskReducer, undefined, () => loadState() ?? createInitialState());

useEffect(() => { preloadVoices(); }, []);                       // latency: load Hindi voice early
useEffect(() => { saveState(state); speakQueue(state.outbox); }, [state]);  // speak every new bot reply
useEffect(() => { const id = setInterval(() => dispatch({ type: ACTIONS.TICK, now: Date.now() }), 30000); return () => clearInterval(id); }, []);

// Owner mic (hold to talk)
const ownerPtt = useRef(createPushToTalk({
  lang: 'hi-IN',
  onInterim: (t) => setOwnerLive(t),
  onFinal: ({ transcript, confidence, latencyMs }) =>
    dispatch({ type: ACTIONS.OWNER_UTTERANCE, text: transcript, sttConfidence: confidence, latencyMs, now: Date.now() }),
  onError: (_, msg) => setOwnerError(msg),          // show msg + keep the text box usable
}));
// <button onPointerDown={() => ownerPtt.current.start()} onPointerUp={() => ownerPtt.current.stop()}>🎙</button>

// Worker mic: same, but dispatch { type: ACTIONS.WORKER_UTTERANCE, workerId: 'raju', ... }
// Text fallback: on Enter, dispatch the same action with the typed text.
// Demo bar: DEMO_STEPS.map(step => <button onClick={() => playDemoStep(step, dispatch)}>{step.title}</button>)
```

## What the UI reads from `state`

| Field | Use |
|---|---|
| `state.chats.owner`, `state.chats.raju` … | Chat bubbles. `from`: `owner` / `worker` / `bot`. `kind`: `confirm`, `task`, `ok`, `alert`, `nudge`, `warn`, `summary`. `costTag`: `free` / `batched` (cost-saver badge). `latencyMs` on user bubbles (⚡ badge). |
| `state.tasks` | Ledger cards. `status`: `pending` 🟡 · `overdue` 🔴 · `delayed` 🟡 · `partial` 🟠 · `awaiting_cash` · `blocked` 🔴 · `done` 🟢. Show `cashDue`, `collected`, `due` (ms), `highCash`. |
| `state.ledger` | Cash entries. Highlight `highCash: true` (≥ ₹2,000). |
| `selectSummary(state)` | Top-bar KPIs: `collected`, `pendingCash`, `done`, `open`, `blocked`, `cost.free`, `cost.batched`. |
| `state.draft` | If not null, the owner has a task waiting for "haan" — show it as a pending card. |
| `state.outbox` | New bot messages from the last action → speak them (done in the effect above). |

## Latency badge
`latencyMs` on each user message = time from mic release → final transcript. The parser + reducer add <5ms on top. Show it as `⚡ 0.4s` next to the bot's reply.

## Known limits (be honest in the pitch)
- Chrome / Edge only for voice (Firefox & Safari → text box + demo bar still work).
- Chrome's Hindi STT needs internet; Chhattisgarhi words are handled by the parser's vocabulary, not by the recogniser.
- Mic needs `https` or `localhost` — Vercel is https, so the live link works.
