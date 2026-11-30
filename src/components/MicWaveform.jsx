import { useEffect, useRef, useState } from 'react';
import { WAVEFORM_BAR_COUNT, WAVEFORM_MIN_HEIGHT, computeRmsLevel, computeBarHeights } from '../engine/waveformAudio.js';

const IDLE_BARS = new Array(WAVEFORM_BAR_COUNT).fill(WAVEFORM_MIN_HEIGHT);

export default function MicWaveform({ active }) {
  const [heights, setHeights] = useState(IDLE_BARS);
  const rafRef = useRef(0);

  useEffect(() => {
    if (!active) return undefined;

    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    const AudioCtx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!media?.getUserMedia || !AudioCtx) return undefined;

    let cancelled = false;
    let stream = null;
    let audioCtx = null;
    let source = null;
    let analyser = null;
    let smoothed = 0;

    const cleanup = () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      try { source?.disconnect(); } catch { /* ignore */ }
      try { analyser?.disconnect(); } catch { /* ignore */ }
      if (stream) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
        stream = null;
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
      audioCtx = null;
      source = null;
      analyser = null;
    };

    media.getUserMedia({ audio: true }).then((s) => {
      if (cancelled) {
        s.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
        return;
      }
      stream = s;
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      const timeData = new Uint8Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (cancelled || !analyser) return;
        analyser.getByteTimeDomainData(timeData);
        analyser.getByteFrequencyData(freqData);
        const instant = computeRmsLevel(timeData);
        smoothed = smoothed * 0.72 + instant * 0.28;
        setHeights(computeBarHeights(smoothed, freqData, WAVEFORM_BAR_COUNT));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    }).catch(() => {
      // Gracefully degrade without affecting SpeechRecognition
    });

    return () => {
      cancelled = true;
      cleanup();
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
