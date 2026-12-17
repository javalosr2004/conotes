import type {
  ClientMessage,
  PlacesShown,
  RuntimeToServerMessage,
} from "@conotes/protocol";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import type { RuntimeRecord, Runtimes } from "./runtimes";

type Show = Extract<ClientMessage, { type: "places.show" }>;
type Shown = Extract<RuntimeToServerMessage, { type: "places.shown" }>;

interface Waiting {
  runtimeId: string;
  tab: Subscriber;
  timer: NodeJS.Timeout;
}

export class PlacesRelay {
  private readonly waiting = new Map<string, Waiting>();

  constructor(
    private readonly runtimes: Runtimes,
    private readonly answerMs = 10_000,
  ) {}

  show(tab: Subscriber, message: Show): void {
    const record = this.runtimes.get(message.runtimeId);
    if (record === null) {
      throw new RequestError("not-found", "No such computer");
    }
    if (record.owner.userId !== tab.userId) {
      throw new RequestError(
        "forbidden",
        "Only the computer's owner can see where its agents work",
      );
    }
    const { requestId } = message;
    if (record.link === null || this.waiting.has(requestId)) {
      this.reply(tab, requestId, {
        kind: "failed",
        message: "That computer is offline",
      });
      return;
    }
    const timer = setTimeout(() => {
      this.settle(requestId, {
        kind: "failed",
        message: "That computer did not answer",
      });
    }, this.answerMs);
    timer.unref();
    this.waiting.set(requestId, { runtimeId: record.id, tab, timer });
    record.link.send({
      v: 1,
      type: "places.show",
      requestId,
      request: message.request,
    });
  }

  shown(record: RuntimeRecord, message: Shown): void {
    if (this.waiting.get(message.requestId)?.runtimeId !== record.id) return;
    this.settle(message.requestId, message.answer);
  }

  private settle(requestId: string, answer: PlacesShown): void {
    const waiting = this.waiting.get(requestId);
    if (waiting === undefined) return;
    this.waiting.delete(requestId);
    clearTimeout(waiting.timer);
    this.reply(waiting.tab, requestId, answer);
  }

  private reply(tab: Subscriber, requestId: string, answer: PlacesShown): void {
    tab.send({ v: 1, type: "places.shown", requestId, answer });
  }
}
