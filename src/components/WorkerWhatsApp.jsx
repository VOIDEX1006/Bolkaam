import { useEffect, useRef, useState } from 'react';
import { createPushToTalk, speak } from '../engine/speechEngine.js';
import { ACTIONS } from '../state/taskReducer.js';
import ChatBubble from './ChatBubble.jsx';

export default function WorkerWhatsApp({ state, dispatch, isSpeaking, onTrackSpeech }) {
  const workers = state.workers || [];
  const [workerId, setWorkerId] = useState(workers[0]?.id || 'raju');
  const [liveText, setLiveText] = useState('');
  const [micState, setMicState] = useState('idle');
  const [error, setError] = useState('');
  const [textInput, setTextInput] = useState('');

  const listRef = useRef(null);
  const pttRef = useRef(null);
  const workerIdRef = useRef(workerId);

  const currentWorker = workers.find((w) => w.id === workerId) || workers[0];
  const messages = state.chats[workerId] || [];

  useEffect(() => {
    workerIdRef.current = workerId;
  }, [workerId]);

  useEffect(() => {
    const ptt = createPushToTalk({
      lang: 'hi-IN',
      onInterim: (t) => setLiveText(t),
      onState: (st) => setMicState(st),
      onFinal: ({ transcript, confidence, latencyMs }) => {
        setLiveText('');
        setError('');
        dispatch({
          type: ACTIONS.WORKER_UTTERANCE,
          workerId: workerIdRef.current,
          text: transcript,
          sttConfidence: confidence,
          latencyMs,
          now: Date.now(),
        });
      },
      onError: (_, msg) => {
        setLiveText('');
        setMicState('idle');
        if (msg) setError(msg);
      },
    });
    pttRef.current = ptt;
    return () => {
      ptt.abort();
      pttRef.current = null;
    };
  }, [dispatch]);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [workerId, messages.length, liveText]);

  const handleWorkerChange = (e) => {
    pttRef.current?.abort();
    setLiveText('');
    setMicState('idle');
    setError('');
    setWorkerId(e.target.value);
  };

  const handlePointerDown = (e) => {
    if (isSpeaking || !pttRef.current) return;
    setError('');
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    pttRef.current.start();
  };

  const handlePointerUp = () => {
    pttRef.current?.stop();
  };

  const handleSendText = (e) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setError('');
    dispatch({
      type: ACTIONS.WORKER_UTTERANCE,
      workerId,
      text: trimmed,
      now: Date.now(),
    });
    setTextInput('');
  };

  const handleReplay = (text) => {
    if (onTrackSpeech) {
      onTrackSpeech(() => speak(text));
    } else {
      speak(text);
    }
  };

  return (
    <section className="panel panel-whatsapp" aria-label="Worker WhatsApp">
      <div className="panel-header wa-header wa-header-worker">
        <div className="wa-header-left">
          <div className="wa-avatar wa-avatar-worker" aria-hidden="true">
            {currentWorker?.name?.[0] || 'W'}
          </div>
          <div className="wa-header-info">
            <h2 className="panel-title">Karigar (Worker)</h2>
            <span className="panel-subtitle">
              {micState === 'listening'
                ? 'Sun raha hoon...'
                : micState === 'processing'
                  ? 'Samajh raha hoon...'
                  : 'WhatsApp Reply'}
            </span>
          </div>
        </div>

        <label className="worker-select-wrap">
          <span className="sr-only">Select worker</span>
          <select
            className="worker-select"
            value={workerId}
            onChange={handleWorkerChange}
            aria-label="Select worker"
          >
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="wa-messages" ref={listRef}>
        {messages.length === 0 ? (
          <div className="chat-empty">
            {currentWorker?.name || 'Worker'} ko abhi koi kaam nahi mila hai.
            <br />
            <em>Reply example: &ldquo;ho gaya&rdquo;, &ldquo;3000 diye baaki kal&rdquo;, &ldquo;dukaan band thi&rdquo;</em>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatBubble
              key={msg.id}
              msg={msg}
              onReplay={msg.from === 'bot' ? handleReplay : undefined}
            />
          ))
        )}

        {liveText && (
          <div className="chat-row chat-row-out">
            <div className="chat-bubble bubble-out bubble-interim">
              <div className="bubble-text">{liveText}</div>
              <div className="bubble-meta">
                <span className="bubble-time">listening…</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="wa-composer">
        <div className="mic-row">
          <button
            type="button"
            className={`mic-btn mic-btn-big ${micState === 'listening' ? 'mic-btn-listening' : ''}`}
            disabled={isSpeaking}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <span aria-hidden="true">🎙</span>
            <span>
              {isSpeaking
                ? 'BolKaam bol raha hai…'
                : micState === 'listening'
                  ? 'Chhodiye bhejne ke liye'
                  : `${currentWorker?.name || 'Worker'} — Dabakar boliye`}
            </span>
          </button>
        </div>

        {error && (
          <div className="mic-error" role="alert">
            {error}
          </div>
        )}

        <form className="text-fallback" onSubmit={handleSendText}>
          <input
            type="text"
            className="text-input"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={`${currentWorker?.name || 'Worker'} ki taraf se type kariye…`}
            aria-label="Worker message text fallback"
          />
          <button type="submit" className="send-btn" disabled={!textInput.trim()}>
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
