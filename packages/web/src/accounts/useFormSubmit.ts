import { useState } from "react";
import type { SubmitEvent } from "react";

export function useFormSubmit(
  work: (form: FormData) => Promise<string | null>,
): {
  busy: boolean;
  error: string | null;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy,
    error,
    onSubmit: (event) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setError(null);
      work(new FormData(event.currentTarget)).then(
        (problem) => {
          setBusy(false);
          setError(problem);
        },
        () => {
          setBusy(false);
          setError("Something went wrong. Try again");
        },
      );
    },
  };
}
