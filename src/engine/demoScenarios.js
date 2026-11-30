// demoScenarios.js — 4-step, zero-mic judge demo. 100% deterministic: each step dispatches
// the same actions a real voice session would, so judges see the real engine at work.

import { ACTIONS } from '../state/taskReducer.js';

const O = (text) => ({ type: ACTIONS.OWNER_UTTERANCE, text });
const R = (workerId, text) => ({ type: ACTIONS.WORKER_UTTERANCE, workerId, text });

export const DEMO_STEPS = [
  {
    id: 'assign',
    title: '1 · Task + correction',
    subtitle: 'Owner bolta hai, galti turant theek',
    actions: [
      O('Raju, Sharma ji ke yahan 20 bori cement deliver karna, 11 baje tak, 5000 cash lena'),
      O('5000 nahi, 4500'),
      O('haan'),
    ],
  },
  {
    id: 'nudge',
    title: '2 · Missed deadline',
    subtitle: 'Time nikla → BolKaam khud yaad dilata hai',
    actions: [
      { type: ACTIONS.ADVANCE_TIME, toNextDue: true },
      R('raju', 'Traffic hai, 12 baje tak pahunch jaunga'),
    ],
  },
  {
    id: 'partial',
    title: '3 · Partial cash + blocker',
    subtitle: '"3000 diye, baaki kal" · "dukaan band thi"',
    actions: [
      R('raju', 'Sharma ji ne 3000 diye, baaki kal denge'),
      R('raju', 'haan'),
      O('Sonu, Gupta ji, 2000'),
      O('haan'),
      R('sonu', 'Gupta ji ki dukaan band thi'),
    ],
  },
  {
    id: 'summary',
    title: '4 · Evening summary 🔊',
    subtitle: 'Ek bolti hui report',
    actions: [{ type: ACTIONS.EVENING_SUMMARY }],
  },
];

/**
 * Play one step. dispatch must be the React dispatch; speakOutbox(state) is optional —
 * if your UI already speaks state.outbox in a useEffect, just pass gapMs to leave room for it.
 * Returns when done; pass an AbortSignal to stop mid-way.
 */
export async function playDemoStep(step, dispatch, { gapMs = 2200, signal } = {}) {
  for (const a of step.actions) {
    if (signal?.aborted) return;
    dispatch({ ...a, now: Date.now(), demo: true });
    await new Promise((r) => setTimeout(r, gapMs));
  }
}
