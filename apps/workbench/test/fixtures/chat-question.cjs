#!/usr/bin/env node
// Deterministic, isolated CLI for the question -> resume UI test.
if (!process.argv.includes("fixture-question")) process.exit(1);
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", s => input += s);
process.stdin.on("end", () => {
  const emit = event => console.log(JSON.stringify(event));
  const model = "fixture-question";
  emit({type:"system",subtype:"init",model});
  const result = input.includes("二楼阅览室")
    ? "周六一起读书吗？\n\n这周六下午两点，我们在二楼阅览室见。带上一本你喜欢的书，选一段最想分享的文字。到时见！"
    : JSON.stringify({ask:"活动在哪儿，几点开始？",options:[]});
  emit({type:"assistant",message:{model,content:[{type:"text",text:result}]}});
  emit({type:"result",subtype:"success",result,usage:{input_tokens:98,output_tokens:36}});
});
