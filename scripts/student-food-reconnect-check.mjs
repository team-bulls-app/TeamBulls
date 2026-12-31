import assert from 'node:assert/strict';
import {foodApp} from './student-food-choices-check.mjs';

// A consulta da fixture copia os dados antes de aguardar a liberação.
async function holdRead(app,options){
  let release;
  options.readGate=new Promise(resolve=>{release=resolve;});
  const pending=app.api.refresh(true);
  await new Promise(resolve=>setImmediate(resolve));
  return async()=>{release();return pending;};
}

for(const storageFailure of [false,true]){
  const options={storageFailure},app=foodApp(options);
  await app.ready();
  await app.api.save(app.ctx(),app.chicken().id);
  if(!storageFailure){
    app.context.navigator.onLine=false;
    await app.api.save(app.ctx(),app.fish().id);
    assert.equal(app.api.diagnostics().pending,1);
    app.context.navigator.onLine=true;
  }
  const finish=await holdRead(app,options);
  if(storageFailure)await app.api.save(app.ctx(),app.fish().id);
  else await Promise.all([app.api.flush(),app.api.flush()]);
  assert.equal(app.api.diagnostics().pending,0);
  assert.match(app.list.innerHTML,/120 g/);
  assert.equal(await finish(),true);
  assert.ok(app.list.innerHTML.includes('120 g'),'A leitura anterior substituiu a escolha confirmada na retomada');
  assert.equal(app.writes.length,2,'A reabertura não deve enviar uma escolha duas vezes');
  assert.equal([...app.remote.values()][0].foodId,app.fish().id);
  if(!storageFailure){
    const reopened=foodApp({local:app.local,offline:true});
    await reopened.ready();
    assert.ok(reopened.list.innerHTML.includes('120 g'),'A nova escolha deve sobreviver à reabertura sem rede');
  }
  // Uma consulta realmente posterior continua importando mudanças de outro aparelho.
  const other=foodApp({remote:app.remote});
  await other.ready();
  await other.api.save(other.ctx(),other.chicken().id);
  assert.equal(await app.api.refresh(true),true);
  assert.ok(app.list.innerHTML.includes('100 g'));
}

for(const nextUid of ['student-b','student-a']){
  const options={},app=foodApp(options),ctx=app.context;
  ctx.AUTH_STATE_REVISION=1;
  await app.ready();
  const finishOld=await holdRead(app,options);
  const retryOld=app.api.refresh(true);
  ctx.AUTH_STATE_REVISION++;
  ctx.CURRENT_USER.uid=ctx.auth.currentUser.uid=ctx.MEAL_CTX.targetUid=ctx.DIET_CONTEXT.targetUid=nextUid;
  const finishNew=await holdRead(app,options);
  assert.equal(await finishOld(),false);
  assert.equal(await retryOld,false,'A tentativa da sessão encerrada deve ser descartada');
  assert.equal(await finishNew(),true,'A tentativa antiga não pode interromper o carregamento da sessão nova');
  assert.equal(app.api.status().loaded,true);
  assert.equal(app.writes.length,0);
}
console.log('APROVADO — reconexão com escolha pendente, falta de espaço, leitura antiga, reabertura offline e troca de sessão.');
