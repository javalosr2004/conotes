import assert from "node:assert/strict";
import { test } from "node:test";
import { schema } from "@conotes/core";
import type { StepJson } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { Step } from "prosemirror-transform";
import { blockIds, blockIdsPlugin } from "../plugins/blockIds";
import {
  collabPlugin,
  createOutbox,
  rebaseLocalSteps,
  remoteTransaction,
  stepsOf,
} from "./collabClient";
import type { StepBatch } from "./collabClient";

interface Broadcast {
  steps: StepJson[];
  clientId: string;
}

function fakeAuthority(doc: Node): {
  submit(batch: StepBatch, clientId: string): boolean;
  doc(): Node;
  log: Broadcast[];
} {
  let current = doc;
  const log: Broadcast[] = [];
  return {
    log,
    doc: () => current,
    submit(batch, clientId) {
      if (batch.version !== log.length) return false;
      for (const json of batch.steps) {
        const result = Step.fromJSON(schema, json).apply(current);
        if (result.doc === null) return false;
        current = result.doc;
        log.push({ steps: [json], clientId });
      }
      return true;
    },
  };
}

function client(
  doc: Node,
  clientId: string,
  authority: ReturnType<typeof fakeAuthority>,
): {
  state(): EditorState;
  apply(make: (state: EditorState) => Transaction): void;
  pull(): void;
} {
  let state = EditorState.create({
    doc,
    plugins: [collabPlugin(0, clientId), blockIdsPlugin],
  });
  let seen = 0;
  const outbox = createOutbox((batch) => {
    authority.submit(batch, clientId);
  });
  const handle = {
    state: () => state,
    apply(make: (current: EditorState) => Transaction) {
      state = state.apply(make(state));
      outbox.flush(state);
    },
    pull() {
      while (seen < authority.log.length) {
        const entry = authority.log[seen];
        seen += 1;
        if (entry === undefined) break;
        state = state.apply(
          remoteTransaction(state, stepsOf(entry.steps), entry.clientId),
        );
        outbox.flush(state);
      }
    },
  };
  return handle;
}

const start = schema.nodes.doc.create(null, [
  schema.nodes.paragraph.create(null, schema.text("one")),
  schema.nodes.paragraph.create(null, schema.text("two")),
]);

test("two editors that edit at once converge through the authority", () => {
  const authority = fakeAuthority(start);
  const ana = client(start, "ana", authority);
  const ben = client(start, "ben", authority);
  ana.apply((state) => state.tr.insertText("A", 4));
  ben.apply((state) => state.tr.insertText("B", 9));
  assert.equal(authority.log.length, 1);
  ben.pull();
  assert.equal(authority.log.length, 2);
  ana.pull();
  ben.pull();
  assert.equal(authority.doc().textContent, "oneAtwoB");
  assert.ok(ana.state().doc.eq(authority.doc()));
  assert.ok(ben.state().doc.eq(authority.doc()));
});

test("unconfirmed steps are not sent twice while they are in flight", () => {
  const sent: StepBatch[] = [];
  const outbox = createOutbox((batch) => sent.push(batch));
  let state = EditorState.create({
    doc: start,
    plugins: [collabPlugin(0, "ana")],
  });
  state = state.apply(state.tr.insertText("x", 1));
  outbox.flush(state);
  state = state.apply(state.tr.insertText("y", 2));
  outbox.flush(state);
  assert.equal(sent.length, 1);
  outbox.resend(state);
  assert.equal(sent.length, 2);
  assert.equal(sent[1]?.steps.length, 2);
  assert.equal(sent[1].version, 0);
});

test("block ids survive a rebase of local edits over remote ones", () => {
  const authority = fakeAuthority(start);
  const ana = client(start, "ana", authority);
  const ben = client(start, "ben", authority);
  ben.apply((state) =>
    state.tr.insert(
      0,
      schema.nodes.paragraph.create(null, schema.text("zero")),
    ),
  );
  const before = blockIds(ana.state());
  ana.apply((state) => state.tr.insertText("!", 9));
  assert.equal(authority.log.length, 1);
  ana.pull();
  const after = blockIds(ana.state());
  assert.equal(after.length, 3);
  assert.deepEqual(after.slice(1), before);
  ben.pull();
  assert.equal(authority.doc().textContent, "zeroonetwo!");
});

test("local steps rebase onto a snapshot that only the server saw", () => {
  const paragraph = (text: string): Node =>
    schema.nodes.paragraph.create(null, schema.text(text));
  const confirmed = schema.nodes.doc.create(null, [
    paragraph("one"),
    paragraph("two"),
  ]);
  const local = EditorState.create({ doc: confirmed })
    .tr.insertText("!", 9)
    .insertText("?", 10).steps;
  const snapshot = schema.nodes.doc.create(null, [
    paragraph("zero"),
    paragraph("one"),
    paragraph("two"),
  ]);
  const rebased = rebaseLocalSteps(confirmed, local, snapshot);
  let doc = snapshot;
  for (const step of rebased) doc = step.apply(doc).doc ?? doc;
  assert.deepEqual(
    [
      doc.child(0).textContent,
      doc.child(1).textContent,
      doc.child(2).textContent,
    ],
    ["zero", "one", "two!?"],
  );
  assert.deepEqual(rebaseLocalSteps(confirmed, [], snapshot), []);
});
