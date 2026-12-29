import { write, review } from './agents.mjs';

export function initial(budget = 4) {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Invalid budget');
  return { queue: ['write', 'review', 'publish', 'finish'], remaining: budget };
}

// Claim and debit a single step inside the host's lease transaction.
export function step(state, { text, resume }) {
  if (resume === true) {
    state.approved = true;
    return 'active';
  }
  if (!state.remaining) return 'budget_paused';
  state.remaining--;
  switch (state.queue.shift()) {
    case 'write':
      write(state, text);
      return 'active';
    case 'review':
      review(state);
      return 'waiting';
    case 'publish': return 'sending';
    case 'finish': return 'done';
    default: throw new Error('Empty queue');
  }
}
