import assert from "node:assert/strict";
import { test } from "node:test";
import { joinPath, shortPath } from "./homePaths";

test("paths inside the home folder are written from ~", () => {
  assert.equal(
    shortPath("/Users/ana/CoNotes/Garden", "/Users/ana"),
    "~/CoNotes/Garden",
  );
  assert.equal(shortPath("/Users/ana", "/Users/ana"), "~");
  assert.equal(
    shortPath("/Users/anabel/notes", "/Users/ana"),
    "/Users/anabel/notes",
  );
  assert.equal(shortPath("/srv/notes", "/Users/ana"), "/srv/notes");
  assert.equal(
    shortPath("C:\\Users\\ana\\notes", "C:\\Users\\ana"),
    "~\\notes",
  );
});

test("a name joins a folder with that computer's separator", () => {
  assert.equal(
    joinPath("/Users/ana/CoNotes", "My notes"),
    "/Users/ana/CoNotes/My notes",
  );
  assert.equal(joinPath("/", "notes"), "/notes");
  assert.equal(joinPath("C:\\Users\\ana", "notes"), "C:\\Users\\ana\\notes");
});
