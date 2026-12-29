// Carga sintética, sem Firebase ou dados de alunos. Conta consultas, não leituras faturadas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../modules/trainer-calendar-v10_10_77.js',import.meta.url),'utf8');
const ids=Array.from({length:1200},(_,i)=>'s'+String(i).padStart(4,'0'));
const users=ids.map(id=>({id,data:()=>({name:id,status:'active',role:'student',trainerId:'t'})}));
const doc=(id,row)=>({id,data:()=>row,exists:true});
const documentKey=Symbol('documentId');
function setup({batch=true}={}){
  const callbacks={},elements=new Map();
  const node=key=>{
    if(!elements.has(key))elements.set(key,{
      value:'',innerHTML:'',appendChild(){},parentElement:{appendChild(){}},classList:{contains:()=>true,remove(){}},
      addEventListener:(name,fn)=>{callbacks[key+name]=fn;},querySelector:node,
      replaceChildren(...options){this.innerHTML='';this.options=options;this.value='';}
    });
    return elements.get(key);
  };
  const reads=[];
  let inFlight=0,peak=0;
  const query=(name,id='',where=[])=>({
    doc:key=>query(name,key),collection:key=>query(key),
    where:(field,operator,value)=>query(name,id,[...where,[field,operator,value]]),
    async get({source}){
      reads.push({name,id,where,source});
      peak=Math.max(peak,++inFlight);
      try{
        if(name!=='users'&&context.afterRoster)await context.afterRoster;
        await context.gate;
        if(name===context.deny)throw Object.assign(new Error('negado'),{code:'permission-denied'});
        if(name===context.cached)return {metadata:{fromCache:true},docs:[]};
        if(name===context.unconfirmed)return {metadata:{hasPendingWrites:true},docs:[]};
        if(name==='users')return {docs:users};
        if(name==='payments')return {docs:[]};
        const [key,op,filter]=where[0]||[];
        const targets=id?[id]:op==='in'?filter:[filter];
        const schedule=name==='protocolReviewSchedules'||name==='checkinSchedules';
        if(!id&&key!==(schedule?documentKey:'studentId'))throw Error('Filtro inesperado');
        const docs=targets.map(studentId=>{
          const link={studentId,trainerId:'t'};
          if(name==='checkinSchedules')return doc(studentId,{...link,nextDueDate:'2026-12-15'});
          if(name==='protocolReviewSchedules')return doc(studentId,{...link,startDate:'2026-12-01'});
          if(name==='questionnaires')return doc('q'+studentId,{...link,answered:false,dueDate:'2026-12-12'});
          return doc('w'+studentId,{studentId,submittedDate:'2026-12-10',answers:['privado']});
        });
        return id?docs[0]:{docs};
      }finally{inFlight--;}
    }
  });
  const context=vm.createContext({
    document:{getElementById:node,createElement:node,head:{appendChild(){}},addEventListener(){}},
    Option:class {constructor(label,id){this.label=label;this.value=id;}},
    MutationObserver:class {observe(){}},setInterval(){},clearInterval(){},showScreen(){},
    addEventListener:(name,fn)=>{callbacks[name]=fn;},
    MODE:'cloud',CURRENT_USER:{uid:'t',role:'trainer'},auth:{currentUser:{uid:'t'}},db:{collection:query},
    firebase:batch?{firestore:{FieldPath:{documentId:()=>documentKey}}}:undefined,
    withTimeout:p=>p,reportToday:()=>'2026-12-16',
    v109ProtocolState:()=>({nextDueDate:'2026-12-29'}),
    TeamBullsMonthlyReports:{cycle:()=>null},
    reportDeliveryDate:row=>row.submittedDate,reportTimelineDate:row=>row.dueDate,
    computeCheckinRequest:schedule=>({dueDate:schedule.nextDueDate})
  });
  context.window=context;
  vm.runInContext(source,context);
  return {open:context.TeamBullsTrainerCalendar.open,reads,callbacks,context,peak:()=>peak,
    people:()=>node('[data-tc-person]').options?.length||0,
    body:()=>node('[data-tc-body]').innerHTML,status:()=>node('[data-tc-status]').textContent};
}

async function run(batch){
  const sim=setup({batch});
  const start=performance.now();
  assert.equal(await sim.open(),true);
  const elapsed=Math.round(performance.now()-start);
  console.log(ids.length,'alunos ·',sim.reads.length,'consultas · pico de',sim.peak(),'simultâneas ·',elapsed,'ms');
  assert.equal(sim.status(),'');
  assert.match(sim.body(),/6000 eventos/);
  assert.match(sim.body(),/Atrasos \(2400\)/);
  assert.doesNotMatch(sim.body(),/privado/);
  assert.ok(sim.reads.every(read=>read.source==='server'));
  return sim;
}
const previous=await run(false),grouped=await run(true);
assert.equal(previous.reads.length,4802);
assert.equal(grouped.reads.length,1202);
assert.equal(grouped.body(),previous.body());
assert.ok(grouped.peak()<=previous.peak());
grouped.callbacks.pageshow();
assert.equal(grouped.reads.length,1202);
assert.ok(grouped.reads.slice(2).every(read=>read.where[0][1]==='in'&&read.where[0][2].length===4));
for(const name of ['protocolReviewSchedules','weeklyCheckins','questionnaires','payments']){
  const sim=setup();
  sim.context.deny=name;
  assert.equal(await sim.open(),false);
  assert.equal(sim.body(),'');
  assert.match(sim.status(),/Não foi possível/);
  assert.ok(sim.reads.length<=18);
}
const stale=setup();
stale.context.cached='users';
assert.equal(await stale.open(),false);
assert.equal(stale.reads.length,1);
const changed=setup();
let release;
changed.context.gate=new Promise(resolve=>{release=resolve;});
const operation=changed.open();
changed.context.AUTH_STATE_REVISION=1;
release();
assert.equal(await operation,false);
assert.equal(changed.body(),'');
assert.equal(changed.reads.length,1);
// O vencimento atual ocorre hoje, mas há três períodos anteriores em atraso.
// Continuamos mostrando uma linha por pedido, mais os extras ainda em aberto.
const dueToday=setup();
dueToday.context.computeCheckinRequest=()=>({pending:true,dueDate:'2026-12-16',overdueCount:3});
assert.equal(await dueToday.open(),true);
assert.match(dueToday.body(),/6000 eventos/);
assert.ok(dueToday.body().includes('Atrasos (4800)'),'Preservar a contagem acumulada da ficha, inclusive no dia do vencimento');
const unconfirmed=setup();
unconfirmed.context.unconfirmed='questionnaires';
assert.equal(await unconfirmed.open(),true);
assert.match(unconfirmed.status(),/Dados incompletos/);
assert.ok(!unconfirmed.body().includes('Atrasos (0)'),'Uma consulta não confirmada não prova que não há atrasos');
assert.ok(!unconfirmed.body().includes('Relatório semanal'),'Não liberar a próxima semana sem saber se o mensal foi entregue');
// A conta mudou depois de os nomes terem sido exibidos e antes da resposta
// das consultas agrupadas, sem aguardar o próximo aviso de troca de tela.
const expired=setup();
expired.context.afterRoster=new Promise(resolve=>{release=resolve;});
const pending=expired.open();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(expired.people(),ids.length+1);
expired.context.auth.currentUser=null;
release();
assert.equal(await pending,false);
assert.equal(expired.people(),0);
assert.equal(expired.body(),'');
