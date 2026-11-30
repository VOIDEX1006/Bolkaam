import { useCallback, useEffect, useRef, useState } from 'react';
import { taskReducer, createInitialState, loadState, saveState, clearState, ACTIONS } from './state/taskReducer.js';
import { preloadVoices, speak, stopSpeaking, voiceCapabilities } from './engine/speechEngine.js';
import { DEMO_STEPS } from './engine/demoScenarios.js';
import Phone from './components/Phone.jsx';
import Khata from './components/Khata.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './App.css';

const DEMO_LABELS = ['Kaam dena, galti sudharna', 'Time nikal gaya', 'Aadha cash, dukaan band', 'Shaam ka hisaab'];

function BolKaam() {
  const [state, setState] = useState(() => loadState() ?? createInitialState());
  const ref = useRef(state);
  const [speakingId, setSpeakingId] = useState(null);
  const [workerId, setWorkerId] = useState('raju');
  const [demo, setDemo] = useState(null);
  const [caps, setCaps] = useState({ stt: true });

  useEffect(() => { preloadVoices().then(() => setCaps(voiceCapabilities())); setCaps(voiceCapabilities()); }, []);

  // One place that runs the engine, saves, and speaks every new reply in order.
  const act = useCallback(async (action) => {
    const next = taskReducer(ref.current, { ...action, now: Date.now() });
    ref.current = next; setState(next); saveState(next);
    for (const msg of next.outbox) {
      if (msg.chat !== 'owner' && msg.chat !== workerIdRef.current) setWorkerId(msg.chat);   // show whose phone just rang
      setSpeakingId(msg.id);
      await speak(msg.text);
    }
    setSpeakingId(null);
  }, []);
  const workerIdRef = useRef(workerId); workerIdRef.current = workerId;

  useEffect(() => { const id = setInterval(() => act({ type: ACTIONS.TICK }), 30000); return () => clearInterval(id); }, [act]);

  const runDemo = async (i) => {
    if (demo !== null) return;
    setDemo(i);
    for (const a of DEMO_STEPS[i].actions) {
      if (a.workerId) setWorkerId(a.workerId);
      await act({ ...a, demo: true, latencyMs: a.text ? 0 : undefined });
      await new Promise((r) => setTimeout(r, 500));
    }
    setDemo(null);
  };
  const newDay = () => { stopSpeaking(); clearState(); const s = taskReducer(ref.current, { type: ACTIONS.RESET }); ref.current = s; setState(s); setSpeakingId(null); setWorkerId('raju'); };

  const worker = state.workers.find((w) => w.id === workerId) || state.workers[0];
  const busy = speakingId !== null || demo !== null;

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <span className="brand-mark">बोल<b>Kaam</b></span>
          <span className="brand-line">Bolo, kaam pakka. Maalik bolta hai, karigar sunta hai, khata khud bharta hai.</span>
        </div>
        <nav className="demo" aria-label="Demo">
          <span className="demo-title">Bina mic ke dekhiye</span>
          {DEMO_LABELS.map((l, i) => (
            <button key={l} onClick={() => runDemo(i)} disabled={demo !== null} className={demo === i ? 'on' : ''}>
              <span className="demo-n">{i + 1}</span>{l}
            </button>
          ))}
          <button className="demo-reset" onClick={newDay} disabled={demo !== null}>Naya din shuru karein</button>
        </nav>
      </header>

      <main className="stage">
        <Phone owner voiceOk={caps.stt} label="Maalik ka phone" top="Ramesh ji (maalik) ka phone"
          messages={state.chats.owner} speakingId={speakingId} busy={busy}
          notice={!caps.stt ? 'Is browser mein mic nahi chalega. Chrome kholiye, tab tak likhkar ya demo se chalaiye.' : null}
          emptyHint='Mic dabaakar boliye: karigar ka naam, kya karna hai, kab tak, aur kitne paise lene hain'
          onSend={(text, extra) => act({ type: ACTIONS.OWNER_UTTERANCE, text, ...extra })} />

        <Khata state={state} demoRunning={demo !== null} />

        <Phone voiceOk={caps.stt} label={`${worker.name} ka phone`}
          top={<span className="who">
            {state.workers.map((w) => (
              <button key={w.id} className={w.id === workerId ? 'on' : ''} onClick={() => setWorkerId(w.id)}
                aria-pressed={w.id === workerId}>{w.name}</button>
            ))}
            <span>ka phone (karigar)</span>
          </span>}
          messages={state.chats[workerId] || []} speakingId={speakingId} busy={busy}
          emptyHint={`${worker.name} ke paas abhi koi kaam nahi. Maalik kaam dega to yahan awaaz mein aayega.`}
          onSend={(text, extra) => act({ type: ACTIONS.WORKER_UTTERANCE, workerId, text, ...extra })} />
      </main>
    </div>
  );
}

export default function App() { return <ErrorBoundary><BolKaam /></ErrorBoundary>; }
