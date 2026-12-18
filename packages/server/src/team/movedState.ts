import {
  historyIndexSchema,
  logLineSchema,
  savedChatEventSchema,
  threadsFileSchema,
} from "@conotes/protocol";
import type { Author, SavedChatEvent } from "@conotes/protocol";
import { jobFileText, parseJobFile } from "../jobs/jobFiles";

export interface MovedTo {
  userId: string;
  name: string;
  runtimeId: string;
}

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

const keptAsIs = [
  /^(?:written|order|favorites|mentions)\.json$/,
  /^plugins\/[a-z0-9-]{1,64}\/data\.json$/,
  new RegExp(`^history/(?:turns/${uuid}\\.json|${uuid}/${uuid}\\.md)$`),
  new RegExp(`^log/${uuid}\\.base$`),
  new RegExp(`^trash/${uuid}/(?:item\\.json|files/.+)$`),
];

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function pretty(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function movedAuthor(author: Author, to: MovedTo): Author {
  return author.kind === "person"
    ? { ...author, userId: to.userId, name: to.name }
    : { ...author, onBehalfOf: to.userId };
}

function movedThreads(text: string, to: MovedTo): string | null {
  const parsed = threadsFileSchema.safeParse(parsedJson(text));
  if (!parsed.success) return null;
  return pretty({
    threads: parsed.data.threads.map((thread) => ({
      ...thread,
      comments: thread.comments.map((comment) => ({
        ...comment,
        author: movedAuthor(comment.author, to),
      })),
    })),
  });
}

function movedHistory(text: string, to: MovedTo): string | null {
  const parsed = historyIndexSchema.safeParse(parsedJson(text));
  if (!parsed.success) return null;
  return pretty({
    entries: parsed.data.entries.map((entry) => ({ ...entry, by: to.userId })),
  });
}

function movedEvent(event: SavedChatEvent, to: MovedTo): SavedChatEvent {
  const { runtimeId } = to;
  if (event.type === "chat.created") {
    return { ...event, owner: to.userId, agent: { ...event.agent, runtimeId } };
  }
  if (event.type === "turn.queued") {
    return {
      ...event,
      startedBy: to.userId,
      agent: { ...event.agent, runtimeId },
    };
  }
  if (event.type === "chat.agentChosen") {
    return { ...event, agent: { ...event.agent, runtimeId } };
  }
  if (event.type === "session.started") return { ...event, runtimeId };
  if (event.type === "turn.undone") return { ...event, undoneBy: to.userId };
  return event;
}

function movedLines(
  text: string,
  move: (line: unknown) => object | null,
): string {
  return text
    .split("\n")
    .flatMap((line) => {
      const moved = move(parsedJson(line));
      return moved === null ? [] : [`${JSON.stringify(moved)}\n`];
    })
    .join("");
}

function movedChat(text: string, to: MovedTo): string {
  return movedLines(text, (line) => {
    const event = savedChatEventSchema.safeParse(line);
    return event.success ? movedEvent(event.data, to) : null;
  });
}

function movedLog(text: string, to: MovedTo): string {
  return movedLines(text, (line) => {
    const parsed = logLineSchema.safeParse(line);
    return parsed.success ? { ...parsed.data, userId: to.userId } : null;
  });
}

function movedJob(name: string, text: string, to: MovedTo): string | null {
  const job = parseJobFile(name, text);
  return job === null ? null : jobFileText({ ...job, owner: to.userId });
}

type Rewrite = (text: string, to: MovedTo, name: string) => string | null;

const rewritten: readonly [RegExp, Rewrite][] = [
  [new RegExp(`^threads/(${uuid})\\.json$`), movedThreads],
  [new RegExp(`^history/(${uuid})/index\\.json$`), movedHistory],
  [new RegExp(`^chats/(${uuid})\\.jsonl$`), movedChat],
  [new RegExp(`^log/(${uuid})\\.jsonl$`), movedLog],
  [/^jobs\/([^/]+)\.md$/, (text, to, name) => movedJob(name, text, to)],
];

export function movedStateFile(
  path: string,
): "keep" | "drop" | ((text: string, to: MovedTo) => string | null) {
  if (keptAsIs.some((pattern) => pattern.test(path))) return "keep";
  for (const [pattern, rewrite] of rewritten) {
    const name = pattern.exec(path)?.[1];
    if (name !== undefined) return (text, to) => rewrite(text, to, name);
  }
  return "drop";
}
