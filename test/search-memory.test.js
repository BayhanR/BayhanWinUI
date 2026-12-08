const test = require("node:test");
const assert = require("node:assert");
const memory = require("../src/search-memory");

test("a result opened from a search is remembered with the words that found it", () => {
  const m = memory.record(memory.empty(), " chr ", { id: "app:chrome", kind: "app", title: "Chrome" }, 10);
  assert.deepStrictEqual(m.queries, ["chr"]);
  assert.deepStrictEqual(memory.frequent(m).map(r => r.id), ["app:chrome"]);
});

test("the most opened come first, the latest wins a tie, and searches are not repeated", () => {
  let m = memory.empty();
  m = memory.record(m, "spo", { id: "app:spotify", kind: "app" }, 1);
  m = memory.record(m, "dis", { id: "app:discord", kind: "app" }, 2);
  m = memory.record(m, "SPO", { id: "app:spotify", kind: "app" }, 3);
  m = memory.record(m, "fire", { id: "app:firefox", kind: "app" }, 4);
  assert.deepStrictEqual(memory.frequent(m).map(r => r.id), ["app:spotify", "app:firefox", "app:discord"]);
  assert.deepStrictEqual(m.queries, ["fire", "SPO", "dis"]);
});

test("clipboard items and notes are never kept, and only the last few searches are", () => {
  let m = memory.empty();
  m = memory.record(m, "pass", { id: "clip:0", kind: "clip", text: "secret" });
  assert.strictEqual(m.picks.length, 0);
  for (let i = 0; i < 9; i++) m = memory.record(m, "q" + i, null);
  assert.strictEqual(m.queries.length, memory.MAX_QUERIES);
  assert.strictEqual(m.queries[0], "q8");
});

test("a damaged file reads as empty", () => {
  assert.deepStrictEqual(memory.valid("x"), memory.empty());
  assert.deepStrictEqual(memory.valid({ queries: [1, "a"], picks: [{ id: 3 }] }), { queries: ["a"], picks: [] });
});
