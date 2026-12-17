import assert from "node:assert/strict";
import { test } from "node:test";
import { serverOriginOf } from "./serverAddress";

test("a server address without a scheme uses http on loopback and IP addresses, https elsewhere", () => {
  const cases: Record<string, string> = {
    "127.0.0.1:4748": "http://127.0.0.1:4748",
    "localhost:4747": "http://localhost:4747",
    "notes.localhost": "http://notes.localhost",
    "[::1]:4747": "http://[::1]:4747",
    "192.168.1.20:4747": "http://192.168.1.20:4747",
    "notes.example.com": "https://notes.example.com",
    "box.tail1234.ts.net/w/abc": "https://box.tail1234.ts.net",
    " notes.example.com:8443 ": "https://notes.example.com:8443",
  };
  for (const [typed, origin] of Object.entries(cases)) {
    assert.equal(serverOriginOf(typed), origin, typed);
  }
});

test("a server address with a scheme keeps it and drops the path", () => {
  assert.equal(
    serverOriginOf("http://notes.example.com/pair#ABCD"),
    "http://notes.example.com",
  );
  assert.equal(
    serverOriginOf("HTTPS://Notes.Example.com:443/"),
    "https://notes.example.com",
  );
});

test("anything that is not a web server address is refused", () => {
  for (const typed of [
    "",
    "   ",
    "ftp://notes.example.com",
    "http://",
    "a b",
  ]) {
    assert.equal(serverOriginOf(typed), null, typed);
  }
});
