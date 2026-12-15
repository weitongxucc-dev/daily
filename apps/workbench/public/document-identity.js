export const revisionOf = d => d.version || d.revision || 1;
export function workspaceLabel(w) {
  return w?.id === "default" && w.name === "Default-Workspace" ? "默认工作区" : w?.name;
}
export function documentIdentity(space, d) {
  const w = space.fileWorkspaces?.find(w => w.id === d.fileWorkspace);
  const source = workspaceLabel(w) || (d.fileWorkspace === "default" ? "默认工作区" :
    d.fileWorkspace || (d.task ? "助手交稿" : d.blob ? "上传原件" : "资料库"));
  const path = d.filePath || d.title;
  const label = [source, path, "v" + revisionOf(d)];
  if (space.docs.some(x => x.id !== d.id && !x.deletedAt && x.title === d.title &&
      x.fileWorkspace === d.fileWorkspace && x.filePath === d.filePath && revisionOf(x) === revisionOf(d)))
    label.push("编号 " + d.id.slice(-8));
  return label.join(" · ");
}
