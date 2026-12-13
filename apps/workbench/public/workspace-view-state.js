export function createScopedWorkspaceState(getScope) {
  const memory = new Map();
  function forCurrent() {
    const { actor, role, space, local } = getScope();
    const prefix = "daily.workspace-view:" + JSON.stringify([actor, role, space]) + ":";
    const storageKey = key => prefix + key;
    return {
      get(key) {
        const id = storageKey(key);
        if (memory.has(id)) return memory.get(id);
        if (!local) return undefined;
        try { return JSON.parse(localStorage.getItem(id)) ?? undefined; } catch { return undefined; }
      },
      set(key, value) {
        const id = storageKey(key);
        memory.set(id, value);
        if (local) try { localStorage.setItem(id, JSON.stringify(value)); } catch {}
      },
      delete(key) {
        const id = storageKey(key);
        memory.delete(id);
        if (local) try { localStorage.removeItem(id); } catch {}
      },
    };
  }
  return { forCurrent, clearMemory: () => memory.clear() };
}
