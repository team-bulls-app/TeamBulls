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
  section(core,'function reportDeliveryDate(','function reportTiming('),
  section(core,'function v104DateDiffDays(','function v104CycleWeek('),
  section(core,'function v109ProtocolState(','function v109CyclePayload('),
  section(read('modules/workflow-sync-v10_10_71.js'),'function summarizeUpdates(','function renderUpdateAlert(')
].join('\n');
const modules=['monthly-report-cycle-v10_10_59','weekly-report-integrity-v10_10_58','trainer-intelligence-data-v10_10_42'];
const day='2027-01-29',uid=i=>'aluno-'+String(i).padStart(4,'0');
const doc=(id,data)=>({id,exists:true,data:()=>data});

function setup(size,grouped=true){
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
      sessions:{docs:[]},feedback:{docs:[]},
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
  const hooks={},batches=[];
  const query=(name,fields={},limit=Infinity,offset=0,id='')=>({
    where:(key,op,value)=>{
      if(op==='in'){
        assert(grouped&&['protocolReviewSchedules','checkinSchedules'].includes(name));
        assert.equal(key,'__name__');
        assert(value.length>=2&&value.length<=4);
        assert(value.every(id=>records.has(id)&&!id.endsWith('9')));
      }else assert.equal(op,'==');
      return query(name,{...fields,[key]:value},limit,offset,id);
    },
    doc:key=>query(name,fields,limit,offset,key),
    collection:key=>{assert.equal(id,'t');return query(key);},
    limit:n=>query(name,fields,n,offset,id),orderBy(){return this;},
    startAfter:cursor=>{const index=students.indexOf(cursor);assert(index>=0);return query(name,fields,limit,index+1,id);},
    async get(options){
      calls++;peak=Math.max(peak,++active);
      await Promise.resolve();
      active--;
      const override=await hooks.result?.(name,fields);
      if(override)return override;
      if(name==='users'){
        assert.equal(options.source,'server');
        assert.deepEqual(fields,{trainerId:'t',role:'student'});
        return {docs:students.slice(offset,offset+limit)};
      }
      if(name==='events'||name==='payments')return {docs:(name==='events'?events:payments).slice(0,limit)};
      if(fields.__name__){
        const keys=fields.__name__;
        batches.push([...keys]);
        const response={docs:keys.map(k=>records.get(k)[name]).reverse()};
        await hooks.read?.(name,response);
        return response;
      }
      const value=records.get(fields.studentId||fields.userId||id)?.[name];
      assert(value,'Consulta inesperada em '+name);
      return value;
    }
  });
  const ctx=vm.createContext({
    db:{collection:query},CURRENT_USER:null,auth:{currentUser:null},MODE:'cloud',AUTH_STATE_REVISION:1,
    withTimeout:task=>task,CLOUD_READ_TIMEOUT_MS:10000,today:()=>day,
    structuredClone,reportDateFromTimestamp:()=>null,addEventListener(){},setTimeout(){}
  });
  ctx.window=ctx;
  if(grouped)ctx.firebase={firestore:{FieldPath:{documentId:()=>'__name__'}}};
  vm.runInContext(helpers,ctx);
  for(const name of modules)vm.runInContext(read('modules/'+name+'.js'),ctx,{filename:name});
  ctx.CURRENT_USER={uid:'t',role:'trainer'};ctx.auth.currentUser={uid:'t'};
  return {ctx,api:ctx.TeamBullsTrainerIntelligenceData,calls:()=>calls,peak:()=>peak,hooks,batches};
}

