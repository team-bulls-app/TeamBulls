// Fila local com cópias diferentes no banco principal e no armazenamento de reserva.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src=fs.readFileSync('modules/student-report-outbox-v10_10_76.js','utf8');
const report=(id,answer)=>({
  id:'q:'+id,owner:'a',subject:'a',kind:'delivery',source:'report-outbox',status:'report-queued',
  reportKind:'q',reportId:id,updatedAt:5,payload:{answers:[answer],startedAt:1},files:[]
});
function setup(){
  const rows=new Map([['q:one',report('one','atual')],['q:two',report('two','outra entrega')]]);
  const failures=new Set(),sent=[],timers=new Map();
  let tick=0;
  const storage={
    listWithStatus:async()=>({available:true,rows:[...rows.values()].reverse()}),
    async get({id},options){
      if(failures.has(id)){
        if(options?.requireRead)throw new Error('Banco suspenso');
        return {...rows.get(id),updatedAt:2,payload:{answers:['antiga']}};
      }
      return rows.get(id);
    },
    async remove({id}){return rows.delete(id);},
    async put({id},data){rows.set(id,data);return {ok:true,media:true};}
  };
  const transport={active:()=>true,async send(row){sent.push(row.payload.answers[0]);return 'confirmed';}};
  const context={
    TeamBullsWorkflowStorage:storage,CURRENT_USER:{uid:'a',role:'student'},navigator:{onLine:true},
    addEventListener(){},document:{addEventListener(){},getElementById(){return null;}},
    setTimeout(fn,ms){timers.set(++tick,{fn,ms});return tick;},clearTimeout(id){timers.delete(id);}
  };
  context.window=context;
  vm.runInNewContext(src,context);
  const api=context.TeamBullsReportOutbox;
  api.connect(transport);
  timers.clear();
  return {api,storage,transport,rows,failures,sent,timers,context};
}
{
  const {api,rows,failures,sent,timers}=setup();
  failures.add('q:one');
  await api.drain();
  assert.deepEqual(sent,['outra entrega'],'A leitura da cópia atual falhou. A reserva antiga não deve ser enviada nem bloquear outra entrega.');
  assert.deepEqual(rows.get('q:one').payload.answers,['atual']);
  assert.equal(rows.size,1);
  assert.equal([...timers.values()][0]?.ms,3000);
  failures.clear();
  await api.drain();
  assert.deepEqual(sent,['outra entrega','atual']);
  assert.equal(rows.size,0);
}
{
  const {api,rows,failures}=setup();
  const blocked={...rows.get('q:one'),status:'report-blocked',reason:'permission'};
  rows.set('q:one',blocked);
  failures.add('q:one');
  assert.equal(await api.retry('q:one'),false);
  assert.equal(rows.get('q:one'),blocked,'Retomar não pode salvar por cima de uma cópia que não foi lida.');
  failures.clear();
  assert.equal(await api.retry('q:one'),true);
  assert.equal(rows.get('q:one').status,'report-queued');
}
{
  // Ambiente sem IndexedDB. Mesmo horário e mesmas respostas não autorizam
  // uma confirmação atrasada a substituir ou excluir uma nova tentativa.
  const values=new Map();
  const context={CURRENT_USER:{uid:'a',role:'student'},setTimeout,clearTimeout,
    localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),
      removeItem:key=>values.delete(key)},Date:{now:()=>100}};
  context.window=context;
  vm.runInNewContext(fs.readFileSync('modules/workflow-storage-v10_10_71.js','utf8'),context);
  const store=context.TeamBullsWorkflowStorage;
  const row=report('one','texto');
  await store.put(row,row);
  const previous=await store.get(row);
  await store.put(row,row);
  const latest=await store.get(row);
  assert.notEqual(previous.deliveryRevision,latest.deliveryRevision);
  const stale={expectedDelivery:previous};
  assert.equal(await store.remove(row,stale),false);
  assert.equal((await store.put(row,{...previous,status:'report-blocked'},stale)).ok,false);
  assert.equal((await store.get(row)).deliveryRevision,latest.deliveryRevision);
  context.CURRENT_USER.uid='b';
  assert.equal(await store.remove(row,{expectedDelivery:latest}),false);
  context.CURRENT_USER.uid='a';
  assert.equal(await store.remove(row,{expectedDelivery:latest}),true);
  assert.equal(await store.get(row),null);
}
console.log('PASS leitura parcial da fila, cópia de reserva, recuperação independente, confirmação tardia e tentativa manual.');
