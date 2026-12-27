// Perfis fictícios. Nenhum acesso de rede, segredo ou documento real.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8').replace(/\r/g,'');
const core=read('app_v10_10_9_core.js'),offset=core.indexOf('async function readTrainerRoster(');
assert(offset>0);
const helper=core.slice(offset,core.indexOf('\n}',offset)+2);
const modules=['trainer-intelligence-data-v10_10_42','trainer-canonical-inbox-v10_10_58','trainer-update-organizer-v10_10_41','trainer-feedback-archive-v10_10_37'];
const key=n=>'student-'+String(n).padStart(4,'0');
function fixture(size){
  const pages=[],reads=new Map(),errors=[],hooks={};
  const students=Array.from({length:size},(_,i)=>({id:key(i),data:()=>({uid:'never-trust-this-id',name:'Aluno '+i,
    role:'student',status:'active',trainerId:'t',privateField:'do-not-store'})}));
  const query=(name,conditions={},limit=Infinity,after=null,id='')=>({
    where(field,op,value){assert.equal(op,'==');return query(name,{...conditions,[field]:value},limit,after,id)},
    limit:n=>query(name,conditions,n,after,id),
    startAfter:doc=>query(name,conditions,limit,doc,id),
    orderBy(){return this},
    doc:value=>query(name,conditions,limit,after,value),
    collection:value=>query(value),
    async get(options){
      if(name==='users'){
        assert.equal(options?.source,'server');
        assert.equal(limit,500);
        assert.deepEqual(conditions,{trainerId:'t',role:'student'});
        const index=after?students.indexOf(after)+1:0;
        if(after)assert(index>0,'Usar o documento anterior como cursor');
        pages.push(index);
        const page={docs:students.slice(index,index+limit),metadata:{fromCache:false}};
        if(hooks.page)await hooks.page(page,index);
        return page;
      }
      const sid=conditions.studentId||id;
      if(sid){
        assert.match(sid,/^student-\d{4}$/);
        if(!reads.has(name))reads.set(name,[]);
        reads.get(name).push(sid);
      }
      if(id)return{exists:true,data:()=>({studentId:sid,trainerId:'t',enabled:true,nextDueDate:'2027-02-07',startDate:'2027-01-02'})};
      if(name==='feedback')return{docs:[{id:'feedback-'+sid,data:()=>({studentId:sid,trainerId:'t',read:false})}]};
      assert(['questionnaires','weeklyCheckins','events','payments'].includes(name),name);
      return{docs:[]};
    }
  });
  const ctx=vm.createContext({MODE:'cloud',AUTH_STATE_REVISION:1,auth:{currentUser:null},CURRENT_USER:null,
    db:{collection:query},CLOUD_READ_TIMEOUT_MS:8000,withTimeout:p=>p,cloudGet:ref=>ref.get(),
    structuredClone,reportToday:()=> '2027-02-01',today:()=> '2027-02-01',
    addEventListener(){},setTimeout(){},clearTimeout(){},
    console:{error:(...args)=>errors.push(args),warn:(...args)=>errors.push(args)},
    document:{readyState:'loading',addEventListener(){},getElementById:()=>null,querySelectorAll:()=>[],querySelector:()=>null}});
  ctx.window=ctx;
  vm.runInContext(helper,ctx);
  for(const mod of modules)vm.runInContext(read('modules/'+mod+'.js'),ctx,{filename:mod});
  ctx.CURRENT_USER={role:'trainer',uid:'t'};
  ctx.auth.currentUser={uid:'t'};
  return {ctx,users:students,pages,reads,errors,hooks,data:ctx.TeamBullsTrainerIntelligenceData,
    inbox:ctx.TeamBullsCanonicalTrainerInbox,feedback:ctx.TeamBullsTrainerFeedbackArchive,organizer:ctx.TeamBullsTrainerUpdateOrganizer};
}
for(const count of [0,1,499,500,501,1000,1200]){
  const app=fixture(count);
  const roster=await app.data.loadRoster(true);
  assert.deepEqual(Array.from(roster,x=>x.uid).sort(),app.users.map(row=>row.id));
  assert(roster.every(item=>!('privateField' in item)));
  assert.deepEqual(app.pages,Array.from({length:1+Math.floor(count/500)},(_,idx)=>idx*500));
  assert.equal(app.errors.length,0);
}
for(const feature of ['feedback','organizer','inbox']){
  const app=fixture(1200);
  await app[feature].refresh();
  assert.equal(app.errors.length,0,app.errors[0]?.join(' '));
  assert.deepEqual(app.pages,[0,500,1000],feature);
  const names=feature==='feedback'?['feedback']:feature==='organizer'?['checkinSchedules','protocolReviewSchedules']:['weeklyCheckins','questionnaires'];
  for(const collection of names)assert.deepEqual(app.reads.get(collection)?.sort(),app.users.map(row=>row.id),collection);
  if(feature==='feedback')assert.equal(app.feedback.state().total,1200);
  if(feature==='inbox')assert.equal(app.inbox.state().rosterCount,1200);
}
for(const interrupt of [
  ctx=>{ctx.CURRENT_USER.role='student'},
  ctx=>{ctx.CURRENT_USER.uid='other'},
  ctx=>{ctx.auth.currentUser={uid:'other'}},
  ctx=>{ctx.auth.currentUser=null},
  ctx=>{ctx.AUTH_STATE_REVISION++},
  ctx=>{ctx.MODE='local'},
  ()=>{throw Error('conexão interrompida')},
  (_ctx,page)=>{page.metadata.fromCache=true}
]){
  const app=fixture(1200);
  app.hooks.page=(page,index)=>{if(index===500)interrupt(app.ctx,page)};
  await assert.rejects(app.data.loadRoster(true));
  assert.deepEqual(app.pages,[0,500]);
  app.ctx.CURRENT_USER={role:'trainer',uid:'t'};app.ctx.auth.currentUser={uid:'t'};app.ctx.MODE='cloud';
  app.hooks.page=null;
  assert.equal((await app.data.loadRoster()).length,1200,'Jamais guardar uma leitura interrompida como carteira completa');
}
{
  const app=fixture(600);
  app.hooks.page=(page,index)=>{if(index===500)page.docs=app.users.slice(0,500)};
  await assert.rejects(app.data.loadRoster(true),/não avançou/);
  assert.deepEqual(app.pages,[0,500]);
}
{
  const app=fixture(600);
  app.hooks.page=(page,index)=>{
    if(index===500){
      page.docs[0]=app.users[2];
      page.docs[1]={id:'outro',data:()=>({role:'student',trainerId:'outro'})};
      page.docs[2]={id:'treinador',data:()=>({role:'trainer',trainerId:'t'})};
    }
  };
  const result=await app.data.loadRoster();
  assert.equal(result.length,597);
  assert.equal(new Set(result.map(row=>row.uid)).size,597);
  assert(result.every(row=>row.trainerId==='t'&&row.role==='student'));
}
{
  const app=fixture(50);
  const batch=await Promise.all(Array.from({length:50},()=>app.data.loadShallow(key(0),true)));
  for(const source of ['checkinSchedules','protocolReviewSchedules'])assert.deepEqual(app.reads.get(source),[key(0)]);
  assert(batch.every(row=>row.studentId===key(0)));
  batch[0].checkinSchedule.enabled=false;
  assert.equal(batch[1].checkinSchedule.enabled,true,'Os consumidores não devem compartilhar objetos mutáveis');
  const late=app.data.loadShallow(key(1),true);
  app.ctx.auth.currentUser=null;
  assert.equal(await late,null);
}
console.log('APROVADO — quatro painéis com paginação, falha parcial, troca de conta e 50 leituras da mesma ficha.');
