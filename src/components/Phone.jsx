import { useEffect, useRef, useState } from 'react';
import VoiceNote from './VoiceNote.jsx';
import MicWaveform from './MicWaveform.jsx';
import { useVoice } from '../useVoice.js';

const time = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const clean = (t) => t.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*/u, '');

export default function Phone({ owner, label, messages, onSend, speakingId, busy, notice, emptyHint, top, voiceOk = true }) {
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);          // voice-first: keyboard only on request
  const showKeyboard = typing || !voiceOk;
  const listRef = useRef(null);
  const voice = useVoice(({ transcript, confidence, latencyMs }) => onSend(transcript, { sttConfidence: confidence, latencyMs }), { disabled: busy });

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [messages.length, voice.live]);

  const submit = (e) => { e.preventDefault(); const t = text.trim(); if (!t) return; onSend(t, {}); setText(''); };
  const mine = owner ? 'owner' : 'worker';
  const recording = voice.state === 'listening';

  return (
    <section className="phone-wrap" aria-label={label}>
      <div className="phone-label">{top || label}</div>
      <div className="phone">
        <div className="phone-status"><span>9:41</span><span className="phone-notch" /><span>4G ▮▮▮</span></div>
        <header className="wa-head">
          <span className="wa-back" aria-hidden="true">‹</span>
          <span className="wa-avatar" aria-hidden="true">बो</span>
          <div className="wa-who">
            <strong>BolKaam</strong>
            <small>{busy ? 'bol raha hai…' : recording ? 'sun raha hai…' : 'online'}</small>
          </div>
        </header>

        <div className="wa-chat" ref={listRef}>
          <div className="wa-day">Aaj</div>
          {notice && <div className="wa-sys">{notice}</div>}
          {messages.length === 0 && <div className="wa-sys wa-hint">{emptyHint}</div>}
          {messages.map((m) => {
            const out = m.from === mine;
            const asVoice = m.from === 'bot' || typeof m.latencyMs === 'number';
            return (
              <div key={m.id} className={`wa-msg ${out ? 'out' : 'in'} kind-${m.kind || 'plain'}`}>
                {asVoice
                  ? <VoiceNote text={m.text} outgoing={out} playing={speakingId === m.id} />
                  : <p className="wa-text">{clean(m.text)}</p>}
                <span className="wa-meta">
                  {m.latencyMs > 0 && <span className="wa-fast" title="Bolna khatam hone se jawab tak">{(m.latencyMs / 1000).toFixed(1)}s</span>}
                  {time(m.at)}{out && <span className="wa-ticks" aria-label="padha gaya">✓✓</span>}
                </span>
              </div>
            );
          })}
          {voice.live && <div className="wa-msg out wa-live"><p className="wa-text">{voice.live}</p></div>}
        </div>

        {voice.error && <p className="wa-error" role="alert">{voice.error}</p>}

        {showKeyboard ? (
          <form className="wa-input" onSubmit={submit}>
            {voiceOk && <button type="button" className="wa-kb" onClick={() => setTyping(false)} aria-label="Wapas bolkar bhejiye">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z"/></svg>
            </button>}
            <input value={text} onChange={(e) => setText(e.target.value)} autoFocus={typing}
              placeholder={owner ? 'Kaam likhiye' : 'Jawab likhiye'} aria-label="Message likhiye" />
            <button type="submit" className="wa-mic" aria-label="Bhejiye" disabled={!text.trim()}>➤</button>
          </form>
        ) : (
          <div className="wa-voicebar">
            <button type="button" className="wa-kb" onClick={() => setTyping(true)} aria-label="Likhkar bhejiye">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M20 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm-9 3h2v2h-2V8Zm0 3h2v2h-2v-2ZM8 8h2v2H8V8Zm0 3h2v2H8v-2Zm-1 2H5v-2h2v2Zm0-3H5V8h2v2Zm9 7H8v-2h8v2Zm0-4h-2v-2h2v2Zm0-3h-2V8h2v2Zm3 3h-2v-2h2v2Zm0-3h-2V8h2v2Z"/></svg>
            </button>
            <div className="wa-voicecenter">
              <div className="wa-micwrap">
                {recording && <MicWaveform active={recording} activity={voice.activity} />}
                <button type="button" className={`wa-bigmic ${recording ? 'wa-mic-on' : ''}`} disabled={busy}
                  aria-label="Mic dabakar boliye" {...voice.handlers}>
                  <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z"/></svg>
                </button>
              </div>
              <span className="wa-voicehint" aria-live="polite">
                {recording ? `Sun raha hai… 0:${String(voice.elapsed).padStart(2, '0')}  chhodiye to bhejega`
                  : busy ? 'BolKaam bol raha hai…' : 'Dabakar boliye, ya ek baar dabaiye'}
              </span>
            </div>
            <span className="wa-kb-space" aria-hidden="true" />
          </div>
        )}
      </div>
    </section>
  );
}
