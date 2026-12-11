import { randomUUID } from "node:crypto";
import { mayDecideReview } from "./delegation.mjs";
import { itemCommand } from "./planning.mjs";
import { locationLabel } from "./public/original-evidence.js";

export function prepareReviewedDelivery(space, params) {
  const actor = params.actorId || "owner";
  const item = space.items.find(row => row.id === params.id);
  const room = space.channels.find(row => row.id === item?.channel);
  const origin = room?.messages.find(row => row.id === item.message && !row.withdrawn);
  if (!origin || [item, room, origin].some(row => row.privateOwner && row.privateOwner !== actor)
    || !mayDecideReview(space, item, actor)) throw Error("仅事项负责人可从原话题准备交付");
  const decision = item.decisions?.find(row => row.id === params.decision);
  if (!decision) throw Error("请先核对证据并定案");
  if (decision.delivery) return decision.delivery.item;
  if (item.decisions.at(-1) !== decision || params.expectedRevision !== item.revision)
    throw Error("审查已更新，请重新核对最新定案");
  const reviews = item.reviews.filter(row => row.state !== "canceled");
  const judged = reviews.map(review => {
    const run = space.tasks.find(row => row.id === review.task);
    const latest = run?.versions.at(-1);
    const verdict = item.decisions.findLast(row => row.reviewId === review.id && row.draft === latest);
    if (!latest || !verdict) throw Error("仍有审查意见待负责人处理");
    for (const cite of verdict.citations) {
      const grant = review.grants.find(row => row.doc === cite.doc && !row.revoked);
      const doc = space.docs.find(row => row.id === cite.doc);
      if (!grant || !doc || (doc.privateOwner && doc.privateOwner !== room.privateOwner))
        throw Error("定案引用的证据授权已变更，请重新核对");
    }
    return verdict;
  });
  const evidence = (item.reviewWrites || []).filter(write => write.status === "completed" &&
    judged.some(row => row.task === write.run && row.citations.some(cite => cite.doc === write.source.doc)));
  const title = ("方案交付 · " + item.title).slice(0, 120);
  const citations = judged.flatMap(row => row.citations.map(cite =>
    cite.title + " · v" + cite.revision + " · " + locationLabel(cite) + "：" + cite.quote));
  const body = [decision.after.summary, "", "定案依据", ...judged.map(row => row.reason),
    "", "证据出处", ...new Set(citations)].join("\n");
  if (body.length > 200000) throw Error("交付稿正文超过 200,000 字，请缩小审查范围");
  const at = new Date().toISOString();
  const source = { item: item.id, decision: decision.id, decisions: judged.map(row => row.id),
    drafts: judged.map(row => row.draft), evidence: evidence.map(write => write.evidence) };
  const solution = itemCommand(space, "item.create", { actorId: actor, actorName: params.actorName, title,
    body: decision.after.summary, channel: room.id, owner: item.owner });
  const downstream = space.items.find(row => row.id === solution);
  const doc = { id: randomUUID(), title, body, channel: room.id, created: at, revision: 1,
    creatorId: actor, editorId: actor, editor: params.actorName || "我",
    reviewedSource: { ...source, solution }, ...(room.privateOwner && { privateOwner: room.privateOwner }) };
  const message = { id: randomUUID(), at, author: params.actorName || "我", authorId: actor,
    reply: origin.id, body: "已根据定案准备方案交付 · T-" + downstream.seq, docs: [doc.id] };
  downstream.reviewedSource = { ...source, doc: doc.id };
  downstream.message = message.id;
  decision.delivery = { item: solution, doc: doc.id };
  room.messages.push(message);
  item.log.push({ id: randomUUID(), at, author: message.author, type: "event", text: message.body });
  item.updated = at;
  item.revision++;
  space.docs.unshift(doc);
  return solution;
}
