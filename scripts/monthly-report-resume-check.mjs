// Uma carteira sintética. Medimos as chamadas de consulta, sem rede ou dados pessoais.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync('modules/monthly-report-cycle-v10_10_59.js','utf8');
const day='2027-01-31',trainerId='treinador';
const studentId=i=>'aluno-'+i;
const doc=(id,body)=>({id,exists:true,data:()=>body});
const plan=id=>({studentId:id,trainerId,startDate:'2027-01-02',intervalWeeks:4});
function fixture(size=3){
  const active=Array.from({length:size},(_,i)=>studentId(i));
  const scheduled=new Set(active.filter((_,i)=>i%3!==2));
  const counters={users:0,schedules:0,history:0,writes:0};
  const hooks={},notices=[];
  const context={
    console:{warn(){}},MODE:'local',CURRENT_USER:{role:'trainer',uid:trainerId},
    auth:{currentUser:{uid:trainerId}},AUTH_STATE_REVISION:1,
    withTimeout:p=>p,cloudWrite:p=>p,today:()=>day,showToast:text=>notices.push(text),
    stableEntityId:(kind,key)=>kind+key,
    addDaysIso:(base,n)=>new Date(Date.parse(base)+86400000*n).toISOString().slice(0,10),
    v109ProtocolState:()=>({intervalWeeks:4,intervalDays:28,lastCompletedCycle:0}),
    buildWeeklyCheckinQuestions:()=>({questions:['Exemplo'],sectionAt:{}}),
    firebase:{firestore:{FieldValue:{serverTimestamp:()=>1}}},
    window:{addEventListener(){}},document:{querySelector:()=>null}
  };
  const collection=(name,filters={},id='')=>({
    where(field,op,value){assert.equal(op,'==');return collection(name,{...filters,[field]:value},id);},
    doc(key){return collection(name,filters,key);},
    async get(options){
      assert.equal(options.source,'server');
      if(name==='users'){
        counters.users++;
        assert.deepEqual(filters,{trainerId,role:'student'});
        return {docs:[...active,'pausado'].map(uid=>doc(uid,{role:'student',trainerId,status:uid==='pausado'?'inactive':'active'}))};
      }
      if(name==='protocolReviewSchedules'){
        counters.schedules++;
        const snap=scheduled.has(id)?doc(id,plan(id)):{exists:false};
        await hooks.schedule?.(snap,id);
        return snap;
      }
      assert.equal(name,'questionnaires');
      if(!filters.reportType&&hooks.visible)return hooks.visible(filters.studentId);
      counters.history++;
      const uid=filters.studentId;
      assert.equal(filters.reportType,'monthly');
      const cycle=api.cycle(plan(uid),day,[]);
      const snap={docs:[doc(cycle.id,{trainerId,studentId:uid,reportType:'monthly',monthlyCycleKey:cycle.key,dueDate:cycle.dueDate,answered:false})]};
      await hooks.history?.(snap,uid);
      return snap;
    },
    async set(payload){
      assert.equal(name,'questionnaires');
      assert.equal(payload.trainerId,trainerId);
      assert.equal(id,api.cycle(plan(payload.studentId),day,[]).id);
      counters.writes++;
    }
  });
  context.db={collection};
  vm.runInNewContext(source,context);
  const api=context.window.TeamBullsMonthlyReports;
  context.MODE='cloud';
  return {context,api,hooks,counters,notices};
}
{
  const {api,context,hooks,notices}=fixture();
  const uid=studentId(0);
  context.CURRENT_USER={uid,role:'student',trainerId};
  context.auth.currentUser={uid};
  context.document.querySelector=()=>({id:'screen-my-quest'});
  context.MY_QUEST_CACHE=[{id:'atual'}];
  let rendered=0;
  context.renderQuestList=()=>rendered++;
  hooks.visible=id=>{
    assert.equal(id,uid);
    context.AUTH_STATE_REVISION++;
    return {docs:[doc('antigo',{studentId:id})]};
  };
  await api.refreshVisibleReports(uid);
  assert.equal(rendered,0);
  assert.equal(context.MY_QUEST_CACHE[0].id,'atual');
  hooks.visible=()=>{context.AUTH_STATE_REVISION++;throw new Error('offline');};
  await api.refreshVisibleReports(uid);
  assert.equal(notices.length,0);
  hooks.visible=()=>({docs:[doc('novo',{studentId:uid})]});
  await api.refreshVisibleReports(uid);
  assert.equal(rendered,1);
  assert.equal(context.MY_QUEST_CACHE[0].id,'novo');
}
{
  const {api,counters,hooks}=fixture(1200);
  let active=0,peak=0;
  hooks.schedule=hooks.history=async()=>{
    peak=Math.max(peak,++active);
    await Promise.resolve();
    active--;
  };
  assert.deepEqual(await Promise.all([api.sync(),api.sync()]),[true,true]);
  assert.ok(peak<=6&&peak>1);
  console.log('1.200 alunos ativos, 800 agendas e duas retomadas simultâneas',{...counters,peak});
  assert.deepEqual(counters,{users:1,schedules:1200,history:800,writes:0});
}
{
  const {api,hooks,counters,notices}=fixture(10);
  hooks.schedule=(snap,uid)=>{
    if(uid===studentId(1))snap.data=()=>({...plan(uid),trainerId:'outro'});
  };
  hooks.history=(snap,uid)=>{
    if(uid===studentId(4))snap.docs[0].metadata={hasPendingWrites:true};
    if(uid===studentId(9))snap.docs=[];
  };
  assert.equal(await api.sync(),false);
  assert.equal(notices.length,1);
  assert.match(notices[0],/2 relatório/);
  assert.equal(counters.writes,1,'Uma agenda válida no último lote continua recebendo seu pedido');
  assert.equal(counters.history,7,'Uma agenda de outro treinador não deve disparar leitura do histórico');
  delete hooks.schedule;
  delete hooks.history;
  assert.equal(await api.sync(),true);
  assert.equal(counters.writes,1,'A nova tentativa não repete um pedido já preparado');
}
{
  const {api,hooks,counters}=fixture();
  // O pedido surge em outra aba entre a preparação e a última conferência.
  hooks.history=snap=>{if(counters.history===1)snap.docs=[];};
  const existing=await api.ensureForStudent(studentId(0));
  assert.equal(existing.dueDate,day);
  assert.equal(counters.history,2);
  assert.equal(counters.writes,0,'Um pedido já confirmado em outra aba dispensa uma tentativa de gravação');
}
for(const field of ['fromCache','hasPendingWrites']){
  for(const target of ['schedule','history']){
    const {api,hooks,counters}=fixture();
    hooks[target]=snapshot=>{snapshot.metadata={[field]:true};if(target==='history')snapshot.docs=[];};
    await assert.rejects(()=>api.ensureForStudent(studentId(0)));
    assert.equal(counters.writes,0,'Uma consulta incompleta não permite criar um segundo pedido');
    delete hooks[target];
    assert.equal((await api.ensureForStudent(studentId(0))).dueDate,day);
  }
}
{
  const {api,context,hooks,counters,notices}=fixture();
  let release,started;
  const reading=new Promise(resolve=>{started=resolve;});
  const suspended=new Promise(resolve=>{release=resolve;});
  hooks.history=async snap=>{started();await suspended;snap.docs=[];};
  const old=api.sync();
  await reading;
  context.AUTH_STATE_REVISION++;
  delete hooks.history;
  const fresh=api.sync();
  release();
  assert.equal(await old,false);
  assert.equal(await fresh,true);
  assert.equal(counters.users,2,'Uma nova sessão do mesmo treinador precisa revalidar a carteira');
  assert.equal(counters.writes,0);
  assert.equal(notices.length,0,'A sessão atual não recebe alertas da anterior');
}
console.log('APROVADO — retomada mensal, isolamento, leituras sem confirmação e histórico sob demanda.');
