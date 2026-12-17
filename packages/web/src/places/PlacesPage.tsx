import "./places.css";
import "../ui/button.css";
import "../ui/field.css";
import { useState } from "react";
import type { ReactElement } from "react";
import type { LaunchCommand } from "@conotes/protocol";
import { AccountCard } from "../accounts/AccountCard";
import { LocalLocked } from "../accounts/LocalLocked";
import { localKey, lockedReason } from "../accounts/localKey";
import { PlacesEditor } from "./PlacesEditor";
import { pickRequest } from "./placesWhere";
import type { PickFor } from "./placesWhere";
import { usePlaces } from "./usePlaces";

function Picking({ scope }: { scope: PickFor }): ReactElement {
  const places = usePlaces(scope);
  return (
    <main className="places-page">
      <h1 className="places-page-title">Where this chat works</h1>
      <p className="places-page-lead">
        For {new URL(scope.server).host}. The folders stay on this computer.
      </p>
      <PlacesEditor
        places={places}
        hasPage={scope.pages.length > 0}
        onlyFirst={null}
      />
      <div>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            window.close();
          }}
        >
          Done
        </button>
      </div>
    </main>
  );
}

export function PlacesPage({
  command,
}: {
  command: LaunchCommand;
}): ReactElement {
  const [scope] = useState(() => pickRequest(window.location.hash));
  const [held] = useState(() => localKey() !== null);
  if (!held) {
    return (
      <LocalLocked
        command={command}
        lead={`${lockedReason()} Choosing folders here needs CoNotes opened in this browser first.`}
      />
    );
  }
  if (scope === null || scope.server === "local") {
    return (
      <AccountCard
        title="Nothing to choose here"
        lead="Open this from a chat’s folder chip."
      >
        {null}
      </AccountCard>
    );
  }
  return <Picking scope={scope} />;
}
