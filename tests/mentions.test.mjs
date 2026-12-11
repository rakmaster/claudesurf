// Tests the @-mention bookkeeping in web/index.html (the block between
// "mentions:begin" and "mentions:end"). Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const block = page.match(/\/\/ mentions:begin[^\n]*\n([\s\S]*?)\/\/ mentions:end/);
assert.ok(block, "mentions:begin / mentions:end markers in web/index.html");

// A fresh copy of the page's functions for each test.
function load() {
  return new Function(`${block[1]}; return { picked, addPicked, prunePicked, mentionsIn };`)();
}

const fooA = { kind: "symbol", path: "src/a.rs", line: 10, name: "Foo" };
const fooB = { kind: "symbol", path: "src/b.rs", line: 20, name: "Foo" };
const where = (ms) => ms.map((m) => `${m.path}:${m.line}`);

// What the page does when a pick is inserted, and on every edit.
function pick(m, f, text) {
  f.addPicked("@" + m.name, m);
  f.prunePicked(text);
}

test("two visible same-name mentions send both locations", () => {
  const f = load();
  pick(fooA, f, "compare @Foo ");
  pick(fooB, f, "compare @Foo and @Foo ");
  assert.deepEqual(where(f.mentionsIn("compare @Foo and @Foo")), ["src/a.rs:10", "src/b.rs:20"]);
});

test("clear and re-pick sends only the replacement", () => {
  const f = load();
  pick(fooA, f, "@Foo ");
  f.prunePicked(""); // select all, delete
  pick(fooB, f, "@Foo ");
  assert.deepEqual(where(f.mentionsIn("@Foo")), ["src/b.rs:20"]);
});

test("re-picking without an edit event in between still sends only what is visible", () => {
  const f = load();
  f.addPicked("@Foo", fooA);
  pick(fooB, f, "@Foo "); // the text was replaced in one step
  assert.deepEqual(where(f.mentionsIn("@Foo")), ["src/b.rs:20"]);
});

test("deleting one of two same-name mentions keeps the latest pick", () => {
  const f = load();
  pick(fooA, f, "@Foo ");
  pick(fooB, f, "@Foo @Foo ");
  f.prunePicked("@Foo ");
  assert.deepEqual(where(f.mentionsIn("@Foo")), ["src/b.rs:20"]);
});

test("picking the same location twice sends it once", () => {
  const f = load();
  pick(fooA, f, "@Foo ");
  pick(fooA, f, "@Foo @Foo ");
  assert.deepEqual(where(f.mentionsIn("@Foo @Foo")), ["src/a.rs:10"]);
});

test("a token only counts as a whole word", () => {
  const f = load();
  pick(fooA, f, "@Foo ");
  assert.deepEqual(f.mentionsIn("@FooBar"), []);
  assert.deepEqual(where(f.mentionsIn("see @Foo, then")), ["src/a.rs:10"]);
});
