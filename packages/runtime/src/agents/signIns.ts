import { randomUUID } from "node:crypto";
import { CreateElicitationRequest as Elicitation } from "@agentclientprotocol/sdk";
import type {
  CreateElicitationRequest,
  CreateElicitationResponse,
} from "@agentclientprotocol/sdk";
import { openSealed } from "@conotes/core";
import { signInValuesSchema } from "@conotes/protocol";
import type {
  AgentStatus,
  Sealed,
  SignInField,
  SignInStep,
  SignInValues,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { z } from "zod";
import { errorText } from "../sentErrors";
import { isAuthRequired } from "./agentHost";
import type { AgentHost, SignInMethod } from "./agentHost";

type SignInMessage = Extract<
  ServerToRuntimeMessage,
  { type: "agent.signIn" | "agent.signInSecret" | "agent.signInCancel" }
>;

interface Waiting {
  requestId: string;
  fields: SignInField[];
  answer: (values: SignInValues | null) => void;
}

interface Attempt {
  methodId: string;
  step: SignInStep;
  link: string | null;
  waiting: Waiting | null;
  stop: AbortController;
  timer: NodeJS.Timeout;
}

export interface SignInsOptions {
  runtimeId: () => string;
  privateKey: string;
  timeoutMs: number;
  retryMs: number;
  host: (agent: string) => Promise<AgentHost>;
  methods: (agent: string) => SignInMethod[];
  changed: () => void;
  signedIn: (agent: string) => Promise<void>;
}

const unopened =
  "What you entered could not be opened on this computer. Try again.";
const formSchema = z.object({
  properties: z
    .record(
      z.string().min(1).max(100),
      z.object({
        type: z.literal("string"),
        title: z.string().nullish(),
        description: z.string().nullish(),
      }),
    )
    .refine((properties) => {
      const count = Object.keys(properties).length;
      return count > 0 && count <= 8;
    }),
});

function trimmed(text: string | null | undefined, length: number): string {
  return text?.trim().slice(0, length) ?? "";
}

function textOf(text: string | null | undefined, fallback: string): string {
  const kept = trimmed(text, 2000);
  return kept === "" ? fallback : kept;
}

function fieldsOf(schema: unknown): SignInField[] | null {
  const parsed = formSchema.safeParse(schema);
  if (!parsed.success) return null;
  return Object.entries(parsed.data.properties).map(([name, property]) => {
    const title = trimmed(property.title, 200);
    const description = trimmed(property.description, 2000);
    return {
      name,
      title: title === "" ? name : title,
      ...(description === "" ? {} : { description }),
    };
  });
}

function httpsLink(url: string): string | null {
  if (url.length > 4096 || !URL.canParse(url)) return null;
  return new URL(url).protocol === "https:" ? url : null;
}

function answersFields(values: SignInValues, fields: SignInField[]): boolean {
  const names = Object.keys(values);
  return (
    names.length === fields.length &&
    fields.every((field) => names.includes(field.name))
  );
}

function ended(attempt: Attempt): boolean {
  return attempt.step.kind === "done" || attempt.step.kind === "failed";
}

export class SignIns {
  private readonly attempts = new Map<string, Attempt>();
  private readonly waiters = new Map<string, Set<() => void>>();
  private readonly wakes = new Map<string, number>();

  constructor(private readonly options: SignInsOptions) {}

  describe(status: AgentStatus): AgentStatus {
    const methods = this.options.methods(status.id);
    const attempt = this.attempts.get(status.id);
    return {
      ...status,
      ...(methods.length === 0 ? {} : { signInMethods: methods }),
      ...(attempt === undefined
        ? {}
        : { signIn: { methodId: attempt.methodId, step: attempt.step } }),
    };
  }

  async untilSignedIn<T>(
    agent: string,
    signal: AbortSignal,
    work: () => Promise<T>,
    needed: () => void,
  ): Promise<T | null> {
    for (;;) {
      const since = this.generation(agent);
      try {
        const result = await work();
        this.confirmSignedIn(agent, null);
        return result;
      } catch (error) {
        if (!isAuthRequired(error)) throw error;
        if (signal.aborted) return null;
        needed();
        if (!(await this.wait(agent, since, signal))) return null;
      }
    }
  }

  async start(agent: string, methodId: string): Promise<void> {
    this.drop(agent);
    const attempt: Attempt = {
      methodId,
      step: { kind: "working" },
      link: null,
      waiting: null,
      stop: new AbortController(),
      timer: setTimeout(() => {
        this.finish(agent, attempt, {
          kind: "failed",
          error: "Sign-in timed out. Try again.",
        });
      }, this.options.timeoutMs),
    };
    this.attempts.set(agent, attempt);
    this.options.changed();
    try {
      const host = await this.options.host(agent);
      await host.authenticate(
        methodId,
        {
          elicit: (request) => this.elicit(agent, attempt, request),
          completed: () => {
            this.show(agent, attempt, { kind: "working" });
          },
        },
        attempt.stop.signal,
      );
      if (this.attempts.get(agent) !== attempt) return;
      clearTimeout(attempt.timer);
      await this.options.signedIn(agent);
      this.confirmSignedIn(agent, attempt);
    } catch (error) {
      this.finish(agent, attempt, {
        kind: "failed",
        error: textOf(errorText(error), "Sign-in failed"),
      });
    }
  }

  async secret(
    agent: string,
    requestId: string,
    sealed: Sealed,
  ): Promise<void> {
    const attempt = this.attempts.get(agent);
    const waiting = attempt?.waiting;
    if (attempt === undefined || waiting?.requestId !== requestId) return;
    const values = await this.opened(requestId, sealed);
    if (attempt.waiting !== waiting) return;
    attempt.waiting = null;
    if (values === null || !answersFields(values, waiting.fields)) {
      waiting.answer(null);
      this.finish(agent, attempt, { kind: "failed", error: unopened });
      return;
    }
    waiting.answer(values);
  }

  receive(message: SignInMessage): void {
    switch (message.type) {
      case "agent.signIn":
        void this.start(message.agent, message.methodId);
        return;
      case "agent.signInSecret":
        void this.secret(message.agent, message.requestId, message.sealed);
        return;
      case "agent.signInCancel":
        this.cancel(message.agent);
        return;
    }
  }

  cancel(agent: string): void {
    if (this.drop(agent)) this.options.changed();
  }

  forgetEnded(agent: string): void {
    const attempt = this.attempts.get(agent);
    if (attempt !== undefined && ended(attempt)) this.attempts.delete(agent);
  }

  retryNow(agent: string): void {
    this.wake(agent);
  }

  changedElsewhere(agent: string, signedOut: boolean): void {
    if (signedOut) this.forgetEnded(agent);
    else this.wake(agent);
  }

  private generation(agent: string): number {
    return this.wakes.get(agent) ?? 0;
  }

  private wake(agent: string): void {
    this.wakes.set(agent, this.generation(agent) + 1);
    for (const woken of [...(this.waiters.get(agent) ?? [])]) woken();
  }

  private confirmSignedIn(agent: string, succeeded: Attempt | null): void {
    const attempt = this.attempts.get(agent);
    if (
      attempt !== undefined &&
      (attempt === succeeded || attempt.step.kind === "failed")
    ) {
      this.stop(attempt);
      attempt.step = { kind: "done" };
      this.options.changed();
    }
    this.wake(agent);
  }

  private wait(
    agent: string,
    since: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      if (this.generation(agent) > since) {
        resolve(true);
        return;
      }
      if (signal.aborted) {
        resolve(false);
        return;
      }
      const waiters = this.waiters.get(agent) ?? new Set();
      this.waiters.set(agent, waiters);
      const settle = (again: boolean): void => {
        clearTimeout(retry);
        waiters.delete(woken);
        signal.removeEventListener("abort", aborted);
        resolve(again);
      };
      const woken = (): void => {
        settle(true);
      };
      const aborted = (): void => {
        settle(false);
      };
      const retry = setTimeout(woken, this.options.retryMs);
      waiters.add(woken);
      signal.addEventListener("abort", aborted, { once: true });
    });
  }

  close(): void {
    for (const agent of [...this.attempts.keys()]) this.drop(agent);
  }

  private async opened(
    requestId: string,
    sealed: Sealed,
  ): Promise<SignInValues | null> {
    try {
      const text = await openSealed(
        this.options.privateKey,
        this.options.runtimeId(),
        requestId,
        sealed,
      );
      return signInValuesSchema.parse(JSON.parse(text));
    } catch {
      return null;
    }
  }

  private async elicit(
    agent: string,
    attempt: Attempt,
    request: CreateElicitationRequest,
  ): Promise<CreateElicitationResponse> {
    if (this.attempts.get(agent) !== attempt || ended(attempt)) {
      return { action: "cancel" };
    }
    if (Elicitation.isUrl(request)) {
      const url = httpsLink(request.url);
      if (url === null) return { action: "decline" };
      attempt.link = url;
      this.show(agent, attempt, {
        kind: "open",
        url,
        message: textOf(request.message, "Open this page to sign in."),
      });
      return { action: "accept" };
    }
    const fields = Elicitation.isForm(request)
      ? fieldsOf(request.requestedSchema)
      : null;
    if (fields === null) return { action: "decline" };
    const requestId = randomUUID();
    const values = await new Promise<SignInValues | null>((answer) => {
      attempt.waiting = { requestId, fields, answer };
      this.show(agent, attempt, {
        kind: "enter",
        requestId,
        message: textOf(request.message, "Enter what the agent asks for."),
        fields,
        ...(attempt.link === null ? {} : { url: attempt.link }),
      });
    });
    if (values === null) return { action: "cancel" };
    this.show(agent, attempt, { kind: "working" });
    return { action: "accept", content: values };
  }

  private show(agent: string, attempt: Attempt, step: SignInStep): void {
    if (this.attempts.get(agent) !== attempt || ended(attempt)) return;
    attempt.step = step;
    this.options.changed();
  }

  private finish(agent: string, attempt: Attempt, step: SignInStep): void {
    if (this.attempts.get(agent) !== attempt || ended(attempt)) return;
    this.stop(attempt);
    attempt.step = step;
    this.options.changed();
    this.wake(agent);
  }

  private drop(agent: string): boolean {
    const attempt = this.attempts.get(agent);
    if (attempt === undefined) return false;
    this.attempts.delete(agent);
    this.stop(attempt);
    this.wake(agent);
    return true;
  }

  private stop(attempt: Attempt): void {
    clearTimeout(attempt.timer);
    attempt.stop.abort();
    attempt.waiting?.answer(null);
    attempt.waiting = null;
  }
}
