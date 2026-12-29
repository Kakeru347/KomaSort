import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Catalog } from "../desktop/catalog";
import { defaults, type Settings } from "../src/model";

test("fixed Astryx layout and KomaSort preferences survive reopening", () => {
  const root = path.resolve(".local/settings-" + Date.now());
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, "catalog.sqlite");
  let catalog = new Catalog(file);
  assert.equal(catalog.settings.auto, true);
  assert.equal(catalog.settings.layout, "astryx");
  const { layout: _layout, ...old } = defaults;
  const preferences = {
    ...old,
    theme: "light",
    limit: 512,
    auto: true,
    keys: old.keys.map((k) => (k === "a" ? "q" : k)),
  };
  catalog.saveSettings(preferences as Settings);
  catalog.db.close();
  catalog = new Catalog(file);
  assert.deepEqual(catalog.settings, { layout: "astryx", ...preferences });
  catalog.saveSettings({ ...catalog.settings, layout: "classic" });
  catalog.db.close();
  catalog = new Catalog(file);
  assert.deepEqual(catalog.settings, { layout: "astryx", ...preferences });
  assert.equal(
    catalog.db.prepare("PRAGMA user_version").get()?.user_version,
    1,
  );
  catalog.db.close();
});

test("auto move defaults only for absent preferences and preserves explicit values", () => {
  const root = fs.mkdtempSync(path.resolve(".local/auto-settings-"));
  const file = path.join(root, "catalog.sqlite");
  let catalog = new Catalog(file);
  assert.equal(catalog.settings.auto, true);
  // Use the normal settings writer to model a legacy settings object without auto.
  const { auto: _auto, ...unset } = catalog.settings;
  catalog.saveSettings(unset as Settings);
  catalog.db.close();
  catalog = new Catalog(file);
  assert.equal(catalog.settings.auto, true);
  for (const auto of [false, true]) {
    const saved = { ...catalog.settings, auto, limit: 512 };
    catalog.saveSettings(saved);
    catalog.db.close();
    catalog = new Catalog(file);
    assert.deepEqual(catalog.settings, saved);
  }
  catalog.db.close();
});
