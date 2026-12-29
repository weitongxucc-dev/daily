import { graph } from './graph.mjs';

function wrap(text) {
  if (typeof text !== 'string') throw new Error('invalid snippet');
  const escaped = text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<untrusted-data>${escaped}</untrusted-data>`;
}

export async function context(db, projectId, adapter, {timeoutMs=100, warn=console.warn} = {}) {
  const facts = graph(db,projectId);
  if (!adapter) return {facts, snippets:[]};
  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise((_,reject) => {
      timer = setTimeout(() => {
        reject(new Error('timeout'));
        controller.abort();
      },timeoutMs);
    });
    const rows = await Promise.race([timeout, adapter.recall({projectId,signal:controller.signal})]);
    const snippets = rows.map(row => {
      if (row.projectId !== projectId) throw new Error('unscoped recall');
      return wrap(row.text);
    });
    return {facts,snippets};
  } catch (error) {
    warn(controller.signal.aborted ? '辅助记忆响应超时，已跳过。' : '辅助记忆不可用，已跳过。');
    return {facts,snippets:[]};
  } finally {
    clearTimeout(timer);
  }
}
