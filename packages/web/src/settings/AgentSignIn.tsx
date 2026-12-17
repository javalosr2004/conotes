import "./signIn.css";
import type {
  AgentStatus,
  RuntimeSummary,
  SignInStep,
} from "@conotes/protocol";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";

type Enter = Extract<SignInStep, { kind: "enter" }>;

function placeOf(runtime: RuntimeSummary): string {
  return runtime.local ? "this computer" : runtime.name;
}

function ExternalLink({
  url,
  className,
  children,
}: {
  url: string;
  className: string;
  children: string;
}): ReactElement {
  return (
    <a className={className} href={url} target="_blank" rel="noreferrer">
      {children}
      <Icon name="external" />
    </a>
  );
}

function SecretForm({
  runtime,
  agent,
  step,
  onCancel,
}: {
  runtime: RuntimeSummary;
  agent: AgentStatus;
  step: Enter;
  onCancel: () => void;
}): ReactElement {
  const { agents } = useWorkspace();
  const [values, setValues] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const secure = window.isSecureContext;
  const complete = step.fields.every(
    (field) => (values[field.name] ?? "") !== "",
  );
  const submit = async (): Promise<void> => {
    setSending(true);
    setProblem(null);
    try {
      await agents.answerSignIn(
        runtime,
        agent.id,
        step.requestId,
        Object.fromEntries(
          step.fields.map((field) => [field.name, values[field.name] ?? ""]),
        ),
      );
      setValues({});
    } catch {
      setSending(false);
      setProblem("This browser could not encrypt it. Try again.");
    }
  };
  return (
    <form
      className="sign-in-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (secure && complete && !sending) void submit();
      }}
    >
      <p className="sign-in-message">{step.message}</p>
      {step.url !== undefined && (
        <ExternalLink url={step.url} className="sign-in-again">
          Open the sign-in page again
        </ExternalLink>
      )}
      {step.fields.map((field, index) => (
        <label key={field.name} className="field">
          <span className="field-label">{field.title}</span>
          <input
            className={shown ? "field-input" : "field-input sign-in-masked"}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={index === 0}
            disabled={sending}
            value={values[field.name] ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setValues((current) => ({ ...current, [field.name]: value }));
            }}
          />
          {field.description !== undefined && (
            <span className="field-hint">{field.description}</span>
          )}
        </label>
      ))}
      <button
        type="button"
        className="sign-in-show"
        aria-pressed={shown}
        onClick={() => {
          setShown(!shown);
        }}
      >
        Show
      </button>
      {secure ? (
        <p className="sign-in-note">
          <Icon name="lock" />
          Encrypted in this browser for {placeOf(runtime)}. The CoNotes server
          never stores it.
        </p>
      ) : (
        <p className="form-error">
          This page is not served over HTTPS, so it cannot encrypt what you
          type. Open CoNotes over HTTPS to sign in from here.
        </p>
      )}
      {problem !== null && <p className="form-error">{problem}</p>}
      <div className="sign-in-actions">
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="button primary"
          disabled={!secure || !complete || sending}
        >
          {sending ? "Signing in…" : "Sign in"}
        </button>
      </div>
    </form>
  );
}

function Waiting({ children }: { children: string }): ReactElement {
  return (
    <p className="sign-in-status">
      <WorkingDots />
      {children}
    </p>
  );
}

export function AgentSignIn({
  runtime,
  agent,
  onClose,
}: {
  runtime: RuntimeSummary;
  agent: AgentStatus;
  onClose: () => void;
}): ReactElement {
  const { agents } = useWorkspace();
  const titleId = useId();
  const shown = useRef<HTMLElement>(null);
  const attempt = agent.signIn;
  const stepKind = attempt?.step.kind;
  useEffect(() => {
    shown.current?.scrollIntoView({ block: "nearest" });
  }, [stepKind]);
  const methods = agent.signInMethods ?? [];
  const start = (methodId: string): void => {
    agents.signIn(runtime.id, agent.id, methodId);
  };
  const close = (): void => {
    if (attempt !== undefined && attempt.step.kind !== "done") {
      agents.cancelSignIn(runtime.id, agent.id);
    }
    onClose();
  };
  const cancel = (
    <button type="button" className="button" onClick={close}>
      Cancel
    </button>
  );
  const waiting = (
    <>
      <Waiting>{`Waiting for ${agent.name} on ${placeOf(runtime)}…`}</Waiting>
      <div className="sign-in-actions">{cancel}</div>
    </>
  );
  const body = (): ReactElement => {
    if (attempt === undefined && methods.length === 1) return waiting;
    if (attempt === undefined) {
      return (
        <>
          <ul className="sign-in-methods" aria-label="Ways to sign in">
            {methods.map((method) => (
              <li key={method.id}>
                <button
                  type="button"
                  className="sign-in-method"
                  onClick={() => {
                    start(method.id);
                  }}
                >
                  <span className="sign-in-method-text">
                    <span className="sign-in-method-name">{method.name}</span>
                    {method.description !== undefined && (
                      <span className="sign-in-method-detail">
                        {method.description}
                      </span>
                    )}
                  </span>
                  <Icon name="chevron" />
                </button>
              </li>
            ))}
          </ul>
          <div className="sign-in-actions">{cancel}</div>
        </>
      );
    }
    const step = attempt.step;
    switch (step.kind) {
      case "working":
        return waiting;
      case "open":
        return (
          <>
            <p className="sign-in-message">{step.message}</p>
            <ExternalLink url={step.url} className="button primary">
              Open sign-in page
            </ExternalLink>
            <code className="sign-in-url">{step.url}</code>
            <Waiting>Waiting for you to finish on that page…</Waiting>
            <div className="sign-in-actions">{cancel}</div>
          </>
        );
      case "enter":
        return (
          <SecretForm
            key={step.requestId}
            runtime={runtime}
            agent={agent}
            step={step}
            onCancel={close}
          />
        );
      case "done":
        return (
          <>
            <p className="sign-in-done">
              <Icon name="check" />
              Signed in. {agent.name} is ready on {placeOf(runtime)}.
            </p>
            <div className="sign-in-actions">
              <button type="button" className="button" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        );
      case "failed":
        return (
          <>
            <p className="form-error sign-in-error">
              <Icon name="warning" />
              {step.error}
            </p>
            <div className="sign-in-actions">
              <button type="button" className="button" onClick={close}>
                Close
              </button>
              {methods.length > 1 && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    agents.cancelSignIn(runtime.id, agent.id);
                  }}
                >
                  Choose another way
                </button>
              )}
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  start(attempt.methodId);
                }}
              >
                Try again
              </button>
            </div>
          </>
        );
    }
  };
  return (
    <section className="sign-in" aria-labelledby={titleId} ref={shown}>
      <h5 id={titleId} className="sign-in-title">
        Sign in to {agent.name}
      </h5>
      <p className="sign-in-where">
        <Icon name="computer" />
        {runtime.local
          ? "On this computer. The sign-in is kept here by the agent."
          : `On ${runtime.name}, your computer. The sign-in is kept there, not on the CoNotes server.`}
      </p>
      <div className="sign-in-body" aria-live="polite">
        {body()}
      </div>
    </section>
  );
}
