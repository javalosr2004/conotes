import { pickerHint } from "./placesWhere";

const confirmedKey = "conotes:pickers";
const offeredKey = "conotes:pickers-offered";

function stored(key: string): Record<string, string> {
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

function loopbackPicker(runtimeId: string, picker: string | undefined) {
  return picker === undefined
    ? null
    : (pickerHint(`#computer=${runtimeId}&picker=${encodeURIComponent(picker)}`)
        ?.picker ?? null);
}

function originOf(url: string | undefined): string | null {
  return url !== undefined && URL.canParse(url) ? new URL(url).origin : null;
}

export function pickerFor(
  runtimeId: string,
  reported: string | undefined,
): string | null {
  const offered = loopbackPicker(runtimeId, stored(offeredKey)[runtimeId]);
  if (offered !== null && offered === originOf(reported)) return offered;
  return loopbackPicker(runtimeId, stored(confirmedKey)[runtimeId]);
}

export function takePickerHint(): void {
  const hint = pickerHint(window.location.hash);
  if (hint === null) return;
  try {
    const known = stored(confirmedKey)[hint.runtimeId];
    const key = known === undefined ? confirmedKey : offeredKey;
    window.localStorage.setItem(
      key,
      JSON.stringify({ ...stored(key), [hint.runtimeId]: hint.picker }),
    );
  } catch {
    return;
  } finally {
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", pathname + search);
  }
}
