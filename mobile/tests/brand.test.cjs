const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {mergeBrand,main,ICON,ADAPTIVE,BACKGROUND}=require('../scripts/enable-brand.cjs');
const config={expo:{name:'mobile',slug:'mobile',version:'1.0.0',orientation:'default',
  ios:{bundleIdentifier:'club.raise',infoPlist:{NSMicrophoneUsageDescription:'Voice'}},
  android:{package:'club.raise',permissions:['RECORD_AUDIO'],adaptiveIcon:{foregroundImage:'old.png',backgroundImage:'old-bg.png',monochromeImage:'old-mono.png'}},
  plugins:[['@config-plugins/react-native-webrtc',{}]],extra:{eas:{projectId:'test-project-id'}}}};
test('launcher artwork and label updated, identity, version, permissions and EAS kept',()=>{
  const r=mergeBrand(config);
  assert.equal(r.expo.name,'Raise Club');assert.equal(r.expo.icon,ICON);
  assert.equal(r.expo.android.icon,ICON);assert.equal(r.expo.ios.icon,ICON);
  assert.deepEqual(r.expo.android.adaptiveIcon,{foregroundImage:ADAPTIVE,backgroundColor:BACKGROUND});
  assert.equal(r.expo.slug,config.expo.slug);assert.equal(r.expo.version,config.expo.version);
  assert.equal(r.expo.android.package,config.expo.android.package);
  assert.equal(r.expo.ios.bundleIdentifier,config.expo.ios.bundleIdentifier);
  assert.deepEqual(r.expo.android.permissions,config.expo.android.permissions);
  assert.deepEqual(r.expo.ios.infoPlist,config.expo.ios.infoPlist);
  assert.deepEqual(r.expo.plugins,config.expo.plugins);assert.deepEqual(r.expo.extra,config.expo.extra);
  assert.equal(r.expo.orientation,'default');
});
test('brand merge is idempotent and does not mutate input',()=>{
  const original=JSON.stringify(config), first=mergeBrand(config);
  assert.deepEqual(mergeBrand(first),first);assert.equal(JSON.stringify(config),original);
  assert.throws(()=>mergeBrand({expo:{android:[]}}),/android/);
  assert.throws(()=>mergeBrand({name:'wrong'}),/expo/);
});
test('icon PNGs are 1024 square; standard RGB and adaptive RGBA',()=>{
  for(const [asset,type] of [[ICON,2],[ADAPTIVE,6]]){
    const png=fs.readFileSync(path.resolve(__dirname,'..',asset));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16),1024);assert.equal(png.readUInt32BE(20),1024);
    assert.equal(png[25],type);
  }
});
test('dynamic configuration or missing assets fail without overwriting app.json',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'raise-brand-test-'));
  try{
    const raw=JSON.stringify(config);const file=path.join(dir,'app.json');fs.writeFileSync(file,raw);
    fs.writeFileSync(path.join(dir,'app.config.js'),'module.exports = {};');
    assert.throws(()=>main(dir),/динамическая/);assert.equal(fs.readFileSync(file,'utf8'),raw);
    fs.unlinkSync(path.join(dir,'app.config.js'));
    assert.throws(()=>main(dir),/иконки/);assert.equal(fs.readFileSync(file,'utf8'),raw);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
