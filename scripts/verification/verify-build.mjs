import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import source from "../../manifest.json" with { type: "json" };
import pkg from "../../package.json" with { type: "json" };

const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
assert.equal(manifest.version, pkg.version);
assert.equal(manifest.name, source.name);
assert.equal(manifest.minimum_chrome_version, source.minimum_chrome_version);
assert.equal(manifest.action.default_popup, source.action.default_popup);
assert.equal(manifest.background, undefined, "Expected the toolbar popup");
assert.deepEqual(manifest.permissions, source.permissions);
assert.deepEqual(manifest.host_permissions, source.host_permissions);

const [script] = manifest.content_scripts;
assert.equal(manifest.content_scripts.length, 1);
assert.deepEqual(script.matches, source.content_scripts[0].matches);
assert.equal(
  script.run_at,
  "document_end",
  "Catch the save banner before it hides",
);
for (const path of [
  manifest.action.default_popup,
  "xlsx.min.js",
  ...script.js,
]) {
  assert.ok(existsSync(join("dist", path)), `Missing extension file: ${path}`);
}

for (const file of readdirSync("dist", { recursive: true })) {
  assert.doesNotMatch(
    file,
    /(^|[/\\])(tests?|target\.html|mock-website)$|\.test\.js$/,
  );
  if (file.endsWith(".js")) {
    const code = readFileSync(join("dist", file), "utf8");
    assert.doesNotMatch(code, /__(APP|CONTENT)_TEST_API__/, file);
  }
}
console.log(`Verified ${manifest.name} ${manifest.version} in dist/`);
