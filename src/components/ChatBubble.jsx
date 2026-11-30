import { formatClock, formatLatency } from './formatters.js';

export default function ChatBubble({ msg, onReplay }) {
  const isOutgoing = msg.from === 'owner' || msg.from === 'worker';
  const kindClass = !isOutgoing && msg.kind ? `bubble-kind-${msg.kind}` : '';
  const latencyLabel = formatLatency(msg.latencyMs);

  return (
    <div className={`chat-row ${isOutgoing ? 'chat-row-out' : 'chat-row-in'}`}>
      <div className={`chat-bubble ${isOutgoing ? 'bubble-out' : 'bubble-in'} ${kindClass}`}>
        <div className="bubble-text">{msg.text}</div>

        <div className="bubble-meta">
          {!isOutgoing && onReplay && (
            <button
              type="button"
              className="replay-btn"
              onClick={() => onReplay(msg.text)}
              title="Replay voice"
              aria-label={`Replay: ${msg.text}`}
            >
              ▶
            </button>
          )}

          {latencyLabel !== null && (
            <span className="badge-latency" title="Voice recognition latency">
              ⚡ {latencyLabel}
            </span>
          )}

          {!isOutgoing && msg.costTag && (
            <span className={`badge-cost badge-cost-${msg.costTag}`}>
              {msg.costTag}
            </span>
          )}

          <span className="bubble-time">{formatClock(msg.at)}</span>
        </div>
      </div>
    </div>
  );
}