async function verifyGroups(){
  const {api,batches,calls,ctx,hooks}=setup(10);
  const baseline=setup(10,false);
  const expected=await baseline.api.loadDashboard(true);
  const [a,b]=await Promise.all([api.loadDashboard(true),api.loadDashboard(true)]);
  assert.deepEqual(structuredClone(a),structuredClone(expected),'Agrupar não pode trocar os dados de aluno nem alterar os prazos');
  a.rows[0].checkinSchedule.enabled=false;
  assert.equal(b.rows[0].checkinSchedule.enabled,true);
  assert.equal(batches.length,4,'Os dois painéis devem compartilhar os lotes e ler o último aluno individualmente');
  assert.equal(calls(),24,'Uma única atualização para duas aberturas simultâneas');
  const before=calls();
  api.invalidateStudent(uid(4));
  await api.loadDashboard();
  assert.equal(calls()-before,4,'Atualizar somente a ficha invalidada');
  for(const flag of ['fromCache','hasPendingWrites']){
    hooks.read=(name,snap)=>{if(name==='checkinSchedules')snap.metadata={[flag]:true};};
    const partial=await api.loadDashboard(true);
    assert.equal(partial.rows.filter(row=>row.reportCalendar.unavailable).length,8);
    delete hooks.read;
    assert(!(await api.loadDashboard()).rows.some(row=>row.reportCalendar.unavailable));
  }
  hooks.read=(name,snap)=>{
    if(name==='protocolReviewSchedules'){
      snap.docs=snap.docs.filter(d=>d.id!==uid(0)).map(d=>d.id===uid(1)?doc(d.id,{studentId:uid(2),trainerId:'outro'}):d);
    }
  };
  const invalid=await api.loadDashboard(true);
  assert.equal(invalid.rows[0].protocolSchedule,null);
  assert(invalid.rows[1].reportCalendar.unavailable);
  assert(invalid.rows[2].reportCalendar.monthly);
  hooks.read=()=>{throw Object.assign(Error('vínculo removido'),{code:'permission-denied'});};
  const blocked=await api.loadDashboard(true);
  assert(!blocked.students.length&&!blocked.rows.length&&!blocked.activity.length&&!blocked.payments.length);
  assert(blocked.activityUnavailable&&blocked.paymentsUnavailable);
  assert(api.summary(blocked.rows,blocked).calendarUnavailable,'Uma recusa não equivale a uma agenda sem atrasos');
  delete hooks.read;
  const afterDenial=calls();
  assert.equal((await api.loadDashboard()).rows.length,9);
  assert.equal(calls()-afterDenial,24,'Revalidar a carteira após acesso recusado');
  hooks.read=()=>{ctx.AUTH_STATE_REVISION++;};
  assert.equal((await api.loadDashboard(true)).rows.length,0);
}

async function verifyInterruptions(){
  const {api,hooks,calls}=setup(10),key=uid(4);
  // A leitura automática começou antes de o treinador tocar em Atualizar.
  // Uma resposta lenta não pode substituir os dados da atualização.
  const fresh=setup(10);
  let release,started;
  const blocked=new Promise(resolve=>{started=resolve;});
  fresh.hooks.result=name=>{
    if(name!=='events')return;
    delete fresh.hooks.result;
    started();
    return new Promise(resolve=>{release=()=>resolve({docs:[doc('anterior',{studentId:key})]});});
  };
  const earlier=fresh.api.loadDashboard();
  await blocked;
  const updated=await fresh.api.loadDashboard(true);
  assert.equal(updated.activity[0].id,'e'+key);
  release();
  const late=await earlier;
  assert.equal((await fresh.api.loadDashboard()).activity[0].id,'e'+key,'A leitura lenta não deve repor o cache antigo');
  assert.equal(late.activity[0].id,'e'+key,'As duas telas devem receber a atualização manual');
  late.activity[0].id='alterado';
  assert.equal(updated.activity[0].id,'e'+key);
  const deny=source=>name=>{if(name===source)throw Object.assign(Error('sem acesso'),{code:'permission-denied'});};
  for(const [source,field] of [['events','activity'],['payments','payments']]){
    for(const flag of ['fromCache','hasPendingWrites']){
      for(const child of [false,true]){
        const row=doc('nao-confirmado',{studentId:key}),snap={docs:[row]};
        (child?row:snap).metadata={[flag]:true};
        hooks.result=name=>name===source?snap:null;
        const result=await api.loadDashboard(true);
        assert(result[field+'Unavailable']);
        assert.equal(result[field].length,0,'Descartar itens sem confirmação em '+source);
        assert.equal(result[field==='activity'?'payments':'activity'].length,1);
        delete hooks.result;
        assert.equal((await api.loadDashboard())[field].length,1);
      }
    }
    hooks.result=deny(source);
    const denied=await api.loadDashboard(true);
    assert.equal(denied.rows.length,0);
    assert(denied.accessUnavailable);
    delete hooks.result;
    assert.equal((await api.loadDashboard()).rows.length,9);
  }
  assert.equal((await api.loadDeepStudent(key)).checkins.length,1);
  hooks.result=name=>name==='weeklyCheckins'?{docs:[{...doc('local',{studentId:key}),metadata:{hasPendingWrites:true}}]}:null;
  const partial=await api.loadDeepStudent(key,true);
  assert(partial.historyUnavailable);
  assert(!partial.checkinsLoaded);
  assert.equal(partial.checkins.length,0);
  delete hooks.result;
  assert.equal((await api.loadDeepStudent(key)).checkins.length,1);
  for(const source of ['sessions','weeklyCheckins','feedback','events','payments','checkinSchedules','protocolReviewSchedules']){
    hooks.result=deny(source);
    const denied=await api.loadDeepStudent(key,true);
    assert(denied.accessUnavailable&&denied.historyUnavailable,source);
    assert.equal(denied.checkins.length,0);
    delete hooks.result;
    const before=calls();
    assert.equal((await api.loadDeepStudent(key)).checkins.length,1);
    assert(calls()>before,'Revalidar acesso após recusa em '+source);
  }
}

