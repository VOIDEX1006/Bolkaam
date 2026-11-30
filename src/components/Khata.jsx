import { formatINR } from '../engine/bolkaamParser.js';
import { selectSummary } from '../state/taskReducer.js';

const when = (ms) => {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  const d = new Date(ms), today = new Date();
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours() % 12 || 12, mm = d.getMinutes();
  const t = `${h}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / 864e5);
  return diff === 0 ? t : diff === 1 ? `kal ${t}` : `${d.getDate()}/${d.getMonth() + 1} ${t}`;
};
const STATUS = {
  pending: ['chalu', 'ink-blue'], delayed: ['der se', 'ink-amber'], overdue: ['time nikla', 'ink-red'],
  partial: ['aadha mila', 'ink-red'], awaiting_cash: ['cash bataye', 'ink-amber'], blocked: ['ruka hai', 'ink-red'], done: ['ho gaya', 'ink-green'],
};
const bring = (x) => x.replace(/\b(lekar|leke|le) (aaye|aayega|aaega|aao)\b/g, '$1 aana').replace(/(लेकर|लेके|ले) (आएगा|आयेगा|आए|आये|आओ)(?=\s|$)/gu, '$1 आना');
const desc = (t) => (!t.description || ['Kaam', 'Delivery + cash', 'Cash collection', 'Delivery'].includes(t.description) ? (t.cashDue ? 'cash lena' : 'kaam') : bring(t.description.replace(/^(Delivery|Pickup): /, '')));
const time = (ms, said) => (said === false ? <span className="no-time" title="Maalik ne time nahi bataya">—</span> : when(ms));

export default function Khata({ state, demoRunning }) {
  const m = selectSummary(state);
  const d = state.draft;
  const date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <section className="khata" aria-label="Rokad bahi — kaam aur cash ka hisaab">
      <div className="khata-page">
        <div className="khata-shubh" aria-hidden="true">॥ शुभ लाभ ॥</div>
        <header className="khata-head">
          <h1>Ramesh Traders</h1>
          <p>Rokad bahi, {date}</p>
        </header>

        <div className="khata-scroll">
          <table className="khata-table">
            <thead>
              <tr><th>Samay</th><th>Kisko</th><th>Kahan, kya</th><th className="num">Lena</th><th className="num">Mila</th><th>Haal</th></tr>
            </thead>
            <tbody>
              {state.tasks.map((t) => {
                const [word, ink] = STATUS[t.status] || ['', ''];
                const due = Math.max(0, t.cashDue - t.collected);
                return (
                  <tr key={t.id} className={`row-${t.status}`}>
                    <td>{time(t.due, t.dueSaid)}</td>
                    <td><b>{t.workerName}</b></td>
                    <td className="desc" title={`${t.customer ? t.customer + ', ' : ''}${desc(t)}`}>{t.customer ? <span className="cust">{t.customer}, </span> : null}{desc(t)}</td>
                    <td className={`num ${t.highCash ? 'big' : ''} ${t.status === 'done' ? 'settled' : ''}`}>{t.cashDue ? formatINR(t.cashDue) : '—'}</td>
                    <td className="num ink-blue">{t.collected ? formatINR(t.collected) : ''}</td>
                    <td className={ink}>{t.status === 'partial' && due ? `${formatINR(due)} baaki` : word}</td>
                  </tr>
                );
              })}
              {(d ? (d.multi || [d]) : []).map((x, i) => (
                <tr key={`draft-${i}`} className="row-draft">
                  <td>{time(x.dueMs, x.dueSaid)}</td>
                  <td><b>{x.worker?.name || x.newWorker || <span className="ink-amber">kisko?</span>}</b></td>
                  <td className="desc">{x.customer ? <span className="cust">{x.customer}, </span> : null}{desc({ description: x.description, cashDue: x.amount })}</td>
                  <td className="num">{x.amount ? formatINR(x.amount) : '—'}</td>
                  <td />
                  <td>"haan" baaki</td>
                </tr>
              ))}
              {!state.tasks.length && !d && (
                <tr className="row-empty"><td colSpan={6}>
                  Khata abhi khaali hai. Maalik ke phone par mic dabaiye aur
                  karigar ka naam lekar kaam boliye. {demoRunning ? '' : 'Ya upar demo chalaiye.'}
                </td></tr>
              )}
            </tbody>
          </table>

          {(state.scheduled || []).length > 0 && (
            <div className="khata-jama">
              <h2>Aage bhejna hai</h2>
              <ul>
                {[...state.scheduled].sort((a, b) => a.at - b.at).map((x) => (
                  <li key={x.id}>
                    <span>{when(x.at)}</span>
                    <span className="sched">{x.to}: {x.text.replace(/^(Maalik|Yaad dilana tha): /, '')}</span>
                    <span className="ink-amber">{x.kind === 'reminder' ? 'yaad' : 'sandesh'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {state.ledger.length > 0 && (
            <div className="khata-jama">
              <h2>Nakad jama</h2>
              <ul>
                {state.ledger.map((l) => (
                  <li key={l.id}>
                    <span>{when(l.at)}</span>
                    <span>{l.workerName} se, {l.customer || 'kaam'} ka</span>
                    <span className={`num ink-blue ${l.highCash ? 'big' : ''}`}>{formatINR(l.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <footer className="khata-total">
          <div><span>Jama</span><strong className="ink-blue">{formatINR(m.collected)}</strong></div>
          <div><span>Baaki</span><strong className="ink-red">{formatINR(m.pendingCash)}</strong></div>
          <div><span>Kaam</span><strong>{m.done} / {m.total} ho gaye</strong></div>
          <div><span>Ruke</span><strong className={m.blocked ? 'ink-red' : ''}>{m.blocked}</strong></div>
          <p className="khata-cost">WhatsApp par aaj {m.cost.free} message muft gaye, {m.cost.batched} ek saath bheje gaye.</p>
        </footer>
      </div>
    </section>
  );
}
