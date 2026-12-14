import { documentTarget } from "./document-target.js";

const textDocument = /\.(?:md|markdown|mdown|txt|html?)$/i;
const basename = (path) => path.split(/[\\/]/).at(-1);

export function deliveryFiles(doc) {
  if (!doc || doc.deletedAt) return [];
  if (doc.files?.length) {
    const names = doc.files.map((file) => basename(file.path).toLowerCase());
    return doc.files.map((file, index) => ({
      ...documentTarget(doc, index),
      name: basename(file.path),
      showPath: names.indexOf(names[index]) !== names.lastIndexOf(names[index]),
    }));
  }
  if (!doc.markdownSource) return [];
  const target = documentTarget(doc);
  return [{ ...target, name: basename(target.path), showPath: false }];
}

export function primaryDelivery(doc) {
  const files = deliveryFiles(doc);
  const target = files.length === 1 ? files[0] : files.find((file) => file.path === doc?.primaryFile);
  if (target && textDocument.test(target.path) && target.text?.trim()) return target;
}

export function deliveryVersions(target, versions, final) {
  return versions.filter(row => row && !row.deletedAt).reverse().flatMap(row => {
    const exact = (row.files || []).flatMap((file, index) => file.path === target.path ? [index] : []);
    const indexes = target.fileIndex === -1 ? row.files?.length ? [] : [-1] : exact;
    const fileIndex = indexes.length === 1 ? indexes[0] : undefined;
    if (fileIndex === undefined) return [];
    return [{ docId: row.id, fileIndex, label: "v" + row.version + (row.version === final ? " · 内部定稿" : "") }];
  });
}

export function teamDelivery(run) {
  if (run?.status !== "completed") return;
  const summary = run.steps.find((step) => step.key === "summary");
  return (summary || run.steps.find((step) => step.key === run.primary))?.result;
}

// A group emits its eventual head. Initial snapshots and persisted replays have no candidate.
export function incomingDelivery({ previous, current, room, previousRoom, roots, topic }) {
  if (!previous || !previousRoom || !room) return;
  const oldMessages = new Map(previousRoom.messages.map((message) => [message.id, message]));
  const oldDocs = new Set(previous.docs.map((doc) => doc.id));
  const tasks = new Map(current.tasks.map((task) => [task.id, task]));
  const docs = new Map(current.docs.map((doc) => [doc.id, doc]));
  let target;
  for (const message of room.messages) {
    if (message.deleted || message.withdrawn || (topic && roots.get(message.id) !== topic && message.id !== topic)) continue;
    if (message.teamRun) {
      const final = teamDelivery(message.teamRun);
      if (final && final !== teamDelivery(oldMessages.get(message.id)?.teamRun))
        target = primaryDelivery(docs.get(final)) || target;
      continue;
    }
    if (message.forward || !message.artifact || oldMessages.get(message.id)?.artifact || oldDocs.has(message.artifact)) continue;
    const doc = docs.get(message.artifact);
    const task = tasks.get(doc?.task);
    if (message.teamSummary || task?.teamOrigin || task?.channelRole === "reviewer" ||
        task?.writing || task?.annotationReview || task?.revokedInputs?.length) continue;
    target = primaryDelivery(doc) || target;
  }
  return target;
}
