const names = {
  unactivated: "未激活",
  active: "有效",
  expiring_soon: "即将到期",
  expired: "已到期",
};
const formatExpiry = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function createLicenseUI({ local, esc, button, modal, render, toast }) {
  let current;
  let generation = 0;

  function update(next) {
    generation++;
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    render();
  }

  async function refresh() {
    const version = generation;
    const response = await fetch("/api/license");
    if (!response.ok) throw Error("无法读取授权状态");
    const next = await response.json();
    if (version === generation) update(next);
  }

  function blocked() {
    return current?.canExecute === false;
  }

  function notice() {
    if (current?.reason === "clock_rollback")
      return "检测到系统时间回拨，请校准时间。历史记录与资料仍可查看和导出。";
    if (current?.reason === "storage")
      return "本机授权记录无法校验。历史记录与资料仍可查看和导出。";
    if (current?.state === "expiring_soon")
      return "授权还有 " + current.remainingDays + " 天到期。";
    if (!blocked()) return "";
    const status = current.state === "expired" ? "当前授权已到期" : "尚未激活 Daily";
    return status + "，历史记录与资料仍可查看和导出。" +
      (local() ? "输入新邀请码即可恢复助手执行。" : "请在宿主电脑上激活。");
  }

  function banner() {
    const message = notice();
    if (!message) return "";
    const action = current.canExecute ? "续期" : "输入邀请码";
    return '<div class="license-notice"><span role="status">' + esc(message) + "</span>" +
      (local() ? button(action, "license.open", "", "textbtn") : "") + "</div>";
  }

  async function open() {
    await refresh();
    modal(
      "邀请码与有效期",
      '<dl class="license-details">' +
        "<dt>授权状态</dt><dd>" + esc(names[current.state]) + "</dd>" +
        "<dt>剩余天数</dt><dd>" + esc(current.remainingDays) + " 天</dd>" +
        "<dt>到期时间</dt><dd>" +
        (current.expiresAt ? esc(formatExpiry.format(new Date(current.expiresAt))) : "—") +
        "</dd>" +
        "<dt>套餐</dt><dd>" + esc(current.plan || "—") + "</dd>" +
        "<dt>授权类型</dt><dd>" +
        (current.tier === "team" ? "团队" : current.tier === "personal" ? "个人" : "—") +
        "</dd></dl>" +
        (current.reason ? "<p>" + esc(notice()) + "</p>" : "") +
        (local()
          ? '<label>邀请码<input name="code" type="password" maxlength="4096" autocomplete="off" spellcheck="false" required></label>' +
            '<p class="license-error" role="alert" data-form-error></p>'
          : "<p>邀请码可在宿主电脑上兑换。</p>"),
      local() ? async (form) => {
        const response = await fetch("/api/license/activate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: form.get("code") }),
        });
        const next = await response.json();
        if (!response.ok) throw Error(next.error);
        update(next);
        toast("邀请码已兑换，助手执行已启用");
      } : undefined,
      "兑换邀请码",
    );
  }

  return { refresh, update, blocked, notice, banner, open };
}
