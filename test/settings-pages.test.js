const test = require("node:test");
const assert = require("node:assert/strict");
const pages = require("../src/settings-pages");

test("Start search finds Windows Settings pages by their Turkish names and common words", () => {
  assert.equal(pages.match("ekran ayarları")[0].key, "display");
  assert.equal(pages.match("Ekran")[0].key, "display");
  assert.equal(pages.match("yansıt")[0].key, "project");
  assert.equal(pages.match("duvar kağıdı")[0].key, "background");
  assert.equal(pages.match("ayarlar")[0].key, "settings");
  assert.deepEqual(pages.match("e"), []);
  assert.deepEqual(pages.match("xyz ayar"), []);
});

test("only listed pages open, and every one is a Windows Settings address", () => {
  assert.equal(pages.uri("display"), "ms-settings:display");
  assert.equal(pages.uri("../../evil"), null);
  for (const page of pages.PAGES) assert.match(page.uri, /^ms-settings(-[\w-]+)?:[\w-]*(:\w+)?$/);
});
