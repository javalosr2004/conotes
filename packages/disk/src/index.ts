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
export { otherSpelling, respellChecked } from "./spelling";
export { swapForLink, whileSwapping } from "./testing/linkSwap";
