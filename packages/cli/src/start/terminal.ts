import { homeRelative } from "@conotes/runtime";
import { stopOnSignals } from "../stopOnSignals";

export function opensBrowser(wanted: boolean): boolean {
  return wanted && process.env.CI === undefined && process.stdout.isTTY;
}

export function shownPath(path: string, home: string): string {
  return homeRelative(path, home);
}

export function runUntilStopped(close: () => Promise<void>): void {
  console.log("Press Ctrl-C to stop");
  stopOnSignals(async () => {
    await close();
    console.log(`${process.stdout.isTTY ? "\n" : ""}CoNotes stopped`);
  });
}
