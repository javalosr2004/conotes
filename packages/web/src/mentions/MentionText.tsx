import { splitMentions } from "@conotes/core";
import type { ReactElement } from "react";

export function MentionText({ text }: { text: string }): ReactElement {
  return (
    <>
      {splitMentions(text).map((part, index) =>
        "text" in part ? (
          part.text
        ) : (
          <span key={index} className="mention" data-kind={part.target.kind}>
            {part.label}
          </span>
        ),
      )}
    </>
  );
}