async function verifyInvalidation(){
  const {api,calls}=setup(10);
  const key=uid(0);
  for(const invalidate of [()=>api.clear(),()=>api.invalidateStudent(key)]){
    const pending=api.loadDeepStudent(key,true);
    invalidate();
    const before=calls();
    assert.equal(await pending,null,'Uma consulta descartada não pode restaurar a ficha anterior');
    assert.equal(calls(),before,'A ficha descartada não deve iniciar novas consultas de agenda');
    const [fresh,copy]=await Promise.all([api.loadDeepStudent(key),api.loadDeepStudent(key)]);
    assert.equal(fresh.studentId,key);
    assert(!fresh.historyUnavailable);
    assert.equal(calls()-before,8,'Reconfirmar a ficha uma única vez para as duas telas');
    fresh.sessions.push({id:'local'});
    assert.equal(copy.sessions.length,0);
  }
}

const samples=21;
function times(values){
  values.sort((a,b)=>a-b);
  return [values[(samples-1)/2],values[Math.ceil(.95*samples)-1]].map(ms=>ms.toFixed(1)).join('/');
}
async function measure(size){
  const {ctx,api,calls,peak}=setup(size),blocks=size/10;
  const individual=setup(size,false);
  const reference=await individual.api.loadDashboard(true);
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
        assert.deepEqual(structuredClone(data),structuredClone(reference),'As consultas individuais e em grupo devem montar o mesmo painel');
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
  // Duas agendas a cada quatro alunos ativos. Históricos mantêm o filtro individual.
  const baseline=individual.calls();
  assert.equal(baseline,33*blocks+3+Math.floor(size/500));
  assert.equal(queries,2*Math.ceil(9*blocks/4)+15*blocks+3+Math.floor(size/500));
  assert(peak()<=10,'A fila abriu mais de dez consultas simultâneas');
  const before=calls();
  ctx.auth.currentUser={uid:uid(0)};
  const stale=await api.loadDashboard();
  assert.equal(stale.rows.length+stale.students.length+stale.activity.length+stale.payments.length,0);
  assert(stale.activityUnavailable&&stale.paymentsUnavailable);
  assert.equal(calls(),before,'A troca de conta não pode reutilizar a carteira do treinador');
  console.log(size,'cadastros ·',baseline,'→',queries,'consultas · pico',individual.peak(),'→',peak(),'· atualização',times(uncached),'ms · com cache',times(cached),'ms');
}
await verifyInterruptions();
await verifyGroups();
await verifyInvalidation();
console.log('Fila do treinador · mediana/p95 ·',samples,'amostras por cenário ·',process.version);
for(const size of [100,1000,1200])await measure(size);
