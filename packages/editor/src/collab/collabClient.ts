import { schema } from "@conotes/core";
import { stepJsonSchema } from "@conotes/protocol";
import type { StepJson } from "@conotes/protocol";
import {
  collab,
  getVersion,
  receiveTransaction,
  sendableSteps,
} from "prosemirror-collab";
import type { EditorState, Plugin, Transaction } from "prosemirror-state";
import { Step } from "prosemirror-transform";

export interface StepBatch {
  version: number;
  steps: StepJson[];
}

export function collabPlugin(version: number, clientId: string): Plugin {
  return collab({ version, clientID: clientId });
}

export function remoteTransaction(
  state: EditorState,
  steps: readonly StepJson[],
  clientId: string,
): Transaction {
  return receiveTransaction(
    state,
    steps.map((json) => Step.fromJSON(schema, json)),
    steps.map(() => clientId),
    { mapSelectionBackward: true },
  );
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
