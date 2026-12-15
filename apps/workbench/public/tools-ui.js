import { parseEntry } from "./user-error.js";
import { toolCatalog } from "./tool-catalog.js";
export function toolboxUI({
  space,
  state,
  button,
  esc,
  field,
  modal,
  cmd,
  toast,
}) {
  const manages = () => ["owner", "admin"].includes(state().actorRole);
  function show() {
    const s = space();
    modal(
      "MCP 工具目录",
      toolCatalog
        .map((tool) => {
          const entry = s.toolbox?.[tool.id];
          return (
            '<article class="op-schedule"><div class="cardtop"><b>' +
            esc(tool.name) +
            "</b><small>" +
            (entry ? "已安装" : "内置") +
            "</small></div><p>" +
            esc(tool.description) +
            '</p><div class="actions">' +
            (entry
              ? manages()
                ? button("试用", "tool.try", tool.id) +
                  button("配置助手", "tool.bind", tool.id) +
                  button("卸载", "tool.remove", tool.id)
                : ""
              : manages()
                ? button("安装", "tool.install", tool.id)
                : "") +
            "</div></article>"
          );
        })
        .join("") +
        (state().localClient
          ? "<h3>外部 MCP 服务</h3>" +
            (s.connectors || [])
              .map(
                (c) =>
                  '<div class="op-line"><div><b>' +
                  esc(c.name) +
                  "</b><small>" +
                  esc(c.url) +
                  "</small></div>" +
                  button("浏览工具", "ext.list", c.id) +
                  button("移除", "ext.remove", c.id) +
                  "</div>" + (c.bindings || []).map((b) => '<div class="op-line"><span>' +
                    esc(b.tool) + " · " + esc(s.assistants.find((a) => a.id === b.assistant)?.name || "助手已移除") +
                    " · " + (b.enabled ? "已启用" : "已停用") + "</span>" +
                    button(b.enabled ? "停用审查工具" : "启用审查工具", "ext.toggle", c.id + ":" + b.id) + "</div>").join(""),
              )
              .join("") +
            button("添加服务", "ext.add")
          : ""),
    );
  }
  async function act(op, id) {
    if (op === "tool.catalog") return show();
    const s = space(),
      tool = toolCatalog.find((t) => t.id === id),
      entry = s.toolbox?.[id];
    if (!tool) return;
    if (op === "tool.install") {
      await cmd(op, { tool: id });
      return show();
    }
    if (op === "tool.remove")
      return modal(
        "卸载" + tool.name,
        "<p>之后新派的任务不再附加此工具。</p>",
        async () => {
          await cmd(op, { tool: id });
          show();
        },
        "卸载",
      );
    if (!entry) return;
    if (op === "tool.bind")
      return modal(
        "配置" + tool.name,
        "<p>派单时启用。工具分析任务引用的文本，结果随本轮资料交给助手。</p>" +
          s.assistants
            .map(
              (a) =>
                '<div class="op-line"><b>' +
                esc(a.name) +
                "</b>" +
                button(
                  entry.assistants.includes(a.id) ? "停用" : "启用",
                  "tool.toggle",
                  id + ":" + a.id,
                ) +
                "</div>",
            )
            .join(""),
      );
    if (op === "tool.try")
      return modal(
        "试用" + tool.name,
        field("输入文本", "text", "", true),
        async (f) => {
          const res = await fetch("/api/tool-preview", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              space: s.id,
              tool: id,
              text: f.get("text"),
            }),
          });
          const data = await res.json();
          if (!res.ok) throw Error(data.error);
          modal(
            tool.name + "结果",
            '<pre class="docbody">' + esc(data.text) + "</pre>",
          );
        },
        "运行",
      );
  }
  async function route(op, id) {
    if (op.startsWith("ext.")) {
      const s = space(),
        conn = s.connectors?.find((c) => c.id === id.split(":")[0]);
      if (op === "ext.add")
        return modal(
          "添加 MCP 服务",
          field("显示名称", "name") +
            '<label>Streamable HTTP 地址<input type="url" name="url" required></label>',
          async (f) => {
            await cmd("connector.add", Object.fromEntries(f));
            show();
          },
          "添加服务",
        );
      if (!conn) return;
      if (op === "ext.toggle") {
        const binding = conn.bindings.find((b) => b.id === id.slice(conn.id.length + 1));
        await cmd("connector.toggle", { id: conn.id, binding: binding.id, enabled: !binding.enabled });
        return show();
      }
      if (op === "ext.bind") {
        const tool = decodeURIComponent(id.slice(conn.id.length + 1));
        return modal("配置审查工具 · " + tool,
          '<label>审查助手<select required name="assistant">' + s.assistants.map((a) =>
            '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>').join("") + '</select></label>' +
          field("发送给服务的 JSON 参数", "args", "{}", true) +
          "<p>每次邀审可选用此工具。仅发送这里填写的参数，请勿填写凭据。</p>",
          async (f) => {
            await cmd("connector.bind", { id: conn.id, assistant: f.get("assistant"), tool, args: parseEntry(f.get("args"), "工具参数格式不正确，请检查 JSON 的引号和括号。") });
            show();
          }, "保存并启用");
      }
      if (op === "ext.remove")
        return modal(
          "移除 " + conn.name,
          "<p>此空间将移除该服务的连接配置。</p>",
          async () => {
            await cmd("connector.remove", { id: conn.id });
            show();
          },
          "移除",
        );
      async function call(action, params = {}) {
        const res = await fetch("/api/connector", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ space: s.id, id: conn.id, action, ...params }),
        });
        const data = await res.json();
        if (!res.ok) throw Error(data.error);
        return data.result;
      }
      if (op === "ext.list") {
        const list = await call("list");
        modal(
          conn.name,
          list.length
            ? list
                .map(
                  (t) =>
                    "<article><b>" +
                    esc(t.name) +
                    "</b><p>" +
                    esc(t.description) +
                    '</p><details><summary>参数格式</summary><pre class="docbody">' +
                    esc(JSON.stringify(t.inputSchema, null, 2)) +
                    "</pre></details>" +
                    button(
                      "输入参数",
                      "ext.run",
                      conn.id + ":" + encodeURIComponent(t.name),
                    ) +
                    button("配置审查工具", "ext.bind", conn.id + ":" + encodeURIComponent(t.name)) + "</article>",
                )
                .join("")
            : "<p>服务未列出标注为只读的工具。</p>",
        );
        return;
      }
      if (op === "ext.run") {
        const tool = decodeURIComponent(id.slice(id.indexOf(":") + 1));
        modal(
          tool,
          "<p>参数将发往 " +
            esc(conn.url) +
            "</p>" +
            field("JSON 参数", "args", "{}", true),
          async (f) => {
            const result = await call("call", {
              tool,
              args: parseEntry(f.get("args"), "工具参数格式不正确，请检查 JSON 的引号和括号。"),
            });
            modal("工具结果", '<pre class="docbody">' + esc(result) + "</pre>");
          },
          "发送参数并运行",
        );
        return;
      }
    }
    if (op !== "tool.toggle") return act(op, id);
    const [tool, assistant] = id.split(":");
    await cmd("tool.assign", {
      tool,
      assistant,
      enabled: !space().toolbox[tool].assistants.includes(assistant),
    });
    return act("tool.bind", tool);
  }
  return { route };
}
