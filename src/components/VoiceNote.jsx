import { useState } from 'react';
import { speak } from '../engine/speechEngine.js';

const clean = (t) => t.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*/u, '');
function bars(text) {
  let h = 0; for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: 30 }, (_, i) => 22 + ((h >> (i % 24)) & 7) * 9 + (i % 5) * 3);
}
const fmt = (s) => `0:${String(s).padStart(2, '0')}`;

export default function VoiceNote({ text, outgoing, playing: autoPlaying }) {
  const [playing, setPlaying] = useState(false);
  const words = clean(text);
  const dur = Math.max(1, Math.ceil(words.length / 13));
  const on = playing || autoPlaying;
  const play = async () => { setPlaying(true); await speak(words); setPlaying(false); };
  return (
    <div className={`vn ${outgoing ? 'vn-out' : ''}`}>
      <div className="vn-row">
        <button className="vn-play" onClick={play} aria-label={on ? 'Bol raha hai' : 'Suniye'}>
          {on ? <span className="vn-pause" /> : <span className="vn-tri" />}
        </button>
        <div className={`vn-wave ${on ? 'vn-wave-on' : ''}`} aria-hidden="true">
          {bars(words).map((h, i) => <i key={i} style={{ height: `${Math.min(h, 100)}%`, animationDelay: `${i * 40}ms` }} />)}
        </div>
        <span className="vn-dur">{fmt(dur)}</span>
      </div>
      <p className="vn-text">{words}</p>
    </div>
  );
}
