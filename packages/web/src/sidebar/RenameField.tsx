import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

export function RenameField({
  title,
  onDone,
}: {
  title: string;
  onDone: (title: string | null) => void;
}): ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(title);

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  return (
    <input
      ref={field}
      className="tree-rename"
      aria-label="Page name"
      value={value}
      onChange={(event) => {
        setValue(event.target.value);
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") onDone(value);
        if (event.key === "Escape") onDone(null);
      }}
      onBlur={() => {
        onDone(value);
      }}
    />
  );
}
