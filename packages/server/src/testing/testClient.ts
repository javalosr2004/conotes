import { schema } from "@conotes/core";
import { serverMessageSchema, stepJsonSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { collab, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { Node } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { Step } from "prosemirror-transform";
import type { Listener, WorkspaceHost } from "../workspace/workspaceHost";

export class TestClient implements Listener {
  readonly messages: ServerMessage[] = [];
  state: EditorState | null = null;
  pageId: string | null = null;
  joinError: unknown = null;
  readonly joined: Promise<void>;
  closed = false;

  constructor(
    private readonly host: WorkspaceHost,
    readonly clientId: string,
    readonly name = clientId,
    readonly userId = "local",
  ) {
    this.joined = host.join(this).catch((error: unknown) => {
      this.joinError = error;
    });
  }

  send(message: ServerMessage): void {
    const checked = serverMessageSchema.parse(message);
    this.messages.push(checked);
    if (checked.type === "page.snapshot" && checked.pageId === this.pageId) {
      this.state = EditorState.create({
        doc: Node.fromJSON(schema, checked.doc),
        plugins: [
          collab({ version: checked.version, clientID: this.clientId }),
        ],
      });
    }
    if (checked.type === "page.steps" && checked.pageId === this.pageId) {
      const state = this.editor();
      const steps = checked.steps.map((json) => Step.fromJSON(schema, json));
      this.state = state.apply(
        receiveTransaction(
          state,
          steps,
          steps.map(() => checked.clientId),
        ),
      );
    }
  }

  close(): void {
    this.closed = true;
  }

  async request(message: ClientMessage): Promise<void> {
    await this.host.handle(this, message);
  }

  async open(pageId: string): Promise<void> {
    this.pageId = pageId;
    await this.request({ v: 1, type: "page.subscribe", pageId });
  }

  editor(): EditorState {
    if (this.state === null) throw new Error("The page is not open");
    return this.state;
  }

  text(): string {
    const doc = this.editor().doc;
    return doc.textBetween(0, doc.content.size, "\n");
  }

  type(
    text: string,
    at: (doc: Node) => number = (doc) => doc.content.size - 1,
  ): void {
    const state = this.editor();
    this.state = state.apply(state.tr.insertText(text, at(state.doc)));
  }

  async push(): Promise<boolean> {
    const sendable = sendableSteps(this.editor());
    if (sendable === null || this.pageId === null) return false;
    await this.request({
      v: 1,
      type: "page.steps",
      pageId: this.pageId,
      version: sendable.version,
      clientId: this.clientId,
      steps: sendable.steps.map((step) => stepJsonSchema.parse(step.toJSON())),
    });
    return true;
  }

  async pushUntilConfirmed(): Promise<void> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      if (!(await this.push())) return;
    }
    throw new Error("Steps were never confirmed");
  }

  of<T extends ServerMessage["type"]>(
    type: T,
  ): Extract<ServerMessage, { type: T }>[] {
    return this.messages.filter(
      (message): message is Extract<ServerMessage, { type: T }> =>
        message.type === type,
    );
  }

  last<T extends ServerMessage["type"]>(
    type: T,
  ): Extract<ServerMessage, { type: T }> | undefined {
    return this.messages.findLast(
      (message): message is Extract<ServerMessage, { type: T }> =>
        message.type === type,
    );
  }
}

export function pageIdAt(host: WorkspaceHost, path: string): string {
  const id = host.entries().find((item) => item.entry.path === path)?.entry.id;
  if (id === undefined || id === null) throw new Error(`No page at ${path}`);
  return id;
}
