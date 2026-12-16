import { benchChat } from "./chat.bench";
import { benchDiff } from "./diff.bench";
import { benchMerge } from "./merge.bench";
import { benchParse } from "./parse.bench";
import { benchSerialize } from "./serialize.bench";
import { benchStreamedFields } from "./streamedFields.bench";

benchParse();
benchSerialize();
benchDiff();
benchMerge();
benchChat();
benchStreamedFields();
