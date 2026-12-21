// Run from mobile directory: node scripts/enable-voice.cjs
// Install version-matched Expo/WebRTC dependencies and enable native adapter.
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const versions={50:['118.0.1','8.0.0'],51:['118.0.7','9.0.0'],52:['124.0.4','10.0.0'],53:['124.0.5','12.0.0'],54:['124.0.6','13.0.0'],55:['124.0.7','14.0.0'],56:['124.0.7','15.0.0'],58:['155.0.2','15.0.2']};
const plugin='@config-plugins/react-native-webrtc';
function mergeConfig(config){
  if(!config?.expo||typeof config.expo!=='object')throw Error('Не найдена секция expo в app.json.');
  const result=JSON.parse(JSON.stringify(config));
  const e=result.expo;
  e.plugins??=[];
  if(!Array.isArray(e.plugins))throw Error('expo.plugins должен быть массивом.');
  if(!e.plugins.some(p=>p===plugin||(Array.isArray(p)&&p[0]===plugin)))e.plugins.push(plugin);
  e.android??={};e.android.permissions??=[];
  if(!Array.isArray(e.android.permissions))throw Error('expo.android.permissions должен быть массивом.');
  for(const name of ['android.permission.RECORD_AUDIO','android.permission.MODIFY_AUDIO_SETTINGS']){
    if(!e.android.permissions.includes(name)&&!e.android.permissions.includes(name.split('.').at(-1)))e.android.permissions.push(name);
  }
  e.ios??={};e.ios.infoPlist??={};
  e.ios.infoPlist.NSMicrophoneUsageDescription??='Микрофон нужен для голосового общения с участниками покерного стола.';
  return result;
}
function execute(command,args){
  const r=spawnSync(command,args,{stdio:'inherit',shell:process.platform==='win32'});
  if(r.error||r.status!==0)throw Error('Не удалось выполнить '+command+' '+args.join(' '));
}
function main(){
  const root=path.resolve(__dirname,'..');
  if(process.cwd()!==root)throw Error('Откройте папку mobile в терминале.');
  const appFile=path.join(root,'app.json');
  if(!fs.existsSync(appFile)||['app.config.js','app.config.ts','app.config.cjs','app.config.mjs'].some(f=>fs.existsSync(path.join(root,f))))throw Error('Скрипт поддерживает обычный app.json. При динамическом app.config настройте plugin и разрешения вручную.');
  const before=fs.readFileSync(appFile,'utf8');
  const config=mergeConfig(JSON.parse(before));
  const expo=require(path.join(root,'node_modules','expo','package.json')).version;
  const sdk=Number(expo.split('.')[0]);
  const pair=versions[sdk];
  if(!pair)throw Error('Неизвестная версия Expo SDK '+sdk+'. Проверьте таблицу совместимости WebRTC; не используйте --force.');
  const [webrtc,configPlugin]=pair;
  console.log('Expo SDK '+sdk+' · WebRTC '+webrtc+' · config plugin '+configPlugin);
  execute('npx',['expo','install','expo-dev-client']);
  execute('npm',['install','--save-exact','react-native-webrtc@'+webrtc,plugin+'@'+configPlugin]);
  const backup=appFile+'.before-voice';
  if(!fs.existsSync(backup))fs.writeFileSync(backup,before);
  fs.writeFileSync(appFile,JSON.stringify(config,null,2)+'\n');
  fs.copyFileSync(path.join(root,'scripts','voice-native.ts.template'),path.join(root,'voiceNative.ts'));
  console.log('WebRTC включён. Создайте новую нативную development build через EAS; Expo Go не поддерживает голос.');
}
module.exports={mergeConfig,versions};
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
