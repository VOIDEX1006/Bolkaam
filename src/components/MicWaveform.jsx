import { useEffect, useRef, useState } from 'react';
import { WAVEFORM_BAR_COUNT, WAVEFORM_MIN_HEIGHT, computeBarHeights } from '../engine/waveformAudio.js';

const IDLE_BARS = new Array(WAVEFORM_BAR_COUNT).fill(WAVEFORM_MIN_HEIGHT);

export default function MicWaveform({ active, activity }) {
  const [heights, setHeights] = useState(IDLE_BARS);
  const rafRef = useRef(0);
  const activityRef = useRef(activity);
  useEffect(() => {
    activityRef.current = activity;
  }, [activity]);

  useEffect(() => {
    if (!active) return undefined;

    let cancelled = false;
    let smoothed = 0;
    const freqProxy = new Uint8Array(32);

    const tick = (ts) => {
      if (cancelled) return;
      const act = activityRef.current || {};
      const recentPulse = act.pulse && Date.now() - act.pulse < 450;
      const target = recentPulse ? 0.85 : act.speech ? 0.65 : act.sound ? 0.35 : 0;
      smoothed = smoothed * 0.78 + target * 0.22;

      if (smoothed > 0.02) {
        const phase = ts * 0.012;
        for (let i = 0; i < freqProxy.length; i++) {
          freqProxy[i] = Math.round(120 + 110 * Math.abs(Math.sin(phase + i * 0.7)));
        }
      } else {
        freqProxy.fill(0);
      }

      setHeights(computeBarHeights(smoothed, freqProxy, WAVEFORM_BAR_COUNT));
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      setHeights(IDLE_BARS);
    };
  }, [active]);

  if (!active) return null;

  const half = (WAVEFORM_BAR_COUNT - 1) / 2;
  return (
    <div className="wa-micwave" aria-hidden="true">
      {heights.map((h, i) => {
        const dist = Math.abs(i - half) / half;
        const opacity = Number((0.9 - dist * 0.55).toFixed(2));
        return <span key={i} className="wa-micwave-bar" style={{ height: `${h}px`, opacity }} />;
      })}
    </div>
  );
}
