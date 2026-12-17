export const templatesFolder = "Templates";

export function isTemplatePath(path: string): boolean {
  return path.startsWith(`${templatesFolder}/`);
}
