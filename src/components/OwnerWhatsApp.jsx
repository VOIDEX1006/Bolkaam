import { useEffect, useRef, useState } from 'react';
import { createPushToTalk } from '../engine/speechEngine.js';
import { ACTIONS } from '../state/taskReducer.js';
import ChatBubble from './ChatBubble.jsx';
import { formatDueTime, formatINR } from './formatters.js';

export default function OwnerWhatsApp({ state, dispatch, isSpeaking, clockMs }) {
  const [liveText, setLiveText] = useState('');
  const [micState, setMicState] = useState('idle');
  const [error, setError] = useState('');
  const [textInput, setTextInput] = useState('');

  const listRef = useRef(null);
  const pttRef = useRef(null);
  const messages = state.chats.owner || [];
  const simNow = clockMs + (state.simOffsetMs || 0);

  useEffect(() => {
    const ptt = createPushToTalk({
      lang: 'hi-IN',
      onInterim: (t) => setLiveText(t),
      onState: (st) => setMicState(st),
      onFinal: ({ transcript, confidence, latencyMs }) => {
        setLiveText('');
        setError('');
        dispatch({
          type: ACTIONS.OWNER_UTTERANCE,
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
  }, [messages.length, liveText, state.draft]);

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
      type: ACTIONS.OWNER_UTTERANCE,
      text: trimmed,
      now: Date.now(),
    });
    setTextInput('');
  };

  return (
    <section className="panel panel-whatsapp" aria-label="Owner WhatsApp">
      <div className="panel-header wa-header">
        <div className="wa-avatar" aria-hidden="true">M</div>
        <div className="wa-header-info">
          <h2 className="panel-title">Maalik (Owner)</h2>
          <span className="panel-subtitle">
            {micState === 'listening'
              ? 'Sun raha hoon...'
              : micState === 'processing'
                ? 'Samajh raha hoon...'
                : 'BolKaam Assistant'}
          </span>
        </div>
      </div>

      <div className="wa-messages" ref={listRef}>
        {messages.length === 0 ? (
          <div className="chat-empty">
            Mic dabakar kaam boliye, ya neeche type kariye:
            <br />
            <em>&ldquo;Raju, Sharma ji ke yahan 20 bori cement, 11 baje, 5000 cash&rdquo;</em>
          </div>
        ) : (
          messages.map((msg) => <ChatBubble key={msg.id} msg={msg} />)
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

      {state.draft && (
        <div className="draft-card" role="status">
          <div className="draft-header">
            <span className="draft-badge">Waiting for &ldquo;haan&rdquo;</span>
            {state.draft.corrected && <span className="draft-edited">Edited</span>}
          </div>
          <div className="draft-body">
            <span>
              <strong>{state.draft.worker?.name || state.draft.workerSuggestion?.name || '?'}</strong>
              {state.draft.customer ? ` · ${state.draft.customer}` : ''}
            </span>
            <span>
              {state.draft.amount ? formatINR(state.draft.amount) : 'No cash'} ·{' '}
              {formatDueTime(state.draft.dueMs, simNow)}
            </span>
          </div>
          {state.draft.description && (
            <div className="draft-desc">{state.draft.description}</div>
          )}
        </div>
      )}

      <div className="wa-composer">
        <div className="mic-row">
          <button
            type="button"
            className={`mic-btn ${micState === 'listening' ? 'mic-btn-listening' : ''}`}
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
                  : 'Dabakar boliye (Hold to talk)'}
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
            placeholder="Yahan type kariye (Enter = send)…"
            aria-label="Owner message text fallback"
          />
          <button type="submit" className="send-btn" disabled={!textInput.trim()}>
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
