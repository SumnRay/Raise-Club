const test=require('node:test');
const assert=require('node:assert/strict');
const {parseJsonc,mergeConfig}=require('../scripts/enable-live.cjs');
const original={name:'raise-club',main:'src/index.ts',compatibility_date:'2026-01-01',d1_databases:[{binding:'DB',database_name:'raise-club-db',database_id:'id'}],vars:{NOTE:'http://example.test/a/*b*/',OTHER:'x'}};
test('JSONC parsing preserves comment-like content inside strings and accepts trailing commas',()=>{
  const parsed=parseJsonc('{/*hi*/ "url":"https://example.test/a/*b*/", "nested":[1,2,], // line\n "name":"\\\"test",}');
  assert.deepEqual(parsed,{url:'https://example.test/a/*b*/',nested:[1,2],name:'"test'});
});
test('config merge preserves existing D1, values and adds one SQLite migration',()=>{
  const r=mergeConfig(original);
  assert.equal(r.changed,true);assert.deepEqual(r.config.d1_databases,original.d1_databases);
  assert.deepEqual(r.config.vars,original.vars);
  assert.deepEqual(r.config.durable_objects.bindings,[{name:'LIVE_ROOMS',class_name:'RoomLive'}]);
  assert.deepEqual(r.config.migrations,[{tag:'raise-live-v1',new_sqlite_classes:['RoomLive']}]);
  assert.equal(mergeConfig(r.config).changed,false);
  assert.equal(original.durable_objects,undefined);
});
test('existing unrelated bindings and migrations are retained',()=>{
  const config={...original,durable_objects:{bindings:[{name:'OTHER',class_name:'Other'}]},migrations:[{tag:'old',new_sqlite_classes:['Other']}]};
  const r=mergeConfig(config).config;
  assert.equal(r.durable_objects.bindings.length,2);
  assert.deepEqual(r.migrations[0],config.migrations[0]);
  assert.equal(r.migrations.length,2);
});
test('conflicting or wrong config fails without modification',()=>{
  assert.throws(()=>mergeConfig({name:'other'}),/D1/);
  assert.throws(()=>mergeConfig({...original,durable_objects:{bindings:[{name:'LIVE_ROOMS',class_name:'Wrong'}]}}),/LIVE_ROOMS/);
  assert.throws(()=>mergeConfig({...original,migrations:[{tag:'raise-live-v1',new_sqlite_classes:['Another']}]}),/тег/i);
  assert.throws(()=>mergeConfig({...original,exports:{}}),/exports/);
});
