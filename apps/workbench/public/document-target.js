// fileIndex is the original index in doc.files. Only -1 selects the direct body.
export function documentTarget(doc, fileIndex = -1) {
  if (!doc || !Number.isSafeInteger(fileIndex) || fileIndex < -1) return null;
  const file = fileIndex === -1 ? null : doc.files?.[fileIndex];
  if (fileIndex !== -1 && !file) return null;
  return {
    docId: doc.id,
    fileIndex,
    revision: doc.task ? doc.version : doc.revision || 1,
    path: file ? file.path : doc.filePath || doc.title,
    text: file ? file.text : doc.body,
  };
}
