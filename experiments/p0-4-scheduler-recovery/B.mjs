import { write, review } from './agents.mjs';

export class Command {
  constructor({ resume }) {
    this.resume = resume;
  }
}

export function initial() {
  return { next: 'author', superstep: 0 };
}

const nodes = {
  author(state, { text }) {
    write(state, text);
    return 'check';
  },
  check(state) {
    review(state);
    return 'approval';
  },
  approval(state, { interrupt }) {
    state.approved = interrupt({ version: state.review.version });
    return 'publish';
  },
  publish() { return 'finish'; },
  finish() { return null; }
};

// One active node per super-step. Resume re-enters the interrupted node.
export function step(state, { text, resume }) {
  const command = resume === undefined ? null : new Command({ resume });
  const pause = Symbol('interrupt');
  function interrupt(question) {
    if (command) return command.resume;
    state.interrupt = question;
    throw pause;
  }
  const node = state.next;
  try {
    state.next = nodes[node](state, { text, interrupt });
  } catch (error) {
    if (error !== pause) throw error;
    return 'waiting';
  }
  delete state.interrupt;
  state.superstep++;
  if (node === 'publish') return 'sending';
  return state.next ? 'active' : 'done';
}
