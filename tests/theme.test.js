import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTheme, readTheme, THEME_KEY } from '../src/data/theme.js';

test('theme preference survives a fresh read and updates the root before render', () => {
  const storage = new Map();
  const classes = new Set();
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.document = { documentElement: { classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) }, style: {} } };
  applyTheme(true);
  assert.equal(storage.get(THEME_KEY), 'dark');
  assert.equal(readTheme(), true);
  assert.equal(classes.has('light-mode'), false);
  assert.equal(classes.has('dark'), true);
  applyTheme(false);
  assert.equal(storage.get(THEME_KEY), 'light');
  assert.equal(readTheme(), false);
  assert.equal(classes.has('light-mode'), true);
  assert.equal(classes.has('dark'), false);
  delete globalThis.localStorage;
  delete globalThis.document;
});
