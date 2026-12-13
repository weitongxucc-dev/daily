#!/usr/bin/env node
const modelFlag = process.argv.indexOf("--model");
const model = modelFlag < 0 ? "" : process.argv[modelFlag + 1];
let input = "";
process.stdin.setEncoding("utf8").on("data", chunk => { input += chunk; }).on("end", () => {
  if (model !== "routine-fixture") {
    console.log(JSON.stringify({ type: "result", is_error: true, result: "model_not_found" }));
    process.exitCode = 1;
    return;
  }
  const quote = /^(【出处\d+\.\d+】) 记录!B2 = 10:30$/m.exec(input)?.[1];
  if (!quote) throw Error("Fixture requires the original schedule.");
  const result = input.includes("提醒带可重复使用的袋子")
    ? "修订通知：周六 10:30 在图书角集合。请带可重复使用的袋子。" + quote
    : "周六集市通知：10:30 在图书角集合，欢迎自带交换物品。" + quote;
  console.log(JSON.stringify({ type: "result", subtype: "success", result }));
});
