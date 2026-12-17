export {
  makeCheckedFolders,
  moveCheckedFile,
  readCheckedEntry,
  readCheckedFile,
  readCheckedText,
  removeCheckedFile,
  replaceCheckedFile,
  writeCheckedFile,
} from "./checkedFile";
export type { CheckedEntry, Scratch } from "./checkedFile";
export { replaceCheckedFileIfUnchanged } from "./replaceIfUnchanged";
export { swapForLink, whileSwapping } from "./testing/linkSwap";
