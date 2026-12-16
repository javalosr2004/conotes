import { schema, stepsBetween } from "@conotes/core";
import { stepJsonSchema } from "@conotes/protocol";
import type { StepJson } from "@conotes/protocol";
import {
  collab,
  getVersion,
  receiveTransaction,
  sendableSteps,
} from "prosemirror-collab";
import type { Node } from "prosemirror-model";
import { PluginKey } from "prosemirror-state";
import type { EditorState, Plugin, Transaction } from "prosemirror-state";
import { Mapping, Step } from "prosemirror-transform";

export interface StepBatch {
  version: number;
  steps: StepJson[];
}

export function collabPlugin(version: number, clientId: string): Plugin {
  return collab({ version, clientID: clientId });
}

const remoteKey = new PluginKey<true>("remote");

export function isRemote(tr: Transaction): boolean {
  return tr.getMeta(remoteKey) === true;
}

export function remoteTransaction(
  state: EditorState,
  steps: readonly Step[],
  clientId: string,
): Transaction {
  return receiveTransaction(
    state,
    steps,
    steps.map(() => clientId),
    { mapSelectionBackward: true },
  ).setMeta(remoteKey, true);
}

export interface Outbox {
  flush(state: EditorState): void;
  resend(state: EditorState): void;
}

export function createOutbox(send: (batch: StepBatch) => void): Outbox {
  let sentAt: number | null = null;
  const outbox: Outbox = {
    flush(state) {
      const sendable = sendableSteps(state);
      if (sendable === null || sentAt === getVersion(state)) return;
      sentAt = sendable.version;
      send({
        version: sendable.version,
        steps: sendable.steps.map((step) =>
          stepJsonSchema.parse(step.toJSON()),
        ),
      });
    },
    resend(state) {
      sentAt = null;
      outbox.flush(state);
    },
  };
  return outbox;
}

export function stepsOf(steps: readonly StepJson[]): Step[] {
  return steps.map((json) => Step.fromJSON(schema, json));
}

export function applySteps(doc: Node, steps: readonly Step[]): Node {
  let current = doc;
  for (const step of steps) current = step.apply(current).doc ?? current;
  return current;
}

export function rebaseLocalSteps(
  confirmed: Node,
  local: readonly Step[],
  target: Node,
): Step[] {
  const inverted: Step[] = [];
  let doc = confirmed;
  for (const step of local) {
    inverted.push(step.invert(doc));
    doc = step.apply(doc).doc ?? doc;
  }
  const mapping = new Mapping();
  for (const step of inverted.toReversed()) mapping.appendMap(step.getMap());
  for (const step of stepsBetween(confirmed, target)) {
    mapping.appendMap(step.getMap());
  }
  doc = target;
  const rebased: Step[] = [];
  let mapFrom = local.length;
  for (const step of local) {
    const mapped = step.map(mapping.slice(mapFrom));
    mapFrom -= 1;
    const applied = mapped?.apply(doc).doc ?? null;
    if (mapped === null || applied === null) continue;
    doc = applied;
    mapping.appendMap(mapped.getMap(), mapFrom);
    rebased.push(mapped);
  }
  return rebased;
}
