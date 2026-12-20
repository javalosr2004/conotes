import { useState } from "react";
import type { ReactElement } from "react";
import type { Role } from "@conotes/protocol";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { roleLabels, workspaceRoles } from "./roleWords";
import type { AccessList } from "./useAccessList";

export function AddPeople({
  workspaceName,
  list,
}: {
  workspaceName: string;
  list: AccessList;
}): ReactElement | null {
  const workspace = useWorkspace();
  const [chosen, setChosen] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [added, setAdded] = useState<string | null>(null);
  const person = list.others.find((item) => item.userId === chosen);
  const joined = list.members.find((item) => item.userId === added);
  if (list.others.length === 0 && joined === undefined) return null;
  return (
    <section className="share-section" aria-labelledby="share-add">
      <h3 id="share-add" className="share-heading">
        Add someone already on this server
      </h3>
      {list.others.length > 0 && (
        <form
          className="share-create"
          onSubmit={(event) => {
            event.preventDefault();
            if (person === undefined) return;
            workspace.client.send({
              type: "member.add",
              userId: person.userId,
              role,
            });
            setAdded(person.userId);
            setChosen("");
          }}
        >
          <select
            className="select share-email-input"
            aria-label="Person to add"
            required
            value={person?.userId ?? ""}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
          >
            <option value="" disabled>
              Choose a person
            </option>
            {list.others.map((item) => (
              <option key={item.userId} value={item.userId}>
                {item.name} · {item.email}
              </option>
            ))}
          </select>
          <select
            className="select"
            aria-label="Role for the person"
            value={role}
            onChange={(event) => {
              const next = workspaceRoles.find(
                (item) => item === event.target.value,
              );
              if (next !== undefined) setRole(next);
            }}
          >
            {workspaceRoles.map((item) => (
              <option key={item} value={item}>
                {roleLabels[item]}
              </option>
            ))}
          </select>
          <button type="submit" className="button outlined">
            Add
          </button>
        </form>
      )}
      <p className="share-note" role="status">
        {joined === undefined
          ? ""
          : `${joined.name} can open ${workspaceName} now.`}
      </p>
    </section>
  );
}
