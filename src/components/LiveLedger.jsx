import { formatClock, formatDueTime, formatINR } from './formatters.js';

const STATUS_LABELS = {
  pending: 'Pending',
  delayed: 'Delayed',
  overdue: 'Overdue',
  blocked: 'Blocked',
  partial: 'Partial cash',
  awaiting_cash: 'Awaiting cash',
  done: 'Done',
};

export default function LiveLedger({ state, clockMs }) {
  const { tasks = [], ledger = [] } = state;
  const simNow = clockMs + (state.simOffsetMs || 0);

  return (
    <section className="panel panel-ledger" aria-label="Live Tasks and Cash Ledger">
      <div className="panel-header ledger-header">
        <div className="ledger-header-title">
          <h2 className="panel-title">Live Ledger</h2>
          <span className="panel-subtitle">Tasks &amp; Cash Khata</span>
        </div>
        <div className="ledger-counts">
          <span className="count-pill">{tasks.length} tasks</span>
          <span className="count-pill">{ledger.length} entries</span>
        </div>
      </div>

      <div className="ledger-split">
        <div className="ledger-section tasks-section">
          <div className="section-heading">Tasks</div>
          {tasks.length === 0 ? (
            <div className="ledger-empty">
              Abhi koi task nahi hai. Owner chat se kaam boliye ya Demo Step 1 dabaiye.
            </div>
          ) : (
            <div className="task-list">
              {tasks.map((task) => {
                const statusLabel = STATUS_LABELS[task.status] || task.status;
                return (
                  <article
                    key={task.id}
                    className={`task-card status-${task.status}`}
                  >
                    <div className="task-card-top">
                      <div className="task-who">
                        <span className="task-worker">{task.workerName}</span>
                        <span className="task-sep">→</span>
                        <span className="task-customer">
                          {task.customer || 'Customer'}
                        </span>
                      </div>
                      <div className="task-badges">
                        {task.highCash && (
                          <span className="badge-high-cash">High cash</span>
                        )}
                        <span className={`badge-status status-pill-${task.status}`}>
                          {statusLabel}
                        </span>
                      </div>
                    </div>

                    <div className="task-desc">{task.description || 'Kaam'}</div>

                    <div className="task-metrics">
                      <div className="metric-item">
                        <span className="metric-label">Cash due</span>
                        <span className="metric-val">{formatINR(task.cashDue)}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Collected</span>
                        <span className="metric-val metric-collected">
                          {formatINR(task.collected)}
                        </span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Due time</span>
                        <span className="metric-val">
                          {formatDueTime(task.due, simNow)}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="ledger-section cash-section">
          <div className="section-heading">Cash Ledger</div>
          {ledger.length === 0 ? (
            <div className="ledger-empty">
              Koi cash entry abhi record nahi hui hai.
            </div>
          ) : (
            <ul className="cash-list">
              {[...ledger].reverse().map((entry) => (
                <li
                  key={entry.id}
                  className={`cash-row ${entry.highCash ? 'cash-row-high' : ''}`}
                >
                  <div className="cash-row-main">
                    <span className="cash-who">
                      {entry.workerName}
                      {entry.customer ? ` · ${entry.customer}` : ''}
                    </span>
                    <span className="cash-time">{formatClock(entry.at)}</span>
                  </div>
                  <div className="cash-row-right">
                    {entry.highCash && (
                      <span className="badge-high-cash">High cash</span>
                    )}
                    <span className="cash-amount">{formatINR(entry.amount)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
