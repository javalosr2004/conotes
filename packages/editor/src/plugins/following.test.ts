import assert from "node:assert/strict";
import { test } from "node:test";
import { createFollower, followScrollTop, stopEvents } from "./following";
import type { Viewport } from "./following";

const viewport: Viewport = { top: 0, height: 1000, scrollTop: 500 };

test("a caret in the comfortable middle of the view does not scroll", () => {
  assert.equal(followScrollTop({ top: 400, bottom: 420 }, viewport), null);
  assert.equal(followScrollTop({ top: 200, bottom: 220 }, viewport), null);
  assert.equal(followScrollTop({ top: 680, bottom: 700 }, viewport), null);
});

test("a caret near the bottom or above the top scrolls it back to rest", () => {
  assert.equal(followScrollTop({ top: 900, bottom: 920 }, viewport), 1000);
  assert.equal(followScrollTop({ top: -300, bottom: -280 }, viewport), 0);
  assert.equal(followScrollTop({ top: 100, bottom: 120 }, viewport), 200);
});

test("the view's own offset on the page is taken into account", () => {
  const panel: Viewport = { top: 100, height: 500, scrollTop: 0 };
  assert.equal(followScrollTop({ top: 250, bottom: 270 }, panel), null);
  assert.equal(followScrollTop({ top: 560, bottom: 580 }, panel), 260);
});

function setup(): {
  events: EventTarget;
  scrolled: number[];
  changes: (string | null)[];
  follower: ReturnType<typeof createFollower>;
} {
  const events = new EventTarget();
  const scrolled: number[] = [];
  const changes: (string | null)[] = [];
  const follower = createFollower({
    events,
    viewport: () => viewport,
    scrollTo: (top) => scrolled.push(top),
    onChange: (clientId) => changes.push(clientId),
  });
  return { events, scrolled, changes, follower };
}

test("following scrolls only while someone is followed", () => {
  const { scrolled, follower } = setup();
  follower.reveal({ top: 900, bottom: 920 });
  assert.deepEqual(scrolled, []);
  follower.follow("agent");
  follower.reveal({ top: 900, bottom: 920 });
  assert.deepEqual(scrolled, [1000]);
});

test("any scroll, touch, click or key stops following", () => {
  for (const type of stopEvents) {
    const { events, scrolled, changes, follower } = setup();
    follower.follow("agent");
    events.dispatchEvent(new Event(type));
    assert.equal(follower.followed, null, type);
    assert.deepEqual(changes, ["agent", null], type);
    follower.reveal({ top: 900, bottom: 920 });
    assert.deepEqual(scrolled, [], type);
  }
});

test("following someone else switches without dropping the stop listeners", () => {
  const { events, changes, follower } = setup();
  follower.follow("ana");
  follower.follow("agent");
  events.dispatchEvent(new Event("keydown"));
  assert.deepEqual(changes, ["ana", "agent", null]);
});

test("after stopping, events no longer reach the follower", () => {
  const { events, changes, follower } = setup();
  follower.follow("agent");
  follower.follow(null);
  events.dispatchEvent(new Event("wheel"));
  assert.deepEqual(changes, ["agent", null]);
});
