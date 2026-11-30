import { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_STEPS, playDemoStep } from '../engine/demoScenarios.js';
import { voiceCapabilities } from '../engine/speechEngine.js';
import { ACTIONS, clearState, selectSummary } from '../state/taskReducer.js';
import { formatINR } from './formatters.js';

export default function TopDemoBar({ state, dispatch, onBeforeReset }) {
  const [activeStepId, setActiveStepId] = useState(null);
  const abortRef = useRef(null);

  const summary = selectSummary(state);
  const caps = useMemo(() => voiceCapabilities(), []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handlePlayStep = async (step) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setActiveStepId(step.id);

    try {
      await playDemoStep(step, dispatch, { signal: ctrl.signal });
    } finally {
      if (abortRef.current === ctrl) {
        setActiveStepId(null);
      }
    }
  };

  const handleReset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setActiveStepId(null);
    onBeforeReset?.();
    clearState();
    dispatch({ type: ACTIONS.RESET });
  };

  return (
    <header className="top-bar">
      <div className="top-bar-main">
        <div className="brand-block">
          <span className="brand-logo" aria-hidden="true">🎙</span>
          <div>
            <h1 className="brand-title">BolKaam</h1>
            <p className="brand-sub">Bolo, kaam pakka</p>
          </div>
        </div>

        <div className="demo-controls" role="group" aria-label="Judge demo steps">
          {DEMO_STEPS.map((step) => {
            const isRunning = activeStepId === step.id;
            return (
              <button
                key={step.id}
                type="button"
                className={`demo-btn ${isRunning ? 'demo-btn-active' : ''}`}
                onClick={() => handlePlayStep(step)}
                title={step.subtitle}
              >
                {step.title}
              </button>
            );
          })}

          <button
            type="button"
            className="btn-reset"
            onClick={handleReset}
          >
            Reset demo
          </button>
        </div>

        <div className="kpi-strip" aria-label="Live summary KPIs">
          <div className="kpi-chip kpi-collected">
            <span className="kpi-label">Collected</span>
            <span className="kpi-value">{formatINR(summary.collected)}</span>
          </div>
          <div className="kpi-chip kpi-pending">
            <span className="kpi-label">Pending</span>
            <span className="kpi-value">{formatINR(summary.pendingCash)}</span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">Done</span>
            <span className="kpi-value">{summary.done}/{summary.total}</span>
          </div>
          <div className={`kpi-chip ${summary.blocked > 0 ? 'kpi-blocked' : ''}`}>
            <span className="kpi-label">Blocked</span>
            <span className="kpi-value">{summary.blocked}</span>
          </div>
          <div className="kpi-chip kpi-cost" title="WhatsApp 24h free service window vs batched messages">
            <span className="kpi-label">Msgs</span>
            <span className="kpi-value">
              {summary.cost.free} free · {summary.cost.batched} batched
            </span>
          </div>
        </div>
      </div>

      {!caps.stt && (
        <div className="stt-banner" role="status">
          Voice ke liye Chrome kholiye — tab tak demo buttons use kariye
        </div>
      )}
    </header>
  );
}
