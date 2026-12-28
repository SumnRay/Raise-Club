const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { prepare, settings } = require('../scripts/prepare-070.cjs');
const app = {
  expo: {
    name: 'Raise Club',
    version: '0.4.0',
    plugins: ['expo-secure-store'],
    extra: { eas: { projectId: 'raise' } },
    android: { package: 'club.raise', permissions: ['RECORD_AUDIO'], versionCode: 9 },
    ios: { bundleIdentifier: 'club.raise' },
  },
};
const eas = {
  cli: { appVersionSource: 'remote' },
  build: {
    production: { android: { credentialsSource: 'remote' } },
    development: { developmentClient: true },
    'release-apk': {
      extends: 'production',
      distribution: 'internal',
      android: { buildType: 'apk', credentialsSource: 'remote' },
      env: { FEATURE: 'a' },
    },
  },
};
test('release keeps identity, EAS links, permissions, signing source, environment and unrelated profiles', () => {
  const before = JSON.stringify({ app, eas });
  const update = settings(app, eas);
  assert.equal(JSON.stringify({ app, eas }), before);
  const expected = JSON.parse(before);
  expected.app.expo.version = '0.7.0';
  expected.app.expo.orientation = 'default';
  expected.eas.build['release-apk'].android.autoIncrement = true;
  assert.deepEqual(update, expected);
  assert.deepEqual(settings(update.app, update.eas), update);
});
test('release rejects missing identity, missing profile, debug and custom gradle commands', () => {
  assert.throws(() => settings({ expo: {} }, eas), /package/);
  assert.throws(() => settings(app, { build: {} }), /release-apk/);
  for (const field of [{ developmentClient: true }, { android: { gradleCommand: ':app:assembleDebug' } }]) {
    assert.throws(() => settings(app, { build: { 'release-apk': field } }), /developmentClient/);
  }
});
test('dynamic config and invalid JSON leave the source files untouched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc070-'));
  try {
    const raw = JSON.stringify(app),
      file = path.join(dir, 'app.json');
    fs.writeFileSync(file, raw);
    fs.writeFileSync(path.join(dir, 'eas.json'), '{bad');
    assert.throws(() => prepare(dir), /JSON/);
    fs.writeFileSync(path.join(dir, 'app.config.ts'), 'export default {}');
    assert.throws(() => prepare(dir), /Expo/);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('release rejects inherited debug clients and cycles; standard signed Gradle release is accepted', () => {
  const inherited = parent => ({ build: { base: parent, 'release-apk': { extends: 'base' } } });
  assert.throws(() => settings(app, inherited({ developmentClient: true })), /developmentClient/);
  assert.throws(() => settings(app, inherited({ extends: 'release-apk' })), /extends/);
  const updated = settings(app, inherited({ android: { gradleCommand: ':app:assembleRelease' } }));
  assert.equal(updated.eas.build['release-apk'].android.buildType, 'apk');
  assert.equal(updated.app.expo.android.versionCode, 9);
});
