import type { StepPart } from "@conotes/core";
import type { StepKind } from "@conotes/protocol";
import type { ReactElement } from "react";
import { Icon } from "../../ui/icons";
import type { IconName } from "../../ui/icons";

const stepIcons: Record<StepKind, IconName> = {
  read: "page",
  edit: "edit",
  delete: "trash",
  move: "move",
  search: "search",
  execute: "execute",
  think: "think",
  fetch: "globe",
  switch_mode: "chevron",
  other: "chevron",
};

const endings: Record<StepPart["status"], string | null> = {
  running: null,
  completed: null,
  failed: "Failed",
  stopped: "Stopped",
};

function StepLine({ step }: { step: StepPart }): ReactElement {
  const ending = endings[step.status];
  return (
    <li className="step" data-status={step.status}>
      <Icon name={stepIcons[step.toolKind]} />
      <span className="step-title" title={step.title}>
        {step.title}
      </span>
      {step.status === "running" && (
        <span className="pulse" role="img" aria-label="Running" />
      )}
      {ending !== null && <small>{ending}</small>}
    </li>
  );
}

const foldAfter = 3;

export function StepGroup({ steps }: { steps: StepPart[] }): ReactElement {
  const list = (
    <ul className="steps">
      {steps.map((step) => (
        <StepLine key={step.stepId} step={step} />
      ))}
    </ul>
  );
  const running = steps.some((step) => step.status === "running");
  if (running || steps.length <= foldAfter) return list;
  return (
    <details className="steps-folded">
      <summary>
        <Icon name="chevron" />
        {steps.length} steps
      </summary>
      {list}
    </details>
  );
}
