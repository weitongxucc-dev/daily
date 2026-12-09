export function createPublisher({
  getSpace,
  getState,
  esc,
  icon,
  head,
  empty,
  button,
  date,
  field,
  select,
  modal,
  cmd,
  toast,
  changeTab,
}) {
  const get = (id) => getSpace().publications?.find((p) => p.id === id);
  const editable = () =>
    getState().localClient || ["owner", "admin"].includes(getState().actorRole);
  const docs = () => getSpace().docs.filter((d) => !d.blob && !d.privateOwner);
  function anchor(p, version, label) {
    const path = version
      ? "/pv/" + encodeURIComponent(p.id) + "/" + version + "/"
      : "/p/" + encodeURIComponent(p.id) + "/";
    return (
      '<a class="btn" target="_blank" rel="noopener noreferrer" href="' +
      esc(path) +
      '">' +
      label +
      "</a>"
    );
  }
  function catalog() {
    const pubs = [...(getSpace().publications || [])].reverse();
    return (
      head(
        "发布控制台",
        "版本、预览和稳定访问地址",
        editable() ? button("新建发布", "pub-new", "", "btn primary") : "",
      ) +
      '<div class="scrollarea listing">' +
      (pubs.length
        ? pubs
            .map(
              (p) =>
                '<article class="record">' +
                icon("globe") +
                "<div><b>" +
                esc(p.title) +
                "</b><small>" +
                (p.active ? "在线 · v" + p.current : "已撤回") +
                " · " +
                p.versions.length +
                " 个版本 · " +
                date(p.events.at(-1)?.at || p.created) +
                '</small></div><div class="actions">' +
                (p.active ? anchor(p, null, "打开") : "") +
                button("版本记录", "pub-history", p.id) +
                "</div></article>",
            )
            .join("")
        : empty(
            "globe",
            "还没有发布内容",
            "从空间资料或任务交付创建一个稳定的本机访问地址。",
            button("打开资料库", "tab", "docs"),
          )) +
      "</div>"
    );
  }
  function newPub(docId) {
    const list = docs();
    if (!list.length) {
      toast("先在资料库创建文本或派发一项交付。");
      return;
    }
    modal(
      "新建发布",
      select(
        "选择资料",
        "doc",
        list.map((d) => [d.id, d.title]),
        docId || list[0].id,
      ) +
        '<label>发布名称（可选）<input name="name" maxlength="160" placeholder="默认使用资料标题"></label>',
      async (f) => {
        await cmd("publish.create", { id: f.get("doc"), title: f.get("name") });
        changeTab("globe");
        toast("已生成稳定访问地址");
      },
      "发布",
    );
  }
  function history(p) {
    if (!p) {
      toast("发布不存在");
      return;
    }
    const controls = editable()
      ? button("准备新版本", "pub-stage", p.id) +
        (p.active ? button("撤回发布", "pub-revoke", p.id) : "")
      : "";
    const events = {
      share: "开放独立站点",
      unshare: "关闭独立站点",
      stage: "冻结预览",
      live: "上线",
      rollback: "回滚",
      revoke: "撤回",
    };
    const items = [...p.versions]
      .reverse()
      .map((v) => {
        const wasLive = p.events.some(
          (e) =>
            ["live", "rollback"].includes(e.kind) && e.version === v.number,
        );
        const live = p.active && p.current === v.number,
          action = wasLive ? "pub-rollback" : "pub-promote";
        return (
          '<article class="record"><div><b>v' +
          v.number +
          " · " +
          esc(v.title) +
          "</b><small>" +
          (live ? "当前在线" : wasLive ? "历史版本" : "待上线") +
          " · " +
          (v.kind === "site" ? "静态站点" : "文本") +
          " · " +
          date(v.created) +
          '</small></div><div class="actions">' +
          (p.active ? anchor(p, v.number, "预览") : "") +
          (editable() && !live
            ? button(
                wasLive ? (p.active ? "回滚到此版" : "恢复上线") : "上线此版",
                action,
                p.id + ":" + v.number,
              )
            : "") +
          "</div></article>"
        );
      })
      .join("");
    modal(
      p.title,
      '<div class="docmeta">' +
        (p.active ? "在线 · v" + p.current : "已撤回") +
        '</div><div class="actionrow">' +
        (p.active ? anchor(p, null, "打开固定地址") : "") +
        controls +
        (getState().localClient && getState().siteOrigin && p.active
          ? button(
              p.publicVersion === p.current
                ? "关闭独立站点"
                : "开放此版到独立站点",
              "pub-visibility",
              p.id,
            )
          : "") +
        (getState().siteOrigin && p.active && p.publicVersion === p.current
          ? "<p>对外地址 <code>" +
            esc(getState().siteOrigin + "/p/" + p.id + "/") +
            "</code></p>"
          : "") +
        "</div><h3>版本记录</h3>" +
        items +
        "<details><summary>操作记录</summary>" +
        [...p.events]
          .reverse()
          .map(
            (e) =>
              "<p>" +
              esc(date(e.at)) +
              " · " +
              esc(events[e.kind] || e.kind) +
              " v" +
              e.version +
              "</p>",
          )
          .join("") +
        "</details>",
    );
  }
  async function action(name, id) {
    const pub = get(id.split(":")[0]);
    switch (name) {
      case "pub-visibility": {
        const enabled = pub.publicVersion !== pub.current;
        const pricing =
          enabled && getState().siteCheckout
            ? '<label>Stripe 一次性 Price ID（留空免费）<input name="price" autocomplete="off" maxlength="106" pattern="price_[A-Za-z0-9]+"></label>'
            : "";
        modal(
          enabled ? "开放当前版本" : "关闭独立站点",
          (enabled
            ? "<p>此版本将通过独立入口提供，下一次切换版本后需要重新授权。</p>"
            : "<p>独立站点地址将停止返回内容。</p>") + pricing,
          async (f) => {
            await cmd("publish.visibility", {
              id: pub.id,
              expectedRevision: pub.revision,
              enabled,
              price: f.get("price")?.trim() || "",
            });
            history(get(pub.id));
          },
          enabled ? "开放当前版本" : "关闭访问",
        );
        return;
      }
      case "publish":
      case "pub-new":
        newPub(id);
        return;
      case "pub-history":
        history(pub);
        return;
      case "pub-stage": {
        const list = docs();
        if (!list.length) {
          toast("没有可用于更新的文本或静态站点资料");
          return;
        }
        modal(
          "准备新版本",
          select(
            "资料",
            "doc",
            list.map((d) => [d.id, d.title]),
            list[0].id,
          ) +
            select(
              "发布方式",
              "op",
              [
                ["publish.stage", "先冻结版本，稍后上线"],
                ["publish.update", "立即切换固定地址到新版"],
              ],
              "publish.stage",
            ),
          async (f) => {
            await cmd(f.get("op"), {
              id: pub.id,
              doc: f.get("doc"),
              expectedRevision: pub.revision,
            });
            toast("新版本已保存");
          },
          "保存版本",
        );
        return;
      }
      case "pub-promote":
      case "pub-rollback": {
        const version = Number(id.split(":")[1]);
        modal(
          "切换到 v" + version,
          "<p>固定访问地址将立即显示这个版本，其他版本保留在历史中。</p>",
          async () => {
            await cmd(
              name === "pub-promote" ? "publish.promote" : "publish.rollback",
              { id: pub.id, version, expectedRevision: pub.revision },
            );
            toast("已上线 v" + version);
          },
          "确认切换",
        );
        return;
      }
      case "pub-revoke":
        modal(
          "撤回发布",
          "<p>固定地址和版本预览地址将停止提供内容，版本记录会保留。</p>",
          async () => {
            await cmd("publish.revoke", {
              id: pub.id,
              expectedRevision: pub.revision,
            });
            toast("已撤回发布");
          },
          "确认撤回",
        );
        return;
    }
  }
  return { catalog, action };
}
