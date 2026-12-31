// Exercita a fila real em memória com perfis e servidor fictícios.
import assert from 'node:assert/strict';
import test from 'node:test';
import {app} from './session-durability-regression-check.mjs';

const settle=()=>new Promise(resolve=>setImmediate(resolve));
const profile=uid=>({uid,role:'student'});
const owner='student-a',other='student-b';

test('o aluno cadastrado mantém a edição sem autenticação disponível e sincroniza a revisão ao voltar',async()=>{
  const a=app({mode:'local',offlineRegistered:true,online:false});await a.ready();
  a.context.auth=null;
  const {id,result}=await a.save();a.frames();
  assert.equal(result,true);
  a.context.EDIT_SESSION_ID=id;a.editModal.open=true;
  await a.context.saveEditSession();
  assert.equal(a.api.getPending(id).sets[0].weight,95);
  a.tree[0].exercises[0].sessions=[];
  assert.equal(await a.api.flush(),false);
  assert.equal(a.tree[0].exercises[0].sessions[0].sets[0].weight,95);
  assert.equal(a.calls.length,0);
  a.context.MODE='cloud';a.context.navigator.onLine=true;
  a.context.auth={currentUser:{uid:owner}};
  assert.equal(await a.api.flush(),true);
  assert.equal(a.remote.get(id).sets[0].weight,95);
  assert.equal(a.calls.length,1);
});

test('o retorno da rede aguarda a conta autenticada que criou a série',async()=>{
  const a=app({online:false});await a.ready();
  const {id}=await a.save();a.frames();
  a.context.navigator.onLine=true;
  for(const identity of [{uid:other},null]){
    a.context.auth={currentUser:identity};
    assert.equal(await a.api.flush(),false);
    assert.equal(a.calls.length,0);
    assert.equal(a.api.hasPending(id),true);
  }
  a.context.auth.currentUser={uid:owner};
  assert.equal(await a.api.flush(),true);
  assert.equal(a.remote.get(id).sets[0].weight,82.5);
});

test('um aviso e um backup de uma sincronização anterior não migram para outra conta',async()=>{
  let release;
  const a=app({writeGate:{promise:new Promise(resolve=>{release=resolve;})}});await a.ready();
  const {id}=await a.save();a.frames();
  const backups=[];
  a.context.runWhenIdle=fn=>fn();
  a.context.saveCloudBackup=()=>backups.push(a.context.CURRENT_USER.uid);
  const before=a.toasts.length;
  const first=a.api.flush();await settle();
  assert.equal(a.calls.length,1);
  a.context.CURRENT_USER=profile(other);
  const second=a.api.flush();
  release();
  assert.equal(await second,false);
  assert.equal(await first,false);
  assert.equal(a.toasts.length,before);
  assert.deepEqual(backups,[]);
  assert.equal(a.remote.get(id).userId,owner);
  a.context.CURRENT_USER=profile(owner);
  assert.equal(a.api.hasPending(id),false);
});

test('trocar de perfil depois da confirmação cancela o backup adiado da conta antiga',async()=>{
  const a=app();await a.ready();
  const queue=[],backups=[];
  a.context.runWhenIdle=fn=>queue.push(fn);
  a.context.saveCloudBackup=()=>backups.push(a.context.CURRENT_USER.uid);
  await a.save();a.frames();
  assert.equal(await a.api.flush(),true);
  assert(queue.length>0);
  a.context.CURRENT_USER=profile(other);a.context.auth.currentUser={uid:other};
  queue.forEach(fn=>fn());
  assert.deepEqual(backups,[]);
});

test('a conta ativa só pode consultar o conteúdo e alterar suas próprias séries locais',async()=>{
  const a=app({online:false});await a.ready();
  const {id}=await a.save();a.frames();
  for(const user of [profile(other),{uid:owner,role:'trainer'}]){
    a.context.CURRENT_USER=user;
    assert.equal(a.api.pending(owner),0);
    assert.equal(a.api.hasPending(id,owner),false);
    assert.equal(a.api.getPending(id,owner),null);
    assert.equal(await a.api.updatePending(id,{sets:[{weight:9,reps:1}]},owner),null);
    assert.equal(await a.api.discardPending(id,owner),false);
  }
  a.context.CURRENT_USER=profile(owner);
  assert.equal(a.api.pending(owner),1);
  assert.equal(a.api.hasPending(id,owner),true);
  assert.equal(a.api.getPending(id).sets[0].weight,82.5);
});

test('três sinais juntos fazem uma única recuperação e redesenham a edição restaurada',async()=>{
  const a=app({online:false});await a.ready();
  const {id}=await a.save();a.frames();await settle();
  const displayed=a.tree[0].exercises[0].sessions[0];
  displayed.sets=[{weight:1,reps:1}];
  let reads=0,renders=0;
  const read=a.context.storageGet;
  a.context.storageGet=key=>{if(key.startsWith('team_bulls_pending_sessions_v1_'))reads++;return read(key);};
  a.context.renderExercise=()=>renders++;
  for(const event of ['online','pageshow','visibilitychange'])a.emit(event);
  await settle();
  console.log('Leituras da fila durante a retomada:',reads,'· atualizações visuais:',renders);
  assert.equal(displayed.id,id);
  assert.equal(displayed.sets[0].weight,82.5);
  assert.equal(reads,2,'Uma leitura para restaurar e outra para conferir a persistência');
  assert.equal(renders,1,'Atualizar a série existente também muda a tela');
  a.editModal.open=true;
  displayed.sets=[{weight:2,reps:2}];
  a.emit('pageshow');await settle();
  assert.equal(renders,1,'Uma tela de edição ativa deve manter os campos e o foco');
});
