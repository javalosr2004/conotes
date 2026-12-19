import type { AgentChoice, AgentStatus } from "@conotes/protocol";
import { useEffect } from "react";
import type { ReactElement } from "react";
import {
  agentLabel,
  agentName,
  agentOptions,
  besideChat,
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

type Choices = AgentStatus["models"];

function OptionPicker({
  label,
  choices,
  current,
  fallback,
  onPick,
}: {
  label: string;
  choices: Choices;
  current: string | undefined;
  fallback: string | undefined;
  onPick: (id: string) => void;
}): ReactElement | null {
  if (choices.length === 0) return null;
  const shown = current ?? fallback;
  const items: MenuItem[] = choices.map((choice) => ({
    id: choice.id,
    label: choice.name,
    ...(choice.description === undefined ? {} : { detail: choice.description }),
    checked: shown === choice.id,
    onSelect: () => {
      onPick(choice.id);
    },
  }));
  const name = choices.find((choice) => choice.id === shown)?.name ?? label;
  return (
    <MenuButton
      label={`${label}: ${name}`}
      menuLabel={label}
      className="button agent-pick"
      placement="top-start"
      items={items}
    >
      <span>{name}</span>
      <Icon name="down" />
    </MenuButton>
  );
}

export function AgentPicker({
  choice,
  started = false,
  onChoose,
}: {
  choice: AgentChoice | null;
  started?: boolean;
  onChoose: (choice: AgentChoice) => void;
}): ReactElement {
  const workspace = useWorkspace();
  const all = useAgents((state) => state.runtimes);
  const runtimes = started && choice !== null ? besideChat(all, choice) : all;
  const me = signedInUser(workspace);
  const signIns: MenuItem[] = signInOptions(runtimes, me).map((option) => ({
    id: `sign-in/${option.runtime.id}/${option.agent.id}`,
    label: `Sign in to ${agentLabel(option, all)}…`,
    icon: "lock",
    onSelect: () => {
      openSignIn(workspace, option);
    },
  }));
  const agents: MenuItem[] = agentOptions(runtimes, me).map(
    ({ runtime, agent }) => ({
      id: `${runtime.id}/${agent.id}`,
      label: `${agentLabel({ runtime, agent }, all)}${runtime.online ? "" : " · offline"}`,
      checked: choice?.runtimeId === runtime.id && choice.agent === agent.id,
      onSelect: () => {
        if (choice?.runtimeId === runtime.id && choice.agent === agent.id) {
          return;
        }
        onChoose({ runtimeId: runtime.id, agent: agent.id });
      },
    }),
  );
  const found = choice === null ? null : findAgent(runtimes, choice);
  const unasked =
    found !== null &&
    found.runtime.online &&
    (me === null || found.runtime.owner === me) &&
    found.agent.state === "ready" &&
    found.agent.models.length === 0;
  const askFor = unasked ? found.agent.id : null;
  const askOn = unasked ? found.runtime.id : null;
  useEffect(() => {
    if (askOn !== null && askFor !== null) {
      workspace.agents.askOptions(askOn, askFor);
    }
  }, [workspace, askOn, askFor]);
  return (
    <div className="agent-picker">
      <MenuButton
        label="Choose agent"
        className="button agent-pick"
        placement="top-start"
        showLabel
        items={[
          ...agents,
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
          {choice === null ? "Choose an agent" : agentName(runtimes, choice)}
          {found?.runtime.onlyHere && " · only here"}
        </span>
        <Icon name="down" />
      </MenuButton>
      {choice !== null && found !== null && (
        <>
          <OptionPicker
            label="Model"
            choices={found.agent.models}
            current={choice.model}
            fallback={found.agent.defaultModel}
            onPick={(model) => {
              onChoose({ ...choice, model });
            }}
          />
          <OptionPicker
            label="Effort"
            choices={found.agent.efforts}
            current={choice.effort}
            fallback={found.agent.defaultEffort}
            onPick={(effort) => {
              onChoose({ ...choice, effort });
            }}
          />
        </>
      )}
    </div>
  );
}
