/* Merge one SQLite-backed Durable Object binding into the existing Worker configuration.
 * No cloud operations, no dependency, no paid-plan change, no credentials readout.
 */
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');

function parseJsonc(raw){
  let clean='',quoted=false,escaped=false;
  raw=raw.replace(/^\uFEFF/,'');
  for(let i=0;i<raw.length;i++){
    const c=raw[i],n=raw[i+1];
    if(quoted){
      clean+=c;
      if(escaped)escaped=false;
      else if(c==='\\')escaped=true;
      else if(c==='"')quoted=false;
    }else if(c==='"'){quoted=true;clean+=c;}
    else if(c==='/'&&n==='/'){
      i+=2;while(i<raw.length&&raw[i]!=='\n'&&raw[i]!=='\r')i++;
      if(i<raw.length)clean+=raw[i];
    }else if(c==='/'&&n==='*'){
      const end=raw.indexOf('*/',i+2);
      if(end<0)throw Error('Незакрытый комментарий JSONC.');
      clean+=' ';i=end+1;
    }else clean+=c;
  }
  let json='';quoted=false;escaped=false;
  for(let i=0;i<clean.length;i++){
    const c=clean[i];
    if(quoted){
      json+=c;
      if(escaped)escaped=false;
      else if(c==='\\')escaped=true;
      else if(c==='"')quoted=false;
    }else if(c==='"'){quoted=true;json+=c;}
    else if(c===','&&/^\s*[}\]]/.test(clean.slice(i+1)))continue;
    else json+=c;
  }
  const value=JSON.parse(json);
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Ожидается объект конфигурации.');
  return value;
}

function mergeConfig(config){
  if(!Array.isArray(config.d1_databases)||!config.d1_databases.some(d=>d?.binding==='DB'))throw Error('Не найдена существующая D1-привязка DB. Конфигурация не изменена.');
  if(config.exports)throw Error('Конфигурация использует новую схему exports. Добавьте RoomLive вручную, не смешивая её с migrations.');
  if(config.durable_objects!==undefined&&(!config.durable_objects||typeof config.durable_objects!=='object'||Array.isArray(config.durable_objects)))throw Error('Неожиданный durable_objects.');
  const bindings=config.durable_objects?.bindings??[];
  if(!Array.isArray(bindings))throw Error('Неожиданный durable_objects.bindings.');
  const existing=bindings.find(x=>x?.name==='LIVE_ROOMS');
  if(existing&&(existing.class_name!=='RoomLive'||existing.script_name||existing.environment))throw Error('LIVE_ROOMS уже указывает на другой объект.');
  const migrations=config.migrations??[];
  if(!Array.isArray(migrations))throw Error('Неожиданный migrations.');
  const already=migrations.some(m=>Array.isArray(m.new_sqlite_classes)&&m.new_sqlite_classes.includes('RoomLive'));
  const other=migrations.some(m=>{
    const {new_sqlite_classes,...rest}=m;
    return JSON.stringify(rest).includes('"RoomLive"');
  });
  if(other)throw Error('RoomLive уже участвует в другой миграции. Нужна ручная проверка.');
  if(!already&&migrations.some(m=>m.tag==='raise-live-v1'))throw Error('Тег raise-live-v1 уже занят.');
  if(existing&&already)return {changed:false,config};
  return {changed:true,config:{
    ...config,durable_objects:{...config.durable_objects,bindings:existing?bindings:[...bindings,{name:'LIVE_ROOMS',class_name:'RoomLive'}]},
    migrations:already?migrations:[...migrations,{tag:'raise-live-v1',new_sqlite_classes:['RoomLive']}],
  }};
}
function run(){
  const root=path.resolve(__dirname,'..');
  const candidates=['wrangler.jsonc','wrangler.json'].map(n=>path.join(root,n)).filter(f=>fs.existsSync(f));
  if(candidates.length!==1)throw Error('Нужен ровно один существующий wrangler.jsonc или wrangler.json в server. Ничего не изменено.');
  const target=candidates[0],raw=fs.readFileSync(target,'utf8');
  const result=mergeConfig(parseJsonc(raw));
  if(!result.changed){console.log('LIVE_ROOMS уже настроен. Изменений нет.');return;}
  const backupDir=fs.mkdtempSync(path.join(os.tmpdir(),'raise-club-config-'));
  const backup=path.join(backupDir,path.basename(target));fs.copyFileSync(target,backup);
  const temporary=target+'.raise-live-'+randomUUID()+'.tmp';
  try{
    fs.writeFileSync(temporary,JSON.stringify(result.config,null,2)+'\n',{flag:'wx',mode:fs.statSync(target).mode});
    fs.renameSync(temporary,target);
  }catch(e){if(fs.existsSync(temporary))fs.unlinkSync(temporary);throw e;}
  console.log('LIVE_ROOMS и SQLite-миграция RoomLive добавлены. Остальные настройки сохранены.');
  console.log('Резервная копия исходного файла: '+backup);
  if(result.config.env)console.log('Внимание: изменена только основная конфигурация, не именованные env.');
}
if(require.main===module){
  try{run();}catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={parseJsonc,mergeConfig};
