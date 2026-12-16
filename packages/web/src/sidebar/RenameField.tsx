import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

export function RenameField({
  title,
  label = "Page name",
  onDone,
}: {
  title: string;
  label?: string;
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
      aria-label={label}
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
