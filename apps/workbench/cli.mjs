import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import defaults from "./local-defaults.cjs";
const base = "http://127.0.0.1:" + defaults.port;
const [action, ...args] = process.argv.slice(2);
async function request(path, options) {
  const res = await fetch(base + path, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
async function main() {
  if (!action || action === "help") {
    console.log(`Daily CLI
  state                         输出空间、频道、任务及资料
  spaces                        列出空间
  tasks [空间ID]                 查询任务状态
  watch                         监听宿主状态版本
  pair [空间ID] [成员ID] [设备名]   为已启用的 HTTPS 入口签发一次性配对码
  send <空间ID> <频道ID> <消息>
  assign <空间ID> <频道ID> <助手ID> <要求>
  cmd <操作> <JSON 或 @文件>     使用与界面相同的命令协议
常用操作：task.note / task.pause / task.resume / task.revise / task.accept
所有写操作都可通过 DAILY_WORKBENCH_REQUEST_ID 指定重试编号。`);
    return;
  }
  if (action === "watch") {
    const res = await fetch(base + "/api/events");
    for await (const part of res.body) process.stdout.write(part);
    return;
  }
  if (action === "pair") {
    console.log(
      await request("/api/pairing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          space: args[0],
          member: args[1],
          label: args.slice(2).join(" ") || undefined,
        }),
      }),
    );
    return;
  }
  if (["state", "spaces", "tasks"].includes(action)) {
    const state = await request("/api/state");
    const s = args[0]
      ? state.spaces.find((s) => s.id === args[0])
      : state.spaces[0];
    if (action === "tasks" && !s) throw new Error("空间不存在");
    const out =
      action === "spaces"
        ? state.spaces.map(({ id, name }) => ({ id, name }))
        : action === "tasks"
          ? s.tasks.map(({ id, title, status }) => ({ id, title, status }))
          : state;
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  let op, params;
  if (action === "send") {
    op = "message.post";
    params = {
      space: args[0],
      channel: args[1],
      text: args.slice(2).join(" "),
    };
  } else if (action === "assign") {
    op = "task.create";
    params = {
      space: args[0],
      channel: args[1],
      assistant: args[2],
      text: args.slice(3).join(" "),
    };
  } else if (action === "cmd") {
    op = args[0];
    const raw = args[1] || "{}";
    params = JSON.parse(
      raw.startsWith("@") ? readFileSync(raw.slice(1), "utf8") : raw,
    );
  } else throw new Error("未知命令，使用 help 查看");
  const result = await request("/api/command", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      op,
      params,
      requestId: defaults.readEnv("REQUEST_ID") || randomUUID(),
    }),
  });
  console.log(JSON.stringify(result));
}
main().catch((e) => {
  console.error(
    e.message === "fetch failed"
      ? "本地宿主不可达，请启动 Daily。"
      : e.message,
  );
  process.exitCode = 1;
});
