import { traceKey } from "./chat-trace.js";

const statuses = {
  running: "进行中",
  completed: "已完成",
  failed: "失败",
  interrupted: "已中断",
};
const engines = { codex: "Codex", claude: "Claude", kimi: "Kimi" };
function day(value) {
  const d = new Date(value);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function filteredUsage(space, filter = {}) {
  const rows = [];
  for (const task of space.tasks)
    for (const row of task.usage || []) {
      const at = day(row.started);
      if (
        (filter.task && task.id !== filter.task) ||
        (filter.engine && row.engine !== filter.engine) ||
        (filter.model && row.model !== filter.model) ||
        (filter.from && at < filter.from) ||
        (filter.to && at > filter.to)
      )
        continue;
      rows.push({ ...row, task: task.id, title: task.title });
    }
  return rows.sort((a, b) => b.started.localeCompare(a.started));
}
export function estimate(row) {
  return row.counts && row.rate
    ? (row.counts.input * row.rate.input +
        row.counts.output * row.rate.output) /
        1_000_000
    : null;
}
export function usageCSV(rows) {
  const table = [
    [
      "开始时间",
      "结束时间",
      "任务",
      "任务 ID",
      "轮次",
      "状态",
      "引擎",
      "模型",
      "输入 token",
      "输出 token",
      "币种",
      "每百万输入费率",
      "每百万输出费率",
      "估算费用",
      "缓存命中输入 token",
      "缓存写入 token",
    ],
  ];
  for (const r of rows)
    table.push([
      r.started,
      r.finished,
      r.title,
      r.task,
      r.epoch,
      statuses[r.status],
      r.engine,
      r.model,
      r.counts?.input,
      r.counts?.output,
      r.rate?.currency,
      r.rate?.input,
      r.rate?.output,
      estimate(r),
      r.counts?.cacheRead,
      r.counts?.cacheWrite,
    ]);
  return (
    "\uFEFF" +
    table
      .map((row) =>
        row
          .map((cell) => {
            let value = String(cell ?? "");
            if (typeof cell === "string" && /^\s*[=+@-]/.test(value))
              value = "'" + value;
            return '"' + value.replace(/"/g, '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
function downloadCSV(rows) {
  const url = URL.createObjectURL(
    new Blob([usageCSV(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "Daily-用量-" + day(new Date()) + ".csv";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function usageUI({
  space,
  state,
  esc,
  btn,
  modal,
  select,
  cmd,
  goTask,
}) {
  const filters = new Map();
  const opts = () => filters.get(space().id) || {};
  const num = (n) => n.toLocaleString("zh-CN", { maximumFractionDigits: 8 });
  const cost = (r) =>
    estimate(r) === null
      ? r.counts
        ? "未设置费率"
        : "用量未知"
      : r.rate.currency + " " + num(estimate(r));
  function open() {
    const rows = filteredUsage(space(), opts()),
      totals = new Map();
    let input = 0,
      output = 0,
      unknown = 0,
      unpriced = 0;
    for (const r of rows) {
      if (!r.counts) {
        unknown++;
        continue;
      }
      input += r.counts.input;
      output += r.counts.output;
      if (!r.rate) {
        unpriced++;
        continue;
      }
      totals.set(
        r.rate.currency,
        (totals.get(r.rate.currency) || 0) + estimate(r),
      );
    }
    const summary = [
      rows.length + " 轮",
      "已报告输入 " + (rows.length > unknown ? num(input) + " token" : "未知"),
      "输出 " + (rows.length > unknown ? num(output) + " token" : "未知"),
      ...[...totals].map(([unit, n]) => "估算 " + unit + " " + num(n)),
      ...(unknown ? [unknown + " 轮用量未知"] : []),
      ...(unpriced ? [unpriced + " 轮未定价"] : []),
    ];
    modal(
      "用量与费用估算",
      "<p data-usage-summary>" +
        summary.map(esc).join(" · ") +
        '</p><div class="actions">' +
        btn(
          Object.values(opts()).some(Boolean) ? "筛选 · 已启用" : "筛选",
          "usage.filters",
        ) +
        btn("导出 CSV", "usage.csv") +
        (state().localClient ? btn("设置费率", "usage.rates") : "") +
        "</div>" +
        (rows.length
          ? '<ol class="usage-list">' +
            rows
              .map(
                (r) =>
                  "<li>" +
                  btn(esc(r.title), "usage.task", r.task, "recordlink") +
                  btn("查看本轮过程", "trace.open", traceKey({ taskId: r.task, epoch: r.epoch }), "textbtn") +
                  "<small>" +
                  esc(new Date(r.started).toLocaleString("zh-CN")) +
                  " · " +
                  esc(engines[r.engine] || r.engine) +
                  " · " +
                  esc(r.model || "引擎默认") +
                  " · " +
                  esc(statuses[r.status]) +
                  "</small><span>" +
                  (r.counts
                    ? "输入 " +
                      num(r.counts.input) +
                      " / 输出 " +
                      num(r.counts.output) +
                      " · 缓存命中 " + (r.counts.cacheRead == null ? "未上报" : num(r.counts.cacheRead) + " token") +
                      (r.counts.cacheWrite == null ? "" : " · 缓存写入 " + num(r.counts.cacheWrite) + " token") +
                      " · "
                    : "") +
                  esc(cost(r)) +
                  "</span></li>",
              )
              .join("") +
            "</ol>"
          : "<p>当前范围还没有引擎执行记录。</p>") +
        "<small>按已记录的 token 和执行时的费率估算。缓存输入按同一输入费率计，金额与供应商账单可能不同。</small>",
    );
  }
  function rates() {
    const rules = space().usageRates || [];
    modal(
      "空间费率",
      "<p>按每百万 token 设置。指定模型的费率优先，其他模型使用引擎默认费率。</p>" +
        btn("添加费率", "usage.editRate", "", "btn primary") +
        '<ul class="usage-list">' +
        rules
          .map(
            (r, i) =>
              "<li>" +
              btn(
                esc(engines[r.engine]) + " · " + esc(r.model || "引擎默认"),
                "usage.editRate",
                i,
                "recordlink",
              ) +
              "<small>" +
              esc(r.currency) +
              " · 输入 " +
              num(r.input) +
              " / 输出 " +
              num(r.output) +
              "</small></li>",
          )
          .join("") +
        "</ul>" +
        btn("返回用量", "usage.open"),
    );
  }
  function editRate(index) {
    const rule = index === "" ? null : space().usageRates?.[Number(index)];
    const edit = rule || {
      engine: "codex",
      model: "",
      currency: "CNY",
      input: "",
      output: "",
    };
    modal(
      rule ? "修改费率" : "添加费率",
      (rule
        ? "<p>" +
          esc(engines[edit.engine]) +
          " · " +
          esc(edit.model || "引擎默认") +
          "</p>"
        : select("引擎", "engine", Object.entries(engines), edit.engine) +
          '<label>模型（留空应用于此引擎）<input name="model" maxlength="120"></label>') +
        select(
          "币种",
          "currency",
          [
            ["CNY", "人民币 CNY"],
            ["USD", "美元 USD"],
          ],
          edit.currency,
        ) +
        [
          ["input", "每百万输入 token"],
          ["output", "每百万输出 token"],
        ]
          .map(
            ([k, name]) =>
              "<label>" +
              name +
              '<input name="' +
              k +
              '" type="number" min="0" max="1000000" step="any" required value="' +
              esc(edit[k]) +
              '"></label>',
          )
          .join("") +
        (rule ? btn("移除此费率", "usage.removeRate", index, "textbtn") : ""),
      async (f) => {
        await cmd("usage.rate", {
          engine: rule?.engine || f.get("engine"),
          model: rule?.model ?? f.get("model"),
          currency: f.get("currency"),
          input: Number(f.get("input")),
          output: Number(f.get("output")),
        });
        rates();
      },
      "保存费率",
    );
  }
  function act(action, id) {
    if (action === "usage.open") return open();
    if (action === "usage.rates") return rates();
    if (action === "usage.editRate") return editRate(id ?? "");
    if (action === "usage.removeRate") {
      const r = space().usageRates[Number(id)];
      return modal(
        "移除当前费率？",
        "<p>后续轮次将重新匹配费率，历史估算保留。</p>",
        async () => {
          await cmd("usage.rate", {
            engine: r.engine,
            model: r.model,
            remove: true,
          });
          rates();
        },
        "移除",
      );
    }
    if (action === "usage.csv")
      return downloadCSV(filteredUsage(space(), opts()));
    if (action === "usage.task") {
      document.querySelector("#dialog").close();
      goTask(id);
      return;
    }
    if (action === "usage.filters") {
      const f = opts(),
        models = [
          ...new Set(
            filteredUsage(space())
              .map((r) => r.model)
              .filter(Boolean),
          ),
        ].sort();
      modal(
        "筛选用量",
        select("会话", "task", [["", "全部"], ...space().tasks.filter((t) => t.usage?.length)
          .map((t) => [t.id, t.title])], f.task || "") +
        select(
          "引擎",
          "engine",
          [["", "全部"], ...Object.entries(engines)],
          f.engine || "",
        ) +
          select(
            "模型",
            "model",
            [["", "全部"], ...models.map((x) => [x, x])],
            f.model || "",
          ) +
          [
            ["from", "开始日期"],
            ["to", "结束日期"],
          ]
            .map(
              ([k, name]) =>
                "<label>" +
                name +
                '<input type="date" name="' +
                k +
                '" value="' +
                esc(f[k] || "") +
                '"></label>',
            )
            .join(""),
        (data) => {
          const v = Object.fromEntries(data);
          if (v.from && v.to && v.from > v.to)
            throw Error("结束日期早于开始日期");
          filters.set(space().id, v);
          open();
        },
        "应用",
      );
    }
  }
  return { act };
}
