// Runs in CI after `npx cap add android`:
//  - adds notification / exact-alarm / boot permissions to the manifest
//  - signs every build with the committed keystore (so new APKs install over old ones)
//  - sets versionCode from the CI run number
//  - renders launcher + notification icons from www/img/icon.svg
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const app = path.join(root, 'android', 'app');
const res = path.join(app, 'src', 'main', 'res');

// ---- manifest
const manifestPath = path.join(app, 'src', 'main', 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
const perms = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
];
for (const p of perms) {
  if (!manifest.includes(p)) {
    manifest = manifest.replace('</manifest>', `    <uses-permission android:name="${p}" />\n</manifest>`);
  }
}
if (!manifest.includes('WRITE_EXTERNAL_STORAGE')) {
  manifest = manifest.replace('</manifest>', '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n</manifest>');
}
fs.writeFileSync(manifestPath, manifest);

// ---- gradle: signing + version
const gradlePath = path.join(app, 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
const runNo = parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
const version = require(path.join(root, 'package.json')).version;
gradle = gradle.replace(/versionCode \d+/, `versionCode ${runNo}`);
gradle = gradle.replace(/versionName "[^"]*"/, `versionName "${version}"`);
fs.copyFileSync(path.join(root, 'keystore', 'mhm-match.keystore'), path.join(app, 'mhm-match.keystore'));
if (!gradle.includes('mhm-match.keystore')) {
  gradle = gradle.replace(/buildTypes \{/, `signingConfigs {
        debug {
            storeFile file('mhm-match.keystore')
            storePassword 'android'
            keyAlias 'mhmmatch'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }`);
}
fs.writeFileSync(gradlePath, gradle);

// ---- app name in Arabic launcher label stays "MHM Match" (strings.xml) — nothing to do

// ---- icons
(async () => {
  const svg = fs.readFileSync(path.join(root, 'www', 'img', 'icon.svg'));
  const fg = fs.readFileSync(path.join(root, 'www', 'img', 'icon-fg.svg'));
  const notif = fs.readFileSync(path.join(root, 'www', 'img', 'notify.svg'));
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, s] of Object.entries(dens)) {
    const dir = path.join(res, `mipmap-${d}`);
    fs.mkdirSync(dir, { recursive: true });
    const legacy = Math.round(48 * s);
    const fgSize = Math.round(108 * s);
    await sharp(svg).resize(legacy, legacy).png().toFile(path.join(dir, 'ic_launcher.png'));
    await sharp(svg).resize(legacy, legacy).png().toFile(path.join(dir, 'ic_launcher_round.png'));
    await sharp(fg).resize(fgSize, fgSize).png().toFile(path.join(dir, 'ic_launcher_foreground.png'));
    const ddir = path.join(res, `drawable-${d}`);
    fs.mkdirSync(ddir, { recursive: true });
    const n = Math.round(24 * s);
    await sharp(notif).resize(n, n).png().toFile(path.join(ddir, 'ic_stat_notify.png'));
  }
  // adaptive icon background colour
  const bgXml = path.join(res, 'values', 'ic_launcher_background.xml');
  fs.writeFileSync(bgXml, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B3D2E</color>\n</resources>\n');
  // splash: plain dark background so the in-app animated splash takes over
  for (const dir of fs.readdirSync(res)) {
    const f = path.join(res, dir, 'splash.png');
    if (fs.existsSync(f)) {
      const meta = await sharp(f).metadata();
      const logo = await sharp(fg).resize(Math.round(Math.min(meta.width, meta.height) * 0.5)).png().toBuffer();
      await sharp({ create: { width: meta.width, height: meta.height, channels: 4, background: '#07140f' } })
        .composite([{ input: logo, gravity: 'center' }]).png().toFile(f + '.tmp');
      fs.renameSync(f + '.tmp', f);
    }
  }
  console.log('android project prepared (permissions, signing, icons)');
})().catch(e => { console.error(e); process.exit(1); });
