/* Change launcher label and icon only. Existing native/Expo settings stay intact. */
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const ICON='./assets/brand/icon.png';
const ADAPTIVE='./assets/brand/icon-adaptive.png';
const BACKGROUND='#00160C';
const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
function mergeBrand(config){
  if(!record(config)||!record(config.expo))throw Error('Не найдена секция expo в app.json.');
  const result=JSON.parse(JSON.stringify(config));
  const e=result.expo;
  for(const key of ['android','ios']){
    if(e[key]!==undefined&&!record(e[key]))throw Error('Некорректная секция expo.'+key);
    e[key]??={};
  }
  if(e.android.adaptiveIcon!==undefined&&!record(e.android.adaptiveIcon))throw Error('Некорректная секция expo.android.adaptiveIcon.');
  e.name='Raise Club';
  e.icon=ICON;
  e.android.icon=ICON;
  e.ios.icon=ICON;
  e.android.adaptiveIcon={...e.android.adaptiveIcon,foregroundImage:ADAPTIVE,backgroundColor:BACKGROUND};
  // Remove previously configured alternate artwork, which could override the new emblem.
  delete e.android.adaptiveIcon.backgroundImage;
  delete e.android.adaptiveIcon.monochromeImage;
  return result;
}
function main(root=path.resolve(__dirname,'..')){
  if(['app.config.js','app.config.ts','app.config.cjs','app.config.mjs','app.config.mts','app.config.cts'].some(f=>fs.existsSync(path.join(root,f))))throw Error('Найдена динамическая Expo-конфигурация. Внесите icon/name в нее вручную; app.json не изменен.');
  for(const asset of [ICON,ADAPTIVE])if(!fs.existsSync(path.join(root,asset)))throw Error('Не найден файл иконки: '+asset);
  const target=path.join(root,'app.json');
  const raw=fs.readFileSync(target,'utf8');
  const before=JSON.parse(raw.replace(/^\uFEFF/,''));
  const config=mergeBrand(before);
  const output=JSON.stringify(config,null,2)+'\n';
  if(JSON.stringify(before)===JSON.stringify(config)){console.log('Иконка Raise Club уже настроена.');return;}
  const backupDir=fs.mkdtempSync(path.join(os.tmpdir(),'raise-brand-'));
  const backup=path.join(backupDir,'app.json');fs.copyFileSync(target,backup);
  const temporary=target+'.raise-brand-'+randomUUID()+'.tmp';
  try{
    fs.writeFileSync(temporary,output,{flag:'wx',mode:fs.statSync(target).mode});
    fs.renameSync(temporary,target);
  }catch(error){if(fs.existsSync(temporary))fs.unlinkSync(temporary);throw error;}
  console.log('Иконка Raise Club настроена. Резервная копия: '+backup);
  if(['android','ios'].some(f=>fs.existsSync(path.join(root,f))))console.warn('Есть нативные папки android/ios. Проверьте применение Expo-конфигурации перед сборкой; скрипт не изменял нативные проекты.');
}
module.exports={mergeBrand,main,ICON,ADAPTIVE,BACKGROUND};
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
