import { pickerHint } from "./placesWhere";

const key = "conotes:pickers";

function stored(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    return typeof value === "object" && value !== null
      ? Object.fromEntries(
          Object.entries(value).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        )
      : {};
  } catch {
    return {};
  }
}

export function pickerFor(runtimeId: string): string | null {
  const picker = stored()[runtimeId];
  return picker === undefined
    ? null
    : (pickerHint(`#computer=${runtimeId}&picker=${encodeURIComponent(picker)}`)
        ?.picker ?? null);
}

export function takePickerHint(): void {
  const hint = pickerHint(window.location.hash);
  if (hint === null) return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ ...stored(), [hint.runtimeId]: hint.picker }),
    );
  } catch {
    return;
  } finally {
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", pathname + search);
  }
}
