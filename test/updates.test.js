const test = require("node:test");
const assert = require("node:assert");
const updates = require("../src/updates");

const release = (tag, extra = {}) => ({
  tag_name: tag, draft: false, prerelease: false, body: "notlar",
  assets: [{ name: updates.ASSET, size: 10, browser_download_url: `https://github.com/BayhanR/BayhanWinUI/releases/download/${tag}/${updates.ASSET}` }],
  ...extra,
});

test("versions compare by number, not text", () => {
  assert.equal(updates.newer("v0.1.10", "0.1.9"), true);
  assert.equal(updates.newer("v0.2.0", "0.1.99"), true);
  assert.equal(updates.newer("v0.1.8", "0.1.8"), false);
  assert.equal(updates.newer("v0.1.7", "0.1.8"), false);
  assert.equal(updates.newer("latest", "0.1.8"), false);
});

test("a newer release with the zip is picked", () => {
  const found = updates.pick(release("v0.1.9"), "0.1.8");
  assert.equal(found.version, "0.1.9");
  assert.match(found.url, /^https:\/\/github\.com\/.+\.zip$/);
  assert.equal(found.size, 10);
});

test("drafts, pre-releases, old tags and releases without the zip are skipped", () => {
  assert.equal(updates.pick(release("v0.1.8"), "0.1.8"), null);
  assert.equal(updates.pick(release("v0.1.9", { draft: true }), "0.1.8"), null);
  assert.equal(updates.pick(release("v0.1.9", { prerelease: true }), "0.1.8"), null);
  assert.equal(updates.pick(release("v0.1.9", { assets: [] }), "0.1.8"), null);
  assert.equal(updates.pick(release("v0.1.9", { assets: [{ name: updates.ASSET, browser_download_url: "https://evil.example/x.zip" }] }), "0.1.8"), null);
  assert.equal(updates.pick(null, "0.1.8"), null);
});
