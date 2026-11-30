import { formatINR } from '../engine/bolkaamParser.js';

export { formatINR };

export function formatClock(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDueTime(dueMs, refMs = Date.now()) {
  if (!dueMs) return '—';
  const ref = new Date(refMs);
  const due = new Date(dueMs);
  const refDay = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()).getTime();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  const diffDays = Math.round((dueDay - refDay) / 86400000);
  const timeStr = formatClock(dueMs);
  if (diffDays === 0) return `Aaj, ${timeStr}`;
  if (diffDays === 1) return `Kal, ${timeStr}`;
  if (diffDays === 2) return `Parso, ${timeStr}`;
  return `${due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${timeStr}`;
}

export function formatLatency(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return null;
  if (ms < 100) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
