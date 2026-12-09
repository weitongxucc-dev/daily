import { randomUUID } from "node:crypto";
import { forbidden } from "./access.mjs";

function getRoom(space, id) {
  const room = space?.channels.find((c) => c.id === id);
  if (
    !room ||
    room.assistantId ||
    room.privateOwner ||
    room.private ||
    room.participantIds
  )
    forbidden("跨空间连接仅支持指定的公共频道");
  return room;
}
function addMessage(room, fields) {
  const row = { id: randomUUID(), at: new Date().toISOString(), ...fields };
  room.messages.push(row);
  return row;
}
export function bridgeCommand(db, actor, op, p) {
  const space = db.spaces.find((s) => s.id === p.space);
  if (!space || (!actor.local && actor.space !== space.id)) forbidden();
  if (op === "cross.connect") {
    if (!actor.local) forbidden("请在宿主电脑上授权两个空间");
    const other = db.spaces.find((s) => s.id === p.targetSpace);
    if (!other || other.id === space.id) throw Error("请选择另一空间");
    const room = getRoom(space, p.channel),
      target = getRoom(other, p.targetChannel);
    const prior = space.bridges?.find(
      (b) =>
        b.channel === room.id &&
        b.peerChannel === target.id &&
        b.peerSpace === other.id,
    );
    if (prior) return prior.id;
    const id = randomUUID();
    function side(s, c, peer, peerRoom) {
      (s.bridges ??= []).push({
        id,
        channel: c.id,
        peerSpace: peer.id,
        peerChannel: peerRoom.id,
        peerName: peer.name,
        peerRoom: peerRoom.name,
      });
    }
    side(space, room, other, target);
    side(other, target, space, room);
    return id;
  }
  const link = space.bridges?.find((b) => b.id === p.link);
  if (!link) throw Error("连接已被解除或不存在");
  const other = db.spaces.find((s) => s.id === link.peerSpace);
  if (op === "cross.disconnect") {
    if (!actor.local) forbidden("请在宿主电脑上解除连接");
    space.bridges = space.bridges.filter((b) => b.id !== link.id);
    if (other)
      other.bridges = other.bridges?.filter((b) => b.id !== link.id) || [];
    return link.id;
  }
  if (actor.role === "viewer") forbidden();
  if (
    !other?.bridges?.some(
      (b) =>
        b.id === link.id &&
        b.peerSpace === space.id &&
        b.channel === link.peerChannel &&
        b.peerChannel === link.channel,
    )
  )
    throw Error("另一端未授权");
  const room = getRoom(space, link.channel),
    target = getRoom(other, link.peerChannel);
  const source = room.messages.find((m) => m.id === p.message);
  if (!source || source.withdrawn || source.privateOwner)
    throw Error("消息不可分享");
  const mirror = (body, author, original, reply) =>
    addMessage(target, {
      body,
      author,
      authorId: "bridge:" + space.id + ":" + actor.id,
      bridge: {
        link: link.id,
        peerMessage: original,
        space: space.name,
        channel: room.name,
      },
      ...(reply ? { reply } : {}),
    });
  if (op === "cross.share") {
    if (source.bridge || source.poll) throw Error("请选择普通频道消息");
    const same = target.messages.find(
      (m) => m.bridge?.link === link.id && m.bridge.peerMessage === source.id,
    );
    if (same) return same.id;
    return mirror(source.body, source.author, source.id).id;
  }
  if (op === "cross.reply") {
    if (source.bridge?.link !== link.id) throw Error("这条消息不属于所选连接");
    const original = target.messages.find(
      (m) => m.id === source.bridge.peerMessage,
    );
    if (!original || original.withdrawn || original.privateOwner)
      throw Error("来源已不可用");
    if (typeof p.text !== "string" || !p.text.trim() || p.text.length > 16000)
      throw Error("回复需为 1–16000 字");
    const sent = addMessage(room, {
      reply: source.id,
      body: p.text.trim(),
      author: actor.name,
      authorId: actor.id,
    });
    const echo = mirror(sent.body, actor.name, sent.id, original.id);
    sent.bridge = {
      link: link.id,
      peerMessage: echo.id,
      space: other.name,
      channel: target.name,
      sent: true,
    };
    return sent.id;
  }
  throw Error("未知跨空间操作");
}
