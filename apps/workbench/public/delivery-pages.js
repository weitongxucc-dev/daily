// A page reference always identifies a file in one immutable delivery revision.
export function deliveryPage(space, taskId, docId, version, path) {
  const task = space.tasks.find((row) => row.id === taskId);
  const doc = space.docs.find((row) => row.id === docId);
  if (!task || !doc || doc.task !== task.id || !task.versions.includes(doc.id) ||
      !Number.isInteger(version) || version !== doc.version || typeof path !== "string" ||
      !/\.html?$/i.test(path) || /[\\:?#\u0000-\u001f]/.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..")) return;
  const files = doc.files || [];
  const index = files.findIndex((f) => f.path === path);
  if (index < 0 || typeof files[index].text !== "string" ||
      files.some((f, i) => i !== index && f.path === path)) return;
  const channel = space.channels.find((row) => row.id === task.channel);
  return { index, shared: Boolean(channel && !channel.privateOwner && !channel.assistantId &&
    !task.privateOwner && !doc.privateOwner) };
}
