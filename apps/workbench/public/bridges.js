export function bridgesUI({
  state,
  space,
  room,
  modal,
  settingsModal,
  button,
  esc,
  select,
  field,
  cmd,
  toast,
}) {
  const name = (b) => b.peerName + " / " + b.peerRoom;
  const links = (c) => space().bridges?.filter((b) => b.channel === c.id) || [];
  function card(m) {
    if (!m.bridge || m.withdrawn) return "";
    const label =
      (m.bridge.sent ? "已回复至 " : "来自 ") +
      m.bridge.space +
      " / " +
      m.bridge.channel;
    return (
      "<small>" +
      esc(label) +
      "</small>" +
      (links(room()).some((b) => b.id === m.bridge.link) &&
      state().actorRole !== "viewer"
        ? button("跨空间回复", "cross.reply", m.id, "textbtn")
        : "")
    );
  }
  function shareButton(m) {
    return !m.withdrawn &&
      !m.privateOwner &&
      !m.poll &&
      !m.bridge &&
      state().actorRole !== "viewer" &&
      links(room()).length
      ? button("分享到其他空间", "cross.share", m.id)
      : "";
  }
  function settings() {
    const s = space(),
      rows = s.bridges || [];
    settingsModal(
      "跨空间连接",
      '<div data-bridge-list>' + (rows.length
        ? rows
            .map(
              (b) =>
                '<div class="op-line"><div><b>' +
                esc(s.channels.find((c) => c.id === b.channel)?.name) +
                "</b><small>" +
                esc(name(b)) +
                "</small></div>" +
                (state().localClient
                  ? button("解除连接", "cross.disconnect", b.id)
                  : "") +
                "</div>",
            )
            .join("")
        : "<p>此空间还没有连接其他频道。</p>") +
        "</div>" + (state().localClient ? button("连接两个频道", "cross.connect") : ""),
    );
  }
  async function act(op, id) {
    const s = space(),
      r = room();
    if (op === "cross.settings") return settings();
    if (op === "cross.connect") {
      const publicRooms = (s) =>
        s.channels.filter(
          (c) =>
            !c.assistantId &&
            !c.privateOwner &&
            !c.private &&
            !c.participantIds,
        );
      const others = state()
        .spaces.filter((o) => o.id !== s.id)
        .flatMap((o) =>
          publicRooms(o).map((c) => [
            o.id + ":" + c.id,
            o.name + " / " + c.name,
          ]),
        );
      if (!others.length) {
        toast("先创建第二个空间及一个公共频道");
        return;
      }
      return settingsModal(
        "连接两个频道",
        select(
          "当前空间频道",
          "channel",
          publicRooms(s).map((c) => [c.id, c.name]),
          r.id,
        ) +
          select("对端空间与频道", "target", others) +
          "<p>两个频道的协作者均可主动分享选中的消息正文。</p>",
        async (f) => {
          const [targetSpace, targetChannel] = f.get("target").split(":");
          await cmd(op, {
            channel: f.get("channel"),
            targetSpace,
            targetChannel,
          });
          settings();
        },
        "授权连接",
      );
    }
    if (op === "cross.disconnect")
      return settingsModal(
        "解除跨空间连接",
        "<p>已送达的消息保留在各自频道。解除后将停止新的分享与回传。</p>",
        async () => {
          await cmd(op, { link: id });
          settings();
        },
        "解除连接",
      );
    const m = r.messages.find((m) => m.id === id);
    if (!m) return;
    if (op === "cross.share")
      return modal(
        "分享到其他空间",
        select(
          "接收频道",
          "link",
          links(r).map((b) => [b.id, name(b)]),
        ) +
          '<p class="prose">' +
          esc(m.body) +
          "</p><small>发送此刻的正文快照，附件和话题记录留在当前空间。</small>",
        async (f) => {
          await cmd(op, { link: f.get("link"), message: m.id });
          toast("已送达所选频道");
        },
        "分享正文",
      );
    if (op === "cross.reply")
      return modal(
        "回复至 " + m.bridge.space + " / " + m.bridge.channel,
        field("回复正文", "text", "", true),
        async (f) => {
          await cmd(op, {
            link: m.bridge.link,
            message: m.id,
            text: f.get("text"),
          });
          toast("回复已送达两个频道");
        },
        "发送至两个频道",
      );
  }
  return { act, card, shareButton };
}
