export const WAVEFORM_BAR_COUNT = 22;
export const WAVEFORM_MIN_HEIGHT = 4;
export const WAVEFORM_MAX_HEIGHT = 54;

/** Compute normalized speech energy (0..1) from AnalyserNode time-domain bytes. */
export function computeRmsLevel(timeDomainBytes) {
  if (!timeDomainBytes || !timeDomainBytes.length) return 0;
  let sumSq = 0;
  for (let i = 0; i < timeDomainBytes.length; i++) {
    const centered = (timeDomainBytes[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / timeDomainBytes.length);
  return Math.min(1, Math.max(0, (rms - 0.012) * 5.5));
}

/** Map live speech level and frequency bins into symmetrical bar heights (px). */
export function computeBarHeights(level, freqBytes, count = WAVEFORM_BAR_COUNT) {
  const half = (count - 1) / 2;
  const heights = new Array(count);
  for (let i = 0; i < count; i++) {
    const dist = Math.abs(i - half) / half; // 0 near mic button, 1 at outer edges
    const envelope = Math.max(0.22, 1 - dist * 0.78);
    const binIdx = freqBytes && freqBytes.length ? Math.min(freqBytes.length - 1, Math.floor(dist * 14) + 1) : 0;
    const binNorm = freqBytes && freqBytes.length ? freqBytes[binIdx] / 255 : 0;
    const energy = level * 0.72 + level * binNorm * 0.45;
    heights[i] = Math.round(WAVEFORM_MIN_HEIGHT + Math.min(1, energy) * envelope * (WAVEFORM_MAX_HEIGHT - WAVEFORM_MIN_HEIGHT));
  }
  return heights;
}
