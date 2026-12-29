// Deterministic, local author and independent reviewer. Times are in seconds.
const evidence = { id: 'BX-0681', start: 10, saved: 12, notified: 490 };

export function write(state, text) {
  const { id, start, saved, notified } = evidence;
  state.draft = {
    author: 'writer', version: 1, source: id, text,
    writeSeconds: saved - start, waitSeconds: notified - saved
  };
}

export function review(state) {
  const d = state.draft;
  if (d.author === 'reviewer' || d.source !== evidence.id ||
      evidence.start + d.writeSeconds !== evidence.saved ||
      evidence.saved + d.waitSeconds !== evidence.notified) {
    throw new Error('Review rejected');
  }
  state.review = { by: 'reviewer', version: d.version, verified: true };
}
