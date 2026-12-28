'use strict';
// Run from mobile. Does not authenticate to EAS, sign a build or change credentials.
const fs = require('node:fs'),
  path = require('node:path');
const version = '0.7.0',
  profile = 'release-apk';
function object(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function settings(app, eas) {
  if (!object(app?.expo) || !object(app.expo.android) || !app.expo.android.package)
    throw Error(
      'Нет expo.android.package в app.json. Не создавайте другой package — проверьте настройки предыдущей сборки.'
    );
  if (!object(eas?.build?.[profile]))
    throw Error('В eas.json нет профиля release-apk. Восстановите файл от рабочего APK.');
  const source = eas.cli?.appVersionSource;
  if (source !== undefined && !['local', 'remote'].includes(source))
    throw Error('Проверьте cli.appVersionSource.');
  const a = JSON.parse(JSON.stringify(app)),
    e = JSON.parse(JSON.stringify(eas));
  const p = e.build[profile];
  // Resolve inherited build switches for validation only. Keep the original chain in eas.json.
  const seen = new Set(),
    parents = [];
  for (let name = profile; name;) {
    const current = e.build[name];
    if (seen.has(name) || !object(current)) throw Error('Не найден родитель сборки или цикл extends: ' + name);
    if (current.android !== undefined && !object(current.android))
      throw Error('Неверная секция ' + name + '.android');
    seen.add(name);
    parents.unshift(current);
    name = current.extends;
  }
  const android = Object.assign({}, ...parents.map(parent => parent.android ?? {}));
  const inherited = Object.assign({}, ...parents);
  p.android ??= {};
  if (
    (android.developmentClient ?? inherited.developmentClient) === true ||
    (android.gradleCommand && ![':app:assembleRelease', 'assembleRelease'].includes(android.gradleCommand)) ||
    android.config ||
    inherited.config
  )
    throw Error(
      'У профиля есть специальная команда сборки или включён developmentClient. Нужен прежний автономный release-apk.'
    );
  const local = a.expo.android.versionCode;
  if (local !== undefined && (!Number.isSafeInteger(local) || local < 1))
    throw Error('Проверьте android.versionCode');
  if (source !== 'remote' && local === undefined) a.expo.android.versionCode = 1;
  a.expo.version = version;
  a.expo.orientation = 'default';
  p.android.buildType = 'apk';
  p.android.autoIncrement = true;
  return { app: a, eas: e };
}
function prepare(dir) {
  if (
    ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs', 'app.config.mts'].some(f =>
      fs.existsSync(path.join(dir, f))
    )
  )
    throw Error('Динамическая конфигурация Expo. Перенесите настройки из README вручную.');
  if (
    fs.existsSync(path.join(dir, 'android/app/build.gradle')) ||
    fs.existsSync(path.join(dir, 'android/app/build.gradle.kts'))
  )
    throw Error(
      'Локальный Android-проект: проверьте versionCode и versionName в Gradle. Не удаляйте каталог android.'
    );
  function read(name) {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      throw Error('Файл ' + name + ' не найден или содержит неверный JSON. Исходные файлы не изменены.');
    }
  }
  const oldApp = read('app.json'),
    oldEas = read('eas.json'),
    next = settings(oldApp, oldEas);
  const files = {};
  if (JSON.stringify(oldApp) !== JSON.stringify(next.app))
    files['app.json'] = JSON.stringify(next.app, null, 2) + '\n';
  if (JSON.stringify(oldEas) !== JSON.stringify(next.eas))
    files['eas.json'] = JSON.stringify(next.eas, null, 2) + '\n';
  return files;
}
module.exports = { settings, prepare, profile, version };
if (require.main === module) {
  const dir = path.resolve(__dirname, '..');
  try {
    const files = prepare(dir);
    for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), value);
    console.log('Raise Club 0.7.0 · release-apk · проверьте итоговый versionCode в EAS.');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
