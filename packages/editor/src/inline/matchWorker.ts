import { findMatches } from "./findMatches";
import type { MatchRequest } from "./findMatches";

self.onmessage = (event: MessageEvent<MatchRequest>) => {
  self.postMessage(findMatches(event.data));
};
self.postMessage("ready");
