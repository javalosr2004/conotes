const workspaceKey = "conotes:last-workspace";

function pageKey(workspaceId: string): string {
  return `conotes:last-page:${workspaceId}`;
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function lastWorkspace(): string | null {
  return read(workspaceKey);
}

export function rememberWorkspace(workspaceId: string): void {
  write(workspaceKey, workspaceId);
}

export function lastPage(workspaceId: string): string | null {
  return read(pageKey(workspaceId));
}

export function rememberPage(workspaceId: string, pageId: string): void {
  write(pageKey(workspaceId), pageId);
}
