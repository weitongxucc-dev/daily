import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { host, until } from "./network-fixture.mjs";
import { teamSignature } from "../public/team-plans.js";

const root = mkdtempSync(join(tmpdir(), "daily-team-cli-"));
const exe = process.env.MIRADESK_TEST_EXE;
const bin =
  process.platform === "win32"
    ? join(root, "node_modules/@anthropic-ai/claude-code/cli.js")
    : join(root, "claude");
const oldPath = process.env.PATH;
let h;
try {
  mkdirSync(dirname(bin), { recursive: true });
  const record = join(root, "counts");
  writeFileSync(
    bin,
    "#!/usr/bin/env node\n" +
      'const fs=require("node:fs");const record=' +
      JSON.stringify(record) +
      ";\n" +
      'const emit=v=>console.log(JSON.stringify(v));process.stdin.resume();process.stdin.on("end",()=>{\n' +
      'const model=process.argv[process.argv.indexOf("--model")+1];const seen=fs.existsSync(record);fs.appendFileSync(record,model+"\\n");\n' +
      'if (model==="fixture-block"){setTimeout(()=>process.exit(1),60000);return;}\n' +
      'if (!seen) {emit({type:"result",is_error:true,result:"test error"});process.exitCode=1;return;}\n' +
      'emit({type:"result",subtype:"success",result:"待决项：换到周三？",usage:{input_tokens:10,output_tokens:8}});});',
    { mode: 0o755 },
  );
  process.env.PATH = root + delimiter + oldPath;
  h = await host("team-fixture", "127.0.0.1", exe && join(dirname(exe), "resources/app/host.mjs"));
  const lead = (await h.snapshot()).assistants.find((a) => a.engine === "local");
  const member = await h.command("member.save", { name: "普通协作者", role: "member" });
  const peer = await h.paired(member);
  for (const mode of ["retry", "revoke", "cancel", "remove"]) {
    const id2 = await h.command("assistant.save", {
      name: "普通助手 " + mode,
      engine: "claude",
      model: mode === "retry" ? "fixture-retry" : "fixture-block",
      role: "阅读初稿",
    });
    const second = (await h.snapshot()).assistants.find((a) => a.id === id2);
    const data = { name: mode, lead: lead.id, assistants: [lead.id, id2], members: [member] };
    const channel = await h.command("team.create", data);
    const source = await h.command("doc.save", { channel, title:"读书会初稿", body:"周末下午两点，二楼阅览室。" });
    const id = await h.command("message.post", { channel, text: "拟定下季度读书会初稿", docs:[source] });
    const view = async () => (await h.snapshot()).channels.find((c) => c.id === channel);
    const plan = {
      channel,
      id,
      signature: teamSignature(await view()),
      expectedRevision: 0,
      leadRevision: 0,
      primary: lead.id,
      budget: 4,
      stop: "pause",
      steps: [lead, second].map((a, i) => ({
        assistant: a.id,
        after: i ? lead.id : "",
        profileRevision: a.profileRevision || 0,
        docs: i ? [] : [{id:source,revision:1}],
        instruction: "阅读初稿",
      })),
    };
    const progress = async () => (await view()).messages[0].teamRun;
    await assert.rejects(peer.command("team.confirm", plan));
    await h.command("team.confirm", plan);
    await assert.rejects(h.command("team.confirm", plan));
    const count = () => (existsSync(record) ? readFileSync(record, "utf8").trim().split("\n").length : 0);
    if (mode === "retry") {
      const failed = await until(progress, (r) => r.status === "failed");
      const next = failed.steps[1];
      const retry = { channel, id, step: id2, expectedAttempts: 1 };
      await assert.rejects(peer.command("team.retry", retry));
      await assert.rejects(peer.command("task.resume", { id: next.task }));
      await assert.rejects(h.command("session.enqueue", { id: next.task, text: "不受控追加" }));
      await h.command("team.retry", retry);
      const result = await until(progress, (r) => r.status === "completed");
      assert.equal(result.used, 4);
      assert.deepEqual(
        result.steps.map((x) => x.attempts),
        [1, 2, 1],
      );
      assert.equal(result.steps[0].result, failed.steps[0].result);
      assert.equal(count(), 2);
      console.log("通过：真实宿主受控 CLI 首次失败、拒绝绕行、重试一次，总控汇总");
    } else {
      const expected = 3 + ["revoke", "cancel", "remove"].indexOf(mode);
      await until(count, (n) => n === expected);
      if (mode === "remove")
        await h.command("team.update", { ...data, id: channel, members: [], expectedRevision: 1 });
      else await h.command("team." + mode, { channel, id });
      await delay(300);
      const stopped = await progress();
      assert.equal(stopped.status, mode === "cancel" ? "canceled" : "revoked");
      assert.equal(stopped.used, 2);
      assert.equal(count(), expected);
      assert.equal(stopped.steps.at(-1).task, undefined);
      assert.equal(
        (await view()).messages.some((m) => m.teamSummary),
        false,
      );
      const t = (await h.snapshot()).tasks.find((t) => t.id === stopped.steps[1].task);
      assert.equal(t.status, "archived");
      await assert.rejects(h.command("task.resume", { id: t.id }));
      console.log("通过：执行中 " + mode + "，阻止后续调用");
    }
  }
} finally {
  process.env.PATH = oldPath;
  await h?.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
