import { parseEntry } from "./user-error.js";
export const networkAdmin = (state) => ["admin", "owner"].includes(state.actorRole);
export const networkRooms = (space) => space.channels.filter((room) =>
  !room.privateOwner && !room.assistantId && !room.private && !room.participantIds);
export const canSetUpNetwork = (state, space) => networkAdmin(state) && Boolean(space.network?.card) &&
  networkRooms(space).length > 0;

function authorizationReason(link, action) {
  if (link.left) return "本空间已离网";
  if (link.presence?.state === "left") return "对端已离网";
  if (!link.accepted) return "等待对端接受邀请";
  if (link.presence?.state === "invited") return "对端尚未确认组网";
  if (!link.execute) return "本空间执行未授权";
  if (link.presence?.state === "joined" && !link.presence.execute) return "对端执行未授权";
  if (action === "return") {
    if (!link.returns) return "本空间回传未授权";
    if (link.presence?.state === "joined" && !link.presence.returns) return "对端回传未授权";
  }
  return "";
}

export function networkLinkActions(link) {
  if (link.left) return [];
  const actions = [];
  if (link.presence?.state !== "left") {
    if (link.execute) actions.push(["撤销执行授权", "mesh.revokeExecute", link.id]);
    if (link.returns) actions.push(["撤销回传授权", "mesh.revokeReturn", link.id]);
  }
  actions.push(["离网", "mesh.leave", link.id]);
  return actions;
}

export const canReleaseNetworkJob = (link, job) => link.side === "target" &&
  job.state === "review" && !authorizationReason(link, "return");

