import type { AgentChoice } from "@conotes/protocol";
import type { ReactElement } from "react";
import {
  agentOptions,
  choiceLabel,
  findAgent,
  signInOptions,
} from "../agents/agentChoice";
import { openSignIn } from "../settings/openSignIn";
import { useAgents } from "../agents/useAgents";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { signedInUser } from "../workspace/workspaceUser";

function same(a: AgentChoice | null, b: AgentChoice): boolean {
  return (
    a !== null &&
    a.runtimeId === b.runtimeId &&
    a.agent === b.agent &&
    a.model === b.model
  );
}

export function AgentPicker({
  choice,
  onChoose,
}: {
  choice: AgentChoice | null;
  onChoose: (choice: AgentChoice) => void;
}): ReactElement {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const several = runtimes.size > 1;
  const me = signedInUser(workspace);
  const signIns: MenuItem[] = signInOptions(runtimes, me).map((option) => ({
    id: `sign-in/${option.runtime.id}/${option.agent.id}`,
    label: `Sign in to ${option.agent.name}${several ? ` on ${option.runtime.name}` : ""}…`,
    icon: "lock",
    onSelect: () => {
      openSignIn(workspace, option);
    },
  }));
  const items: MenuItem[] = agentOptions(runtimes, me).flatMap(
    ({ runtime, agent }) => {
      const where = several ? ` on ${runtime.name}` : "";
      const offline = runtime.online ? "" : " · offline";
      const base = { runtimeId: runtime.id, agent: agent.id };
      const models: { choice: AgentChoice; name: string }[] =
        agent.models.length === 0
          ? [{ choice: base, name: agent.name }]
          : agent.models.map((model) => ({
              choice: { ...base, model: model.id },
              name: `${agent.name} · ${model.name}`,
            }));
      return models.map((model) => ({
        id: `${runtime.id}/${agent.id}/${model.choice.model ?? ""}`,
        label: `${model.name}${where}${offline}`,
        checked: same(choice, model.choice),
        onSelect: () => {
          onChoose(model.choice);
        },
      }));
    },
  );
  const found = choice === null ? null : findAgent(runtimes, choice);
  const efforts: MenuItem[] =
    choice === null
      ? []
      : (found?.agent.efforts ?? []).map((effort) => ({
          id: effort.id,
          label: effort.name,
          checked: choice.effort === effort.id,
          onSelect: () => {
            onChoose({ ...choice, effort: effort.id });
          },
        }));
  const effortName = found?.agent.efforts.find(
    (effort) => effort.id === choice?.effort,
  )?.name;
  return (
    <div className="agent-picker">
      <MenuButton
        label="Choose agent"
        className="button agent-pick"
        placement="top-start"
        showLabel
        items={[
          ...items,
          ...signIns,
          {
            id: "manage",
            label: "Manage computers…",
            icon: "computer",
            onSelect: () => {
              openDialog(workspace, { kind: "computers" });
            },
          },
        ]}
      >
        <span>
          {choice === null ? "Choose an agent" : choiceLabel(runtimes, choice)}
        </span>
        <Icon name="down" />
      </MenuButton>
      {efforts.length > 0 && (
        <MenuButton
          label="Effort"
          className="button agent-pick"
          placement="top-start"
          showLabel
          items={efforts}
        >
          <span>{effortName ?? "Effort"}</span>
          <Icon name="down" />
        </MenuButton>
      )}
    </div>
  );
}
