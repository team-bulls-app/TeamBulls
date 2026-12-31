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
  const handlers=new Map();
  const listen=(name,fn)=>handlers.set(name,fn);
  const context={
    TeamBullsWorkflowStorage:storage,CURRENT_USER:{uid:'a',role:'student'},navigator:{onLine:true},
    addEventListener:listen,document:{addEventListener:listen,getElementById(){return null;}},
    setTimeout(fn,ms){timers.set(++tick,{fn,ms});return tick;},clearTimeout(id){timers.delete(id);}
  };
  context.window=context;
  vm.runInNewContext(src,context);
  const api=context.TeamBullsReportOutbox;
  api.connect(transport);
  timers.clear();
  return {api,storage,transport,rows,failures,sent,timers,context,handlers};
}
// Vários sinais podem chegar juntos quando a conexão volta e a aba reaparece.
function observeQueue(){
  const test=setup(),{context,storage,handlers,timers}=test;
  let reads=0,updates=0,text='';
  const label={get textContent(){return text;},set textContent(value){text=value;updates++;}};
  const host={hidden:true,querySelector:()=>label};
  context.document.getElementById=id=>id==='student-report-outbox'?host:null;
  const list=storage.listWithStatus;
  storage.listWithStatus=async()=>{reads++;return list();};
  function resume(){
    for(const event of ['online','pageshow','visibilitychange','team-bulls-student-runtime-ready','team-bulls-intelligence-ready','team-bulls-runtime-state']){
      handlers.get(event)();
    }
  }
  async function tick(){
    for(const [id,{fn,ms}] of timers)if(ms===0){timers.delete(id);fn();}
    await new Promise(resolve=>setImmediate(resolve));
  }
  return {...test,host,label,resume,tick,metrics:()=>({reads,updates})};
}
{
  const {rows,host,metrics,resume,tick,sent}=observeQueue();
  rows.clear();
  resume();await tick();
  assert.deepEqual(sent,[]);
  assert.equal(host.hidden,true);
  assert.deepEqual(metrics(),{reads:1,updates:0},'Uma fila vazia requer só uma consulta e nenhum aviso repetido');
}
{
  const {rows,host,metrics,resume,tick,sent}=observeQueue();
  resume();await tick();
  assert.deepEqual(sent,['atual','outra entrega']);
  assert.equal(rows.size,0);
  assert.equal(host.hidden,true);
  assert.deepEqual(metrics(),{reads:2,updates:2},'Exibir o resumo da fila e consultar novamente após as confirmações');
}
{
  const {storage,context,resume,tick,label,sent,metrics}=observeQueue();
  context.navigator.onLine=false;
  resume();await tick();
  assert.match(label.textContent,/2 relatórios salvos/);
  resume();await tick();
  assert.deepEqual(metrics(),{reads:2,updates:1},'A retomada posterior relê a fila, sem repetir o texto inalterado');
  let finish;
  storage.listWithStatus=()=>new Promise(resolve=>{finish=resolve;});
  resume();await tick();
  context.CURRENT_USER={uid:'a',role:'trainer'};
  resume();
  assert.equal(label.textContent,'','A mudança de perfil precisa ocultar o resumo anterior imediatamente');
  finish({available:true,rows:[report('one','anterior')]});
  await tick();
  assert.equal(label.textContent,'');
  assert.deepEqual(sent,[]);
}
{
  const {rows,storage,resume,tick,sent}=observeQueue();
  const list=storage.listWithStatus;
  storage.listWithStatus=async()=>{
    const initial=await list();
    rows.set('q:one',report('one','revisada'));
    return initial;
  };
  resume();await tick();
  assert.deepEqual(sent,['revisada','outra entrega'],'O resumo compartilhado não autoriza enviar a versão antiga');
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
  const scope={owner:'a',subject:'a',kind:'draft',id:'modal-weekly-checkin|report-A'};
  const answer={fields:[{key:'response',value:'texto preservado'}],files:[]};
  await store.put(scope,answer);
  const first=await store.get(scope);
  await store.put(scope,answer);
  const second=await store.get(scope);
  assert.equal(first.updatedAt,second.updatedAt);
  assert.notEqual(first.localRevision,second.localRevision);
  assert.equal(await store.remove(scope,{expectedDraft:first}),false);
  const recovery=await store.put(scope,{fields:[],files:[{id:'weekly-photo-0',blob:'foto'}]},{requireMedia:true});
  assert.equal(recovery.ok,false);
  assert.equal((await store.get(scope)).localRevision,second.localRevision,'Uma recuperação sem as fotos precisa preservar o rascunho anterior');
  context.CURRENT_USER.uid='b';
  assert.equal(await store.remove(scope,{expectedDraft:second}),false);
  context.CURRENT_USER.uid='a';
  assert.equal(await store.remove(scope,{expectedDraft:second}),true);
  assert.equal(await store.get(scope),null);
}
console.log('PASS leitura parcial da fila, cópia de reserva, recuperação independente, confirmação tardia e tentativa manual.');
