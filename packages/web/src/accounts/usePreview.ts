import { useEffect, useState } from "react";
import type { Answer } from "./accountApi";

export function usePreview<T>(
  load: () => Promise<Answer<T>>,
  key: string,
): Answer<T> | null {
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  useEffect(() => {
    let current = true;
    load().then(
      (loaded) => {
        if (current) setAnswer(loaded);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [key]);
  return answer;
}
