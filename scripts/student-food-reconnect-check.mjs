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
// A consulta pode incluir escritas locais mesmo quando foi solicitada ao servidor.
// Verifique a resposta inteira antes de importar qualquer linha.
const failures=[];
for(const flag of ['fromCache','hasPendingWrites']){
  for(const target of ['consulta','documento']){
    const app=foodApp();
    await app.ready();
    await app.api.save(app.ctx(),app.chicken().id);
    const other=foodApp({remote:app.remote});
    await other.ready();
    await other.api.save(other.ctx(),other.fish().id);
    const read=app.context.cloudGet;
    app.context.cloudGet=async ref=>{
      const snapshot=await read(ref);
      (target==='consulta'?snapshot:snapshot.docs[0]).metadata={[flag]:true};
      return snapshot;
    };
    const ok=await app.api.refresh(true);
    const offline=foodApp({local:app.local,offline:true});
    await offline.ready();
    if(ok||!app.api.status().loadError||!app.list.innerHTML.includes('100 g')||!offline.list.innerHTML.includes('100 g')){
      failures.push(target+' '+flag+' substituiu a escolha confirmada');
    }
    app.context.cloudGet=read;
    assert.equal(await app.api.refresh(true),true);
    assert.equal(app.api.status().loadError,'');
    assert.match(app.list.innerHTML,/120 g/);
    assert.equal(app.writes.length,1);
  }
}

// A data original é imutável. Uma recusa só permite atualizar a mesma porção,
// depois de confirmar sua identidade e a data no servidor.
for(const issue of ['fromCache','hasPendingWrites','otherLine']){
  const original=foodApp();
  await original.ready();
  await original.api.save(original.ctx(),original.chicken().id);
  const app=foodApp({remote:original.remote,date:'2026-10-09',readFailure:true});
  await app.ready();
  const db=app.context.db;
  app.context.db={collection(name){
    const ref=db.collection(name);
    return {...ref,doc(id){
      const doc=ref.doc(id);
      return {...doc,async get(options){
        assert.equal(options.source,'server');
        const snapshot=await doc.get(options);
        if(issue==='otherLine')return {...snapshot,data:()=>({...snapshot.data(),lineKey:app.ctx(1).lineKey})};
        return {...snapshot,metadata:{[issue]:true}};
      }};
    }};
  }};
  await app.api.save(app.ctx(),app.fish().id);
  if(app.writes.length||app.api.diagnostics().pending!==1||[...original.remote.values()][0].foodId!==original.chicken().id){
    failures.push(issue+' permitiu atualizar sem confirmação da porção');
  }
  app.context.db=db;
  await app.api.flush();
  assert.equal(app.api.diagnostics().pending,0);
  assert.equal(app.writes.length,1);
  assert.equal([...original.remote.values()][0].date,'2026-10-08');
  assert.equal([...original.remote.values()][0].foodId,app.fish().id);
}
assert.deepEqual(failures,[]);
console.log('APROVADO — reconexão, pendências, reabertura offline, troca de sessão e confirmação da porção em consultas e tentativas após recusa.');
