// Tests the @-mention bookkeeping in web/index.html (the block between
// "mentions:begin" and "mentions:end"). Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const block = page.match(/\/\/ mentions:begin[^\n]*\n([\s\S]*?)\/\/ mentions:end/);
assert.ok(block, "mentions:begin / mentions:end markers in web/index.html");
const { syncPicks, mentionsIn } = new Function(`${block[1]}; return { syncPicks, mentionsIn };`)();

const fooA = { kind: "symbol", path: "src/a.rs", line: 10, name: "Foo" };
const fooB = { kind: "symbol", path: "src/b.rs", line: 20, name: "Foo" };

// A message box: each edit goes through syncPicks the way the page's input
// handler does, with the caret where the browser leaves it.
class Box {
  constructor() { this.text = ""; this.picks = []; }
  set(text, caret) { this.picks = syncPicks(this.picks, this.text, text, caret); this.text = text; return this; }
  // Typing or pasting `s` at `at`.
  type(s, at = this.text.length) { return this.set(this.text.slice(0, at) + s + this.text.slice(at), at + s.length); }
  // Deleting the first occurrence of `s` (a selection, then Backspace).
  del(s, from = 0) { const i = this.text.indexOf(s, from); assert.ok(i >= 0, s); return this.set(this.text.slice(0, i) + this.text.slice(i + s.length), i); }
  // Picking `m` from the @ picker after typing "@" + the start of its name.
  pick(m) {
    const at = this.text.length;
    this.type("@" + m.name.slice(0, 2));
    const token = "@" + m.name;
    this.set(this.text.slice(0, at) + token + " ", at + token.length + 1);
    this.picks.push({ start: at, token, m });
    return this;
  }
  sent() { return mentionsIn(this.text, this.picks).map((m) => `${m.path}:${m.line}`); }
}

test("two visible same-name mentions send both locations, in text order", () => {
  const b = new Box().type("compare ").pick(fooA).type("and ").pick(fooB);
  assert.equal(b.text, "compare @Foo and @Foo ");
  assert.deepEqual(b.sent(), ["src/a.rs:10", "src/b.rs:20"]);
});

test("clear and re-pick sends only the replacement", () => {
  const b = new Box().pick(fooA);
  b.set("", 0); // select all, delete
  b.pick(fooB);
  assert.deepEqual(b.sent(), ["src/b.rs:20"]);
});

test("deleting the last of two same-name mentions keeps the first one's location", () => {
  const b = new Box().type("Explain ").pick(fooA).type("and compare with ").pick(fooB);
  b.del("and compare with @Foo ");
  assert.equal(b.text, "Explain @Foo ");
  assert.deepEqual(b.sent(), ["src/a.rs:10"]);
});

test("deleting the first of two same-name mentions keeps the last one's location", () => {
  const b = new Box().type("Explain ").pick(fooA).type("and compare with ").pick(fooB);
  b.del("Explain @Foo ");
  assert.equal(b.text, "and compare with @Foo ");
  assert.deepEqual(b.sent(), ["src/b.rs:20"]);
});

test("deleting one of two adjacent mentions keeps the other's location", () => {
  const first = new Box().pick(fooA).pick(fooB);
  assert.equal(first.text, "@Foo @Foo ");
  first.set("@Foo ", 0); // the first "@Foo " selected and deleted
  assert.deepEqual(first.sent(), ["src/b.rs:20"]);
  const last = new Box().pick(fooA).pick(fooB);
  last.set("@Foo ", 5); // the second one
  assert.deepEqual(last.sent(), ["src/a.rs:10"]);
});

test("an edit that can't be placed drops the picks it could have touched", () => {
  const b = new Box().pick(fooA).pick(fooB);
  b.set("@Foo ", null); // no caret to tell which "@Foo " went
  assert.deepEqual(b.sent(), []);
});

test("typing elsewhere moves the picks with their text", () => {
  const b = new Box().type("see ").pick(fooA).type("then ").pick(fooB);
  b.type("Please ", 0);
  b.type("carefully ", b.text.indexOf("then"));
  assert.equal(b.text, "Please see @Foo carefully then @Foo ");
  assert.deepEqual(b.sent(), ["src/a.rs:10", "src/b.rs:20"]);
});

test("editing a mention's own text drops its pick, and undoing that doesn't bring it back", () => {
  const b = new Box().pick(fooA);
  b.type("Bar", 4);
  assert.equal(b.text, "@FooBar ");
  assert.deepEqual(b.sent(), []);
  b.del("Bar");
  assert.equal(b.text, "@Foo ");
  assert.deepEqual(b.sent(), []);
});

test("a typed @Foo that wasn't picked sends nothing", () => {
  const b = new Box().pick(fooA).type("and @Foo ");
  assert.deepEqual(b.sent(), ["src/a.rs:10"]);
});

test("picking the same location twice sends it once", () => {
  const b = new Box().pick(fooA).pick(fooA);
  assert.deepEqual(b.sent(), ["src/a.rs:10"]);
});

test("punctuation after a mention keeps it", () => {
  const b = new Box().type("see ").pick(fooA);
  b.set("see @Foo, then", 9);
  assert.deepEqual(b.sent(), ["src/a.rs:10"]);
});