export function spaceNetworkUI({ state, space, room, goRoom, modal, settingsModal, button, esc, select, field, cmd, reload }) {
  const admin = () => networkAdmin(state());
  const publicRooms = () => networkRooms(space());
  const roomSelect = () => select("项目频道", "channel", publicRooms().map((r) => [r.id, r.name]), room()?.id);
  const btn = (label, action, id = "") => button(label, "mesh." + action, id);
  const links = () => space().network?.links || [];
  const project = (link) => publicRooms().find((r) => r.id === link.channel);
  const departed = (link) => link.left || link.presence?.state === "left";
  const actorName = (link) => link.actor === "owner" ? "来源空间所有者" :
    (link.side === "source" ? space().members?.find((m) => m.id === link.actor)?.name : link.actorName) ||
    "来源空间的指定派单成员";
  function dispatchReason(link) {
    if (link.actor !== state().actorId) return "仅指定派单成员可派单";
    if (!project(link)) return "来源项目频道不可用";
    return authorizationReason(link, "execute");
  }
  const allowed = () => links().filter((l) => l.side === "source" && l.channel === room()?.id && !dispatchReason(l));
  const scopes = (executeLabel, returnLabel) =>
    '<fieldset><legend>本空间初始授权</legend><label><input type="checkbox" name="execute"> ' + executeLabel +
    '</label><label><input type="checkbox" name="returns"> ' + returnLabel + "</label></fieldset>";
  const selectedScopes = (form) => ({ execute: form.has("execute"), returns: form.has("returns") });
  const states = { queued: "待派发", reading: "正在核对原件", review: "待客户批准回传",
    interrupted: "取证时宿主退出，需人工核对", approved: "已批准回传", delivered: "已回到原话题", blocked: "授权或原件条件不满足" };
  function copyable(label, obj) {
    return "<label>" + label + "<textarea readonly>" + esc(JSON.stringify(obj)) + "</textarea></label>";
  }
  function panel() {
    const network = space().network;
    settingsModal("空间与组网", '<div data-network-panel><h3>' + esc(space().name) +
      "</h3><p>组网用于按项目委派。执行与结果回传分别授权，回传须审批。各空间仍各自管理资料和历史。</p>" +
      btn("刷新状态", "refresh") +
      (admin() && network.card ? copyable("本空间名片", network.card) : admin() ? "<p>请先为宿主配置可互访的 HTTPS 监听。</p>" : "") +
      (canSetUpNetwork(state(), space()) ? btn("邀请空间", "invite") + btn("接受邀请", "accept") : "") +
      (network.card && admin() && !publicRooms().length ? "<p>请先创建项目公共频道。</p>" : "") +
      (links().length ? "" : "<p>当前身份没有可查看的组网连接。</p>") +
      links().map((l) => {
        const p = l.presence;
        const device = l.left ? "" : p?.online === true ? "对端在线 · " :
          p?.online === false ? "对端离线 · " : "等待探测 · ";
        const joined = departed(l) ? "已离网" : l.accepted ? "已入网" : "待确认";
        const actions = admin() ? networkLinkActions(l).map(args => button(...args)).join("") : "";
        const executeReason = authorizationReason(l, "execute");
        const returnReason = authorizationReason(l, "return");
        const dispatch = l.side === "source" ? dispatchReason(l) : "";
        return "<section><h3>" + esc(l.peer) + "</h3><p>" + device + joined + " · " +
          (l.side === "source" ? "派出" : "接收") + " · " + esc(actorName(l)) +
          (project(l) ? " · " + esc(project(l).name) : "") + "</p><p>" +
          (executeReason ? "执行受限 · " + esc(executeReason) : "允许核对") + "；" +
          (returnReason ? "回传受限 · " + esc(returnReason) : "允许审批回传") + "</p>" +
          (l.side === "source" ? (dispatch ? "<p>派单受限 · " + esc(dispatch) + "</p>" :
            btn("前往项目频道派单", "project", l.id) +
            (p?.online === false ? "<p>可排队，待对端重连后复核授权。</p>" : "")) : "") +
          (l.assistant ? "<p>执行助手 " + esc(space().assistants.find((a) => a.id === l.assistant)?.name || l.assistant) +
            " · " + esc((l.grants || []).join("、")) + "</p>" : "") +
          (l.invite && joined === "待确认" ? copyable("发给对端管理员的邀请", l.invite) : "") + actions +
          l.jobs.map((j) => "<p><b>" + esc(j.ticket) + "</b> · " + esc(states[j.state] || j.state) + " · " + esc(j.id) +
            (j.run ? " · 执行记录 " + esc(j.run) : "") +
            (j.message ? " · 原话题消息 " + esc(j.message) : "") +
            (j.delivery ? " · 回传消息 " + esc(j.delivery) : "") +
            (j.summary ? " · " + esc(j.summary) : "") +
            (j.reason ? " · " + esc(j.reason) : "") +
            (l.side === "target" && j.state === "review" ? (returnReason ?
              " · " + esc(returnReason) : admin() ?
                btn("批准汇总回传", "release", l.id + ":" + j.id) : " · 需空间管理员批准") : "") + "</p>").join("") + "</section>";
      }).join("") + "</div>");
  }
  async function act(op, id) {
    if (op === "mesh.refresh" || op === "mesh.settings") { await reload(); return panel(); }
    if (["mesh.invite", "mesh.accept"].includes(op) && !canSetUpNetwork(state(), space())) return panel();
    if (op === "mesh.invite") return settingsModal("邀请空间", field("对端空间名片 JSON", "peer", "", true) + roomSelect() +
      select("允许派单的成员", "member", [["owner", "空间所有者"], ...(space().members || []).filter((m) => m.role !== "viewer").map((m) => [m.id, m.name])]) +
      scopes("允许指定成员向此项目派单", "允许汇总回到来源话题"),
      async (f) => {
        await cmd(op, { peer: parseEntry(f.get("peer"), "空间连接信息格式不正确，请重新复制完整的邀请或连接信息。"), channel: f.get("channel"),
          member: f.get("member"), ...selectedScopes(f) });
        panel();
      }, "生成邀请");
    if (op === "mesh.accept") {
      const docs = space().docs.filter((d) => !d.privateOwner && !d.task);
      return settingsModal("接受项目委派", field("来源空间邀请 JSON", "invitation", "", true) + roomSelect() +
        select("受托助手", "assistant", space().assistants.filter((a) => a.engine === "local").map((a) => [a.id,a.name])) +
        select("访谈录音", "audio", docs.filter((d) => d.blob?.mime?.startsWith("audio/")).map((d) => [d.id,d.title])) +
        field("访谈证据编号", "audioRef") +
        select("工单工作簿", "sheet", docs.filter((d) => /\.xlsx$/i.test(d.title)).map((d) => [d.id,d.title])) +
        field("工作簿证据编号", "sheetRef") + scopes("允许受托助手只读核对", "允许管理员逐单批准回传") +
        "<p>两份原件须已附在本项目频道。回传仅含首次响应耗时、时限和证据编号。</p>",
        async (f) => { await cmd(op, { invitation: parseEntry(f.get("invitation"), "空间连接信息格式不正确，请重新复制完整的邀请或连接信息。"), channel: f.get("channel"), assistant: f.get("assistant"),
          interview: { doc: f.get("audio"), ref: f.get("audioRef") }, workbook: { doc: f.get("sheet"), ref: f.get("sheetRef") }, ...selectedScopes(f) }); panel(); }, "授权接收");
    }
    if (op === "mesh.dispatch") return modal("跨宿主派单", select("执行空间", "link", allowed().map((l) => [l.id,l.peer])) +
      field("需核对的工单编号", "ticket"), async (f) => {
        await cmd(op, { link: f.get("link"), message: id, ticket: f.get("ticket").trim() }); panel();
      }, "派给对端助手");
    const [link, job] = id.split(":");
    const l = links().find((l) => l.id === link);
    if (!l) return;
    if (op === "mesh.project") {
      if (!dispatchReason(l)) goRoom(l.channel);
      return;
    }
    const task = l.jobs.find(j => j.id === job);
    const available = op === "mesh.release"
      ? task && canReleaseNetworkJob(l, task)
      : networkLinkActions(l).some(([, action]) => action === op);
    if (!admin() || !available) return panel();
    const title = { "mesh.leave": "离开协作网络", "mesh.revokeExecute": "撤销执行授权", "mesh.revokeReturn": "撤销回传授权",
      "mesh.release": "批准汇总回传" }[op];
    if (!title) return;
    const impact = op === "mesh.leave" ? "<p>此连接有 " + l.pendingJobs + " 条未完成委派。离网会停止这些委派的执行与回传。</p>" : "";
    const detail = job ?
      "本地记录批准。汇总会在双方授权有效时回到原话题。" : "变更立即生效，已送达记录保留。";
    settingsModal(title, "<p>" + esc(l.peer) + " · 派单成员 " + esc(actorName(l)) + "</p>" +
      impact + "<p>" + detail + '</p><p role="alert" data-form-error></p>',
      async () => { await cmd(op, { link, job }); panel(); }, title);
  }
  return { act, panel, dispatch: (m) => !m.withdrawn && !m.privateOwner && allowed().length ? btn("跨宿主派单", "dispatch", m.id) : "" };
}
