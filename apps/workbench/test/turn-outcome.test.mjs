import assert from "node:assert/strict";
import test from "node:test";
import { conversationIntent, turnOutcome } from "../turn-outcome.mjs";

const writing = { conversationWork: true, turnIntent: conversationIntent("请写《科学的春天》") };
test("澄清优先于交稿，结构化问题与兼容旧模型的缺输入答复均不算交付", () => {
  assert.equal(writing.turnIntent, "draft");
  assert.deepEqual(turnOutcome(writing, JSON.stringify({
    kind: "clarification", question: "你希望保留哪一段？", options: ["开头", "结尾"],
    delivery: "不应落稿", files: [{ path: "irrelevant.md", text: "未获所需资料" }],
  })), { kind: "clarification", text: "你希望保留哪一段？", options: ["开头", "结尾"] });
  assert.equal(turnOutcome(writing, "可以帮你写。请先提供真实观察记录，我拿到材料后再开始写。").kind, "clarification");
});

test("合法纯文本稿、文件交付和日常短答分流", () => {
  const plain = "春天是什么样？窗台上，稚嫩的叶子迎着早晨的光。";
  assert.deepEqual(turnOutcome(writing, plain), { kind: "delivery", text: plain });
  const ordinary = { conversationWork: true, turnIntent: conversationIntent("豆芽为什么朝窗边生长？") };
  assert.equal(turnOutcome(ordinary, "这是植物的向光性。").kind, "answer");
  assert.equal(turnOutcome(ordinary, JSON.stringify({ delivery: "已完成", files: [{ path: "稿件.md", text: plain }] })).kind, "delivery");
  assert.equal(turnOutcome({}, "这是需验收的正式工作结论。").kind, "delivery");
});
