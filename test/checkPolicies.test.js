import test from "node:test";
import assert from "node:assert/strict";
import {
  collectCheckedPaths,
  findExternalAssetRefs,
  findUncheckedModules,
} from "../scripts/check-policies.js";

test("collectCheckedPaths extracts every node --check target", () => {
  const script = "node --check src/a.js && node --check public/b.js && node --test test/*.test.js";
  const checked = collectCheckedPaths(script);
  assert.equal(checked.has("src/a.js"), true);
  assert.equal(checked.has("public/b.js"), true);
  assert.equal(checked.has("test/*.test.js"), false);
});

test("collectCheckedPaths normalizes backslashes and tolerates empty input", () => {
  assert.equal(collectCheckedPaths("node --check src\\a.js").has("src/a.js"), true);
  assert.equal(collectCheckedPaths("").size, 0);
  assert.equal(collectCheckedPaths(undefined).size, 0);
});

test("findUncheckedModules flags only modules without a check clause", () => {
  const script = "node --check src/a.js && node --check public/b.js";
  assert.deepEqual(
    findUncheckedModules(script, ["src/a.js", "public/b.js", "public/c.js"]),
    ["public/c.js"],
  );
  assert.deepEqual(findUncheckedModules(script, ["src\\a.js"]), []);
  assert.deepEqual(findUncheckedModules(script, []), []);
});

test("findExternalAssetRefs flags external script/link assets", () => {
  const html = `
    <script src="https://cdn.example.com/x.js"></script>
    <link rel="stylesheet" href="//fonts.example.com/f.css" />
    <script src="/app.js"></script>
    <link rel="stylesheet" href="styles.css" />
    <a href="https://input.riseup.co.il/web/developer/tokens">tokens</a>
  `;
  const refs = findExternalAssetRefs(html);
  assert.equal(refs.length, 2);
  assert.deepEqual(
    refs.map((ref) => ref.url),
    ["https://cdn.example.com/x.js", "//fonts.example.com/f.css"],
  );
});

test("findExternalAssetRefs ignores local assets and tolerates empty input", () => {
  const html = `<script src="app.js"></script><link rel="stylesheet" href="/styles.css">`;
  assert.deepEqual(findExternalAssetRefs(html), []);
  assert.deepEqual(findExternalAssetRefs(""), []);
  assert.deepEqual(findExternalAssetRefs(undefined), []);
});
