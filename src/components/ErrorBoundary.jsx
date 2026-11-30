import { Component } from 'react';
import { clearState } from '../state/taskReducer.js';

export default class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.error('[BolKaam UI]', err); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash">
        <p>Screen mein gadbad hui. Aapka hisaab surakshit hai.</p>
        <button onClick={() => { clearState(); location.reload(); }}>Naya din shuru karein</button>
      </div>
    );
  }
}
