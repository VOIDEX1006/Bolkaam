import { useEffect, useRef, useState } from 'react';
import { createPushToTalk } from './engine/speechEngine.js';

// Hold to talk, or tap once to start and tap again to stop.
export function useVoice(onFinal, { disabled = false } = {}) {
  const [state, setState] = useState('idle');      // idle | listening | processing
  const [live, setLive] = useState('');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [activity, setActivity] = useState({ sound: false, speech: false, pulse: 0 });
  const finalRef = useRef(onFinal);
  const stateRef = useRef('idle');                 // read in handlers: never stale
  const pttRef = useRef(null);
  const downAt = useRef(0);
  finalRef.current = onFinal;

  useEffect(() => {
    pttRef.current = createPushToTalk({
      lang: 'hi-IN',
      onInterim: (t) => setLive(t),
      onFinal: (r) => { setLive(''); finalRef.current?.(r); },
      onError: (_, msg) => { setLive(''); if (msg) setError(msg); },
      onState: (s) => { stateRef.current = s; setState(s); },
      onActivity: (a) => setActivity(a),
    });
    return () => pttRef.current?.abort();
  }, []);

  useEffect(() => {
    if (state !== 'listening') { setElapsed(0); return; }
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 250);
    return () => clearInterval(id);
  }, [state]);

  // Press = start. Release after holding = send. A quick tap keeps listening; the next tap sends.
  const handlers = {
    onPointerDown: (e) => {
      if (disabled) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (stateRef.current === 'listening') { downAt.current = 0; pttRef.current?.stop(); return; }
      // still finishing the last one? the engine delivers it first, then starts this one — never ignore a press
      setError(''); downAt.current = Date.now(); pttRef.current?.start();
    },
    onPointerUp: () => {
      if (!downAt.current) return;
      const held = Date.now() - downAt.current;
      downAt.current = 0;
      if (held >= 350) pttRef.current?.stop();                 // held = push-to-talk; short tap = keep listening
    },
    onPointerCancel: () => { if (downAt.current) { downAt.current = 0; pttRef.current?.stop(); } },
    onContextMenu: (e) => e.preventDefault(),                  // long-press on phones must not open a menu
    onKeyDown: (e) => {
      if (disabled || (e.key !== ' ' && e.key !== 'Enter') || e.repeat) return;
      e.preventDefault();
      if (stateRef.current === 'listening') pttRef.current?.stop();
      else if (stateRef.current === 'idle') { setError(''); pttRef.current?.start(); }
    },
  };

  return { state, live, error, elapsed, activity, handlers, supported: pttRef.current?.supported !== false };
}
