const names = {
  claude: "Claude Code",
  codex: "Codex",
  kimi: "Kimi Code",
  rea: "REA CLI",
};
const title = "扫描并导入本机对话";
const days = 30;

async function request(path, payload) {
  const response = await fetch(
    "/api/discovery/" + path,
    payload && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "无法连接本机扫描服务");
  return result;
}

export function createDiscovery({
  state,
  space,
  esc,
  date,
  modal,
  load,
  goTask,
  toast,
}) {
  let agents, agentRequest, sessionRequest;
  function scanAgents() {
    return (agentRequest ??= request("agents")
      .then((value) => {
        agents = value.agents;
        return agents;
      })
      .finally(() => {
        agentRequest = undefined;
      }));
  }
  function scanSessions() {
    return (sessionRequest ??= request("sessions?days=" + days));
  }
  function preload() {
    scanAgents().catch(() => {});
    scanSessions().catch(() => {
      sessionRequest = undefined;
    });
  }
  function engineOptions(entries) {
    if (!state().localClient) return entries;
    const installed = (id) =>
      agents?.find((agent) => agent.id === id)?.installed ??
      state().engines[id];
    return entries.map(([id, label]) => [
      id,
      id === "local"
        ? label
        : label + (installed(id) ? " · 本机已安装" : " · 本机未发现"),
    ]);
  }
  function agentRows() {
    return agents
      .map(
        (agent) =>
          '<div class="settingrow"><b>' +
          esc(names[agent.id]) +
          "</b><small>" +
          esc(
            [
              agent.installed
                ? agent.version
                  ? "已安装 · " + agent.version
                  : "已安装"
                : "未发现",
              agent.authHint,
            ].join(" · "),
          ) +
          "</small></div>",
      )
      .join("");
  }
  async function settings(container, refresh = false) {
    if (!state().localClient) return;
    try {
      if (!agents || refresh) await scanAgents();
      container.innerHTML = agentRows();
    } catch {
      container.textContent = "无法读取本机引擎状态";
    }
  }
  function projectRows(projects, known) {
    return projects
      .map(
        (project) =>
          '<fieldset class="discovery-project"><legend><label><input type="checkbox" data-project> ' +
          esc(project.name) +
          '</label></legend><small class="discovery-path">' +
          esc(project.cwd) +
          "</small>" +
          project.sessions
            .map((session) => {
              const imported = known.has(session.id);
              return (
                '<label class="discovery-session"><input type="checkbox" name="session" value="' +
                esc(session.id) +
                (imported ? '" disabled' : '" checked') +
                "><span><b>" +
                esc(session.title) +
                "</b><small>" +
                esc(
                  names[session.engine] +
                    " · 约 " +
                    session.turns +
                    " 轮 · " +
                    date(session.lastActiveAt),
                ) +
                (imported ? " · 已导入" : "") +
                "</small></span></label>"
              );
            })
            .join("") +
          "</fieldset>",
      )
      .join("");
  }
  async function open() {
    if (!state().localClient) return;
    const destination = space();
    modal(
      title,
      '<p class="discovery-path">导入到 ' +
        esc(destination.name) +
        " · 近 30 天 · Claude Code / Codex</p>" +
        '<div data-discovery-results aria-busy="true"><p role="status">正在扫描本机…</p></div>' +
        '<p data-form-error role="alert"></p>',
      async (form) => {
        const groups = dialogForm.querySelectorAll(".discovery-project");
        for (const group of groups) group.disabled = true;
        try {
          const result = await request("import", {
            space: destination.id,
            selection: form.getAll("session"),
            days,
          });
          await load();
          if (space().id === destination.id && result.sessionIds.length)
            goTask(result.sessionIds[0]);
          toast(
            "已导入 " +
              result.imported +
              " 条，跳过 " +
              result.skipped +
              " 条" +
              (result.unavailable
                ? "，" + result.unavailable + " 条已不可用"
                : ""),
          );
        } finally {
          for (const group of groups) group.disabled = false;
        }
      },
      "导入所选会话",
    );
    const dialogForm = document.getElementById("modalForm");
    const submit = dialogForm.querySelector("footer .primary");
    submit.disabled = true;
    const [agentResult, sessionResult] = await Promise.allSettled([
      scanAgents(),
      scanSessions(),
    ]);
    sessionRequest = undefined;
    if (!dialogForm.isConnected || !dialogForm.closest("dialog").open) return;
    const results = dialogForm.querySelector("[data-discovery-results]");
    const known = new Set(
      state().spaces.flatMap((entry) =>
        entry.tasks.map((task) => task.externalSession?.id),
      ),
    );
    results.innerHTML =
      "<h3>本机引擎</h3>" +
      (agentResult.status === "fulfilled"
        ? agentRows()
        : '<p role="status">无法读取本机引擎状态</p>') +
      "<h3>可导入的会话</h3>" +
      (sessionResult.status === "rejected"
        ? '<p role="alert">扫描失败，请重试。</p><button class="btn" type="button" data-act="discovery.open">重新扫描</button>'
        : sessionResult.value.projects.length
          ? projectRows(sessionResult.value.projects, known)
          : '<p role="status">近 30 天没有找到可导入的会话。</p>');
    const projects = [...results.querySelectorAll(".discovery-project")].map(
      (group) => ({
        toggle: group.querySelector("[data-project]"),
        choices: [...group.querySelectorAll('input[name="session"]:enabled')],
      }),
    );
    function updateSelection() {
      for (const { toggle, choices } of projects) {
        const count = choices.filter((choice) => choice.checked).length;
        toggle.disabled = !choices.length;
        toggle.checked = count > 0 && count === choices.length;
        toggle.indeterminate = count > 0 && count < choices.length;
      }
      submit.disabled = !results.querySelector(
        'input[name="session"]:enabled:checked',
      );
    }
    results.addEventListener("change", ({ target }) => {
      const project = projects.find(({ toggle }) => toggle === target);
      if (project)
        for (const input of project.choices) input.checked = target.checked;
      updateSelection();
    });
    updateSelection();
    results.removeAttribute("aria-busy");
  }
  function history(task) {
    const session = task.externalSession;
    if (!session) return "";
    return (
      '<section class="discovery-history" aria-label="已导入对话"><h3>已导入 · ' +
      esc(names[session.engine]) +
      '</h3><p class="discovery-path">' +
      esc("约 " + session.turns + " 轮 · " + date(session.lastActiveAt)) +
      "</p>" +
      (session.cwd
        ? '<p class="discovery-path">' + esc(session.cwd) + "</p>"
        : "") +
      "<details><summary>近期对话预览</summary>" +
      session.preview
        .map(
          ({ role, text }) =>
            "<div><b>" +
            esc(role === "user" ? "用户" : names[session.engine]) +
            '</b><p class="prose">' +
            esc(text) +
            "</p></div>",
        )
        .join("") +
      (session.sourceFile
        ? '<p class="discovery-path">原始记录 · ' +
          esc(session.sourceFile) +
          "</p>"
        : "") +
      "</details></section>"
    );
  }
  return { preload, open, settings, engineOptions, history };
}
