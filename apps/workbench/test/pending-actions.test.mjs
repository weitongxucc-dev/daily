import assert from "node:assert/strict";
import test from "node:test";
import { pendingActions } from "../public/pending-actions.js";

function fixture() {
  const origin = { id: "original", authorId: "alice" };
  const room = { id: "room", messages: [origin, { id: "reply", reply: origin.id, authorId: "alice" }] };
  const task = { id: "task", channel: room.id, origin: "reply", title: "Synthetic task", status: "waiting", epoch: 2,
    question: { id: "choice", text: "Choose", assignee: "alice" },
    followups: [{ id: "uncertain", steerUncertain: true, receiptEpoch: 1 }] };
  const space = { id: "one", channels: [room], tasks: [task],
    pendingProposals: [{ id: "proposal", sourceRunId: task.id }, { id: "other-proposal", sourceRunId: "hidden" }] };
  return { room, task, origin, space };
}

test("pending actions follow the originating thread and the actual receipt attempt, independent of read state", () => {
  const { room, task, space } = fixture();
  const actor = { id: "alice", role: "member" };
  const initial = pendingActions(space, actor);
  assert.deepEqual(initial.map(row => [row.kind, row.origin, row.topic]), [
    ["approval", "reply", "original"], ["question", "reply", "original"], ["receipt", "reply", "original"],
  ]);
  room.mailboxes = { "u:alice": { read: 2, inboxSeen: 2 } };
  const recovered = JSON.parse(JSON.stringify(space));
  recovered.tasks[0].epoch++;
  const after = pendingActions(recovered, actor);
  assert.equal(after.find(row => row.kind === "receipt").key, initial.find(row => row.kind === "receipt").key);
  assert.equal(task.followups[0].steerUncertain, true);
  assert.notEqual(pendingActions({ ...recovered, id: "two" }, actor)[0].key, after[0].key);
  task.question = null;
  task.followups.length = 0;
  space.pendingProposals.length = 0;
  assert.deepEqual(pendingActions(space, actor), []);
});

test("withdrawing a topic or losing the room hides all attached actions and viewer cannot operate", () => {
  const { origin, task, space } = fixture();
  const actor = { id: "alice", role: "member" };
  assert.deepEqual(pendingActions(space, { ...actor, role: "viewer" }), []);
  assert.deepEqual(pendingActions(space, { id: "bob", role: "member" }).map(row => row.kind), ["approval"]);
  assert.deepEqual(pendingActions({ ...space, channels: [] }, actor), []);
  task.revokedInputs = ["old-material"];
  assert.deepEqual(pendingActions(space, actor), []);
  delete task.revokedInputs;
  origin.withdrawn = true;
  assert.deepEqual(pendingActions(space, actor), []);
});
