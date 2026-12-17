import type { PermissionDefault } from "@conotes/protocol";

export const permissionChoices: {
  value: PermissionDefault;
  label: string;
  detail: string;
}[] = [
  {
    value: "ask",
    label: "Ask every time",
    detail: "Agents ask before running commands or changing files.",
  },
  {
    value: "allow-workspace-changes",
    label: "Allow changes in the workspace",
    detail:
      "Editing files in this folder and CoNotes actions like comments and jobs need no answer.",
  },
  {
    value: "allow-all",
    label: "Allow everything",
    detail: "Agents never ask. Use only on a computer set aside for them.",
  },
];

export function permissionLabel(value: PermissionDefault): string {
  return (
    permissionChoices.find((choice) => choice.value === value)?.label ?? ""
  );
}

export const limitedDetail =
  "Members can run agents and jobs here. Their agents can read and change only what they can open in this workspace, and can't run commands on this computer. Settings and sign-in stay yours.";

export const unlimitedDetail =
  "Members can run agents and jobs here. Their agents run without limits: they can read any file you can and run commands. Settings and sign-in stay yours.";
