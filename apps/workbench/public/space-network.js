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

export function spaceNetworkUI({ state, space, room, modal, settingsModal, button, esc, select, field, cmd, reload }) {
  const admin = () => networkAdmin(state());
  const publicRooms = () => networkRooms(space());
  const roomSelect = () => select("项目频道", "channel", publicRooms().map((r) => [r.id, r.name]), room()?.id);
  const btn = (label, action, id = "") => button(label, "mesh." + action, id);
  const links = () => space().network?.links || [];
  const allowed = () => links().filter((l) => l.side === "source" && l.actor === state().actorId &&
    l.channel === room()?.id && l.accepted && l.execute && !l.left && l.presence?.execute !== false);
  const states = { queued: "待派发", reading: "正在核对原件", review: "待客户批准回传",
    interrupted: "取证时宿主退出，需人工核对", approved: "已批准回传", delivered: "已回到原话题", blocked: "授权或原件条件不满足" };
  function copyable(label, obj) {
    return "<label>" + label + "<textarea readonly>" + esc(JSON.stringify(obj)) + "</textarea></label>";
  }
  function panel() {
    const network = space().network;
    settingsModal("空间与组网", '<div data-network-panel><h3>' + esc(space().name) + "</h3>" + btn("刷新状态", "refresh") +
      (admin() && network.card ? copyable("本空间名片", network.card) : admin() ? "<p>请先为宿主配置可互访的 HTTPS 监听。</p>" : "") +
      (canSetUpNetwork(state(), space()) ? btn("邀请空间", "invite") + btn("接受邀请", "accept") : "") +
      (network.card && admin() && !publicRooms().length ? "<p>请先创建项目公共频道。</p>" : "") +
      (links().length ? "" : "<p>当前身份没有可查看的组网连接。</p>") +
      links().map((l) => {
        const p = l.presence;
        const device = p?.online ? "在线" : "未连接";
        const joined = l.left || p?.state === "left" ? "已离网" : l.accepted ? "已入网" : "待确认";
        const actions = admin() ? networkLinkActions(l).map(args => button(...args)).join("") : "";
        const actor = l.actor === "owner" ? "来源空间所有者" : space().members?.find((m) => m.id === l.actor)?.name || l.actor;
        return "<section><h3>" + esc(l.peer) + "</h3><p>" + device + " · " + joined + " · " +
          (l.side === "source" ? "派出" : "接收") + " · " + esc(actor) + "</p><p>" +
          (l.execute && p?.execute !== false ? "允许核对" : "执行未授权") + " · " +
          (l.returns && p?.returns !== false ? "允许批准汇总回传" : "回传未授权") + "</p>" +
          (l.assistant ? "<p>执行助手 " + esc(space().assistants.find((a) => a.id === l.assistant)?.name || l.assistant) +
            " · " + esc((l.grants || []).join("、")) + "</p>" : "") +
          (l.invite && joined === "待确认" ? copyable("发给对端管理员的邀请", l.invite) : "") + actions +
          l.jobs.map((j) => "<p><b>" + esc(j.ticket) + "</b> · " + esc(states[j.state] || j.state) + " · " + esc(j.id) +
            (j.run ? " · 执行记录 " + esc(j.run) : "") +
            (j.message ? " · 原话题消息 " + esc(j.message) : "") +
            (j.delivery ? " · 回传消息 " + esc(j.delivery) : "") +
            (j.summary ? " · " + esc(j.summary) : "") +
            (admin() && canReleaseNetworkJob(l, j) ?
              btn("批准汇总回传", "release", l.id + ":" + j.id) : "") + "</p>").join("") + "</section>";
      }).join("") + "</div>");
  }
  async function act(op, id) {
    if (op === "mesh.refresh" || op === "mesh.settings") { await reload(); return panel(); }
    if (["mesh.invite", "mesh.accept"].includes(op) && !canSetUpNetwork(state(), space())) return panel();
    if (op === "mesh.invite") return settingsModal("邀请空间", field("对端空间名片 JSON", "peer", "", true) + roomSelect() +
      select("允许派单的成员", "member", [["owner", "空间所有者"], ...(space().members || []).filter((m) => m.role !== "viewer").map((m) => [m.id, m.name])]),
      async (f) => { await cmd(op, { peer: JSON.parse(f.get("peer")), channel: f.get("channel"), member: f.get("member") }); panel(); }, "生成邀请");
    if (op === "mesh.accept") {
      const docs = space().docs.filter((d) => !d.privateOwner && !d.task);
      return settingsModal("接受项目委派", field("来源空间邀请 JSON", "invitation", "", true) + roomSelect() +
        select("受托助手", "assistant", space().assistants.filter((a) => a.engine === "local").map((a) => [a.id,a.name])) +
        select("访谈录音", "audio", docs.filter((d) => d.blob?.mime?.startsWith("audio/")).map((d) => [d.id,d.title])) +
        field("访谈证据编号", "audioRef") +
        select("工单工作簿", "sheet", docs.filter((d) => /\.xlsx$/i.test(d.title)).map((d) => [d.id,d.title])) +
        field("工作簿证据编号", "sheetRef") + "<p>两份原件须已附在本项目频道。受托助手只读核对首次响应，管理员可逐单批准发送耗时、时限和证据编号。</p>",
        async (f) => { await cmd(op, { invitation: JSON.parse(f.get("invitation")), channel: f.get("channel"), assistant: f.get("assistant"),
          interview: { doc: f.get("audio"), ref: f.get("audioRef") }, workbook: { doc: f.get("sheet"), ref: f.get("sheetRef") } }); panel(); }, "授权接收");
    }
    if (op === "mesh.dispatch") return modal("跨宿主派单", select("执行空间", "link", allowed().map((l) => [l.id,l.peer])) +
      field("需核对的工单编号", "ticket"), async (f) => {
        await cmd(op, { link: f.get("link"), message: id, ticket: f.get("ticket").trim() }); panel();
      }, "派给对端助手");
    const [link, job] = id.split(":");
    const l = links().find((l) => l.id === link);
    const task = l?.jobs.find(j => j.id === job);
    const available = op === "mesh.release"
      ? task && canReleaseNetworkJob(l, task)
      : l && networkLinkActions(l).some(([, action]) => action === op);
    if (!admin() || !available) return panel();
    const title = { "mesh.leave": "离开协作网络", "mesh.revokeExecute": "撤销执行授权", "mesh.revokeReturn": "撤销回传授权",
      "mesh.release": "批准汇总回传" }[op];
    settingsModal(title, "<p>" + esc(l.peer) + " · 涉及 " + (job ? 1 : l.jobs.length) + " 条委派 · 派单成员 " + esc(l.actor) +
      "</p><p>" + (job ? "批准后，汇总将回到发起人的原话题。" : "变更立即生效，已送达记录保留。") + "</p>",
      async () => { await cmd(op, { link, job }); panel(); }, title);
  }
  return { act, panel, dispatch: (m) => !m.withdrawn && !m.privateOwner && allowed().length ? btn("跨宿主派单", "dispatch", m.id) : "" };
}
