// Uma sessão do treinador. Mede a preparação dos dados e do alerta da fila.
// Sem DOM, latência de rede, Firebase ou dados reais. Consultas não são leituras faturadas.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
function section(source,start,end){
  const from=source.indexOf(start),to=source.indexOf(end,from);
  assert(from>=0&&to>from,'Trecho ausente em '+start);
  return source.slice(from,to);
}
const core=read('app_v10_10_9_core.js');
const helpers=[
  section(core,'async function readTrainerRoster(','function cloudWrite('),
  section(core,'function stableHash(','function sessionFingerprint('),
  section(core,'function parseCivilDate(','async function fetchWeeklyCheckins('),
  section(core,'function v104DateDiffDays(','function v104CycleWeek('),
  section(core,'function v109ProtocolState(','function v109CyclePayload('),
  section(read('modules/workflow-sync-v10_10_71.js'),'function summarizeUpdates(','function renderUpdateAlert(')
].join('\n');
const modules=['monthly-report-cycle-v10_10_59','weekly-report-integrity-v10_10_58','trainer-intelligence-data-v10_10_42'];
const day='2027-01-29',uid=i=>'aluno-'+String(i).padStart(4,'0');
const doc=(id,data)=>({id,exists:true,data:()=>data});

function setup(size){
  const students=[],events=[],payments=[],records=new Map();
  // A cada dez cadastros, dois mensais pendentes, um mensal entregue ontem,
  // semanas com e sem atraso, uma agenda desativada e um cadastro inativo.
  for(let i=0;i<size;i++){
    const k=i%10,id=uid(i),link={studentId:id,trainerId:'t'};
    students.push(doc(id,{trainerId:'t',role:'student',name:id,status:k===9?'inactive':'active'}));
    const startDate=k===1?'2026-12-30':k===0||k===2?'2026-12-28':'2027-01-07';
    const nextDueDate=({5:'2027-01-30',6:day,8:'2027-01-28'})[k]||'2027-01-15';
    const submittedDate='2027-01-28';
    records.set(id,{
      protocolReviewSchedules:doc(id,{...link,startDate,intervalWeeks:4}),
      checkinSchedules:doc(id,{...link,enabled:k!==7,nextDueDate,intervalDays:7}),
      questionnaires:{docs:k===2?[doc('q'+id,{...link,reportType:'monthly',answered:true,dueDate:'2027-01-27',submittedDate})]:[]},
      weeklyCheckins:{docs:k===4?[doc('w'+id,{...link,dueDate:nextDueDate,submittedDate})]:[]}
    });
    if(k===4){
      events.push(doc('e'+id,{...link,sourceId:'w'+id,type:'weekly_checkin',read:false,submittedDate}));
      payments.push(doc('p'+id,{...link,nextDueDate:'2027-01-25'}));
    }
  }
  let calls=0,active=0,peak=0;
  const query=(name,fields={},limit=Infinity,offset=0,id='')=>({
    where:(key,op,value)=>{assert.equal(op,'==');return query(name,{...fields,[key]:value},limit,offset,id);},
    doc:key=>query(name,fields,limit,offset,key),
    collection:key=>{assert.equal(id,'t');return query(key);},
    limit:n=>query(name,fields,n,offset,id),orderBy(){return this;},
    startAfter:cursor=>{const index=students.indexOf(cursor);assert(index>=0);return query(name,fields,limit,index+1,id);},
    async get(options){
      calls++;peak=Math.max(peak,++active);
      await Promise.resolve();
      active--;
      if(name==='users'){
        assert.equal(options.source,'server');
        assert.deepEqual(fields,{trainerId:'t',role:'student'});
        return {docs:students.slice(offset,offset+limit)};
      }
      if(name==='events'||name==='payments')return {docs:(name==='events'?events:payments).slice(0,limit)};
      const value=records.get(fields.studentId||id)?.[name];
      assert(value,'Consulta inesperada em '+name);
      return value;
    }
  });
  const ctx=vm.createContext({
    db:{collection:query},CURRENT_USER:null,auth:{currentUser:null},MODE:'cloud',AUTH_STATE_REVISION:1,
    withTimeout:task=>task,CLOUD_READ_TIMEOUT_MS:10000,today:()=>day,
    structuredClone,addEventListener(){},setTimeout(){}
  });
  ctx.window=ctx;
  vm.runInContext(helpers,ctx);
  for(const name of modules)vm.runInContext(read('modules/'+name+'.js'),ctx,{filename:name});
  ctx.CURRENT_USER={uid:'t',role:'trainer'};ctx.auth.currentUser={uid:'t'};
  return {ctx,api:ctx.TeamBullsTrainerIntelligenceData,calls:()=>calls,peak:()=>peak};
}

