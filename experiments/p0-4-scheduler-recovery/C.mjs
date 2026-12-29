import { write, review } from './agents.mjs';

export function initial() {
  return {};
}

// Derive the next transition from committed facts, with no second program counter.
export function step(state, { text, resume }) {
  if (!state.draft) {
    write(state, text);
    return 'active';
  }
  if (!state.review) {
    review(state);
    return 'waiting';
  }
  if (resume === true) {
    state.approved = true;
    return 'active';
  }
  return state.receipt ? 'done' : 'sending';
}
