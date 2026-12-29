import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const core=fs.readFileSync('app_v10_10_9_core.js','utf8');
const start=core.indexOf('async function migrateLocalToCloud(');
const migrate=core.slice(start,core.indexOf('\n}',start)+2);
function setup(){
  const local={workouts:[{id:'w',userId:'a',exercises:[{id:'e',name:'A',sessions:[{id:'x',date:'2026-12-27',sets:[{weight:10}],week:1}]}]}],mealPlan:{meals:['preservar']},freeMealLogs:[{pendingSync:true}]};
  const stored=new Map([['key:a',JSON.stringify(local)],['key:b','privado'],['teamms_migration_pending','1'],['teamms_migration_owner','a']]);
  const reads=[],writes=[];
  const storageGet=k=>stored.get(k)??null,storageSet=(k,v)=>stored.set(k,v),storageRemove=k=>stored.delete(k);
  const context=vm.createContext({CURRENT_USER:{uid:'a',role:'student'},auth:{currentUser:{uid:'a'}},AUTH_STATE_REVISION:1,MODE:'cloud',
    MIGRATION_RUNNING:false,LOCAL_DB:local,LOCAL_OWNER_UID:'a',localKeyFor:(id=context.LOCAL_OWNER_UID)=>'key:'+id,
    localLoad(){},localStorage:{getItem:storageGet,setItem:storageSet},storageGet,storageSet,storageRemove,normalizeLocalDb:v=>v,
    db:{collection:name=>({where:()=>({get:async()=>{
      reads.push(name);
      const [id,row]=({workouts:['w',{}],exercises:['e',{workoutId:'w'}],sessions:['x',{exerciseId:'e',sets:[{weight:50}]}]})[name];
      return {docs:[{id,data:()=>row,ref:{update:async value=>{writes.push(value);context.onWrite?.();}}}]};
    }})})},sessionFingerprint:value=>JSON.stringify(value.sets),normalizePerformedSets:value=>value,withTimeout:p=>p,
    CLOUD_READ_TIMEOUT_MS:8000,CLOUD_WRITE_TIMEOUT_MS:8000,showToast(){},setLoadingMessage(){},console});
  vm.runInContext(migrate,context);
  return {stored,reads,writes,context,run:()=>context.migrateLocalToCloud('a')};
}
{
  const s=setup();
  s.stored.set('teamms_cloud_mirror_a','1');s.stored.delete('teamms_migration_pending');s.stored.delete('teamms_migration_owner');
  assert.equal(await s.run(),true);
  assert.equal(s.reads.length,0,'O espelho de uma leitura anterior não é uma edição offline.');
  assert.equal(s.writes.length,0);
}
{
  const s=setup(),task=s.run();
  s.context.AUTH_STATE_REVISION++;s.context.LOCAL_OWNER_UID='b';s.context.CURRENT_USER.uid='b';s.context.auth.currentUser.uid='b';
  assert.equal(await task,false);assert.equal(s.writes.length,0);assert.equal(s.stored.get('key:b'),'privado');
  assert.equal(s.stored.get('teamms_migration_owner'),'a');
}
{
  const s=setup();s.context.onWrite=()=>s.stored.set('key:a','newer');
  assert.equal(await s.run(),false);assert.equal(s.stored.get('key:a'),'newer');assert.equal(s.stored.get('teamms_migration_pending'),'1');
}
{
  const s=setup();assert.equal(await s.run(),true);assert.equal(s.writes.length,1);
  const snapshot=JSON.parse(s.stored.get('key:a'));
  assert.equal(snapshot.freeMealLogs[0].pendingSync,true);assert.equal(snapshot.mealPlan.meals[0],'preservar');
  assert.equal(snapshot.workouts.length,0);assert.equal(s.stored.has('teamms_migration_owner'),false);
}
{
  const s=setup();s.stored.set('key:a','unreadable');
  assert.equal(await s.run(),false);assert.equal(s.stored.get('key:a'),'unreadable');assert.equal(s.writes.length,0);
}
console.log('PASS espelho, migração real, troca de conta, edição simultânea e preservação dos dados locais.');