const samples=21;
function times(values){
  values.sort((a,b)=>a-b);
  return [values[(samples-1)/2],values[Math.ceil(.95*samples)-1]].map(ms=>ms.toFixed(1)).join('/');
}
async function measure(size){
  const {ctx,api,calls,peak}=setup(size),blocks=size/10;
  const uncached=[],cached=[];
  let queries;
  // Uma rodada de aquecimento e amostras pareadas. Validações fora do cronômetro.
  for(let i=0;i<=samples;i++){
    for(const force of [true,false]){
      const before=calls(),start=performance.now();
      const data=await api.loadDashboard(force);
      const alert=ctx.summarizeUpdates(data,api);
      const ms=performance.now()-start;
      if(i)(force?uncached:cached).push(ms);
      if(force)queries??=calls()-before;
      assert.equal(calls()-before,force?queries:0,'Não repetir consultas válidas ao reutilizar a carteira');
      assert.equal(data.students.length,size);
      assert.equal(data.rows.length,9*blocks);
      assert.equal(new Set(data.rows.map(r=>r.student.uid)).size,data.rows.length);
      assert(!data.rows.some(r=>r.student.status==='inactive'));
      assert.equal(alert.partial,false);
      assert.equal(alert.latest.kind,'monthly');
      assert.equal(alert.latest.student.uid,uid(1));
      assert.equal(alert.latest.date,day);
      assert.equal(alert.overdue,4*blocks);
      if(!i){
        const radar=api.summary(data.rows,data);
        assert.equal(radar.weeklyOverdue,3*blocks);
        assert.equal(radar.monthlyOverdue,blocks);
        assert.equal(radar.paymentsLate,blocks);
        assert.equal(radar.reportsNow,blocks);
        assert.equal(radar.calendarUnavailable,false);
        const delivered=data.rows.find(row=>row.student.uid===uid(2));
        assert.equal(delivered.reportCalendar.weekly.resumeDate,'2027-02-04');
      }
    }
  }
  // Por bloco, 18 agendas + 9 históricos mensais + 6 semanais. Somam-se a
  // paginação de cadastros e uma consulta de atividade e outra de pagamentos.
  assert(queries<=33*blocks+3+Math.floor(size/500),'A fila aumentou o número de consultas');
  assert(peak()<=10,'A fila abriu mais de dez consultas simultâneas');
  const before=calls();
  ctx.auth.currentUser={uid:uid(0)};
  const stale=await api.loadDashboard();
  assert.equal(stale.rows.length+stale.students.length+stale.activity.length+stale.payments.length,0);
  assert(stale.activityUnavailable&&stale.paymentsUnavailable);
  assert.equal(calls(),before,'A troca de conta não pode reutilizar a carteira do treinador');
  console.log(size,'cadastros ·',queries,'consultas · pico',peak(),'· atualização',times(uncached),'ms · com cache',times(cached),'ms');
}
console.log('Fila do treinador · mediana/p95 ·',samples,'amostras por cenário ·',process.version);
for(const size of [100,1000,1200])await measure(size);
