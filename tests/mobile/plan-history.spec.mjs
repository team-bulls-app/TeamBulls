import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../modules/plan-history-v10_10_78.js',import.meta.url),'utf8');
async function start(page){
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><section id="versions"></section>');
  await page.evaluate(()=>{
    const owner='t',student='a';
    const remote=new Map([
      ['users/a',{role:'student',trainerId:owner}],
      ['workouts/w',{userId:student,name:'Plano A',color:'#e11d48',createdAt:1}],
      ['exercises/e',{userId:student,name:'Movimento',workoutId:'w',weeklyPlan:{w1:[{reps:10}]},createdAt:2}],
      ['mealPlans/a',{plans:[{id:'d',name:'Dieta A',meals:[{name:'Café'}]}],other:'intocado'}],
      ['sessions/keep',{sets:[{load:44}]}],['mealCompletions/keep',{mealId:'m'}]
    ]);
    let next=0;
    const snap=ref=>{const data=structuredClone(remote.get(ref.path));return {ref,id:ref.id,exists:!!data,data:()=>data};};
    const collection=name=>({
      doc(id=String(++next)){return{path:name+'/'+id,id,get(){return Promise.resolve(snap(this));},async set(data){remote.set(this.path,structuredClone(data));}};},
      where(field,op,value){
        const filters=[[field,value]];
        return {where(k,op,v){filters.push([k,v]);return this;},limit(){return this;},async get(){
          if(name==='planVersions')window.filters=filters;
          const docs=[];
          for(const [path,data] of remote)if(path.startsWith(name+'/')&&filters.every(([k,v])=>data[k]===v))
            docs.push(snap(collection(name).doc(path.split('/')[1])));
          return {docs};
        }};
      }
    });
    Object.assign(window,{remote,MODE:'cloud',CURRENT_USER:{uid:owner,role:'trainer'},auth:{currentUser:{uid:owner}},
      VIEW_STUDENT:{uid:student,name:'Ana'},AUTH_STATE_REVISION:1,
      db:{collection,async runTransaction(fn){
        const writes=[];
        await fn({get:async ref=>snap(ref),set:(ref,doc,opts)=>writes.push(()=>remote.set(ref.path,opts?.merge?{...remote.get(ref.path),...doc}:doc)),
          delete:ref=>writes.push(()=>remote.delete(ref.path))});
        if(window.fail)throw Error('interrompido');
        writes.forEach(run=>run());
      }},
      firebase:{firestore:{FieldValue:{serverTimestamp:()=>new Date().toISOString()}}},
      TeamBulls107:{state:{},snapshotHash:JSON.stringify,snapshot:data=>structuredClone(data),
        audit:async()=>{},formatDateTime:String,getLocalVersions:()=>[]},
      withTimeout:p=>p,renderTrainerStudent:async()=>true,confirm:()=>true,prompt:()=>'<b>Revisão</b>',
      normalizeDietDocument:data=>({plans:data.plans||[]}),versions:()=>[...remote].filter(([key])=>key.startsWith('planVersions/')).map(([,v])=>JSON.parse(v.snapshot.payload))
    });
  });
  await page.addScriptTag({content:source});
}
test('histórico por aluno separa dietas e treinos, preserva registros e permite reverter a restauração',async({page})=>{
  await start(page);
  await page.evaluate(async()=>{
    await TeamBullsPlanHistory.manual();
    remote.delete('exercises/e');remote.delete('workouts/w');
    remote.get('mealPlans/a').plans[0].name='Dieta B';
    await TeamBullsPlanHistory.render(document.querySelector('#versions'),()=>true);
  });
  expect(await page.evaluate(()=>window.filters)).toEqual([['trainerId','t'],['studentId','a']]);
  await expect(page.locator('h3')).toHaveText('<b>Revisão</b>');
  await expect(page.locator('h3 b')).toHaveCount(0);
  await page.locator('[data-restore=workouts]').click();
  await expect.poll(()=>page.evaluate(()=>versions().length)).toBe(2);
  expect(await page.evaluate(()=>[remote.get('exercises/e').weeklyPlan.w1[0].reps,remote.get('mealPlans/a').plans[0].name])).toEqual([10,'Dieta B']);
  await page.locator('[data-restore=diet]').click();
  await expect.poll(()=>page.evaluate(()=>remote.get('mealPlans/a').plans[0].name)).toBe('Dieta A');
  await page.evaluate(()=>TeamBullsPlanHistory.restore(versions().at(-1)));
  expect(await page.evaluate(()=>[remote.get('mealPlans/a').plans[0].name,remote.get('mealPlans/a').other,remote.get('sessions/keep').sets[0].load,remote.get('mealCompletions/keep').mealId])).toEqual(['Dieta B','intocado',44,'m']);
});
test('captura anterior automática, cancelamento, permissão, troca de aluno e falha preservam o plano atual',async({page})=>{
  await start(page);
  const result=await page.evaluate(async()=>{
    const api=TeamBullsPlanHistory,doc=remote.get('mealPlans/a');
    api.observeDiet('a',doc);doc.plans[0].name='Atual';api.dietSaved('a',doc);
    const snap=versions()[0],prior=snap.diet.plans[0].name,record=JSON.stringify([...remote]);
    const reject=async action=>{try{await action();return false;}catch{return true;}};
    const attempt=()=>api.restore(snap);
    window.confirm=()=>false;
    const cancelled=await attempt()===false;
    window.confirm=()=>true;window.fail=true;
    const failed=await reject(attempt);
    window.fail=false;
    const foreign=await reject(()=>api.restore({...snap,targetUid:'x'}));
    CURRENT_USER.role='student';const denied=await reject(attempt);CURRENT_USER.role='trainer';
    window.confirm=()=>{VIEW_STUDENT.uid='b';return true;};
    const switched=await reject(attempt);
    return [prior,cancelled,failed,foreign,denied,switched,record===JSON.stringify([...remote])];
  });
  expect(result).toEqual(['Dieta A',true,true,true,true,true,true]);
});
test('alterações durante a conferência não são sobrepostas e uma versão parcial não apaga treinos',async({page})=>{
  await start(page);
  expect(await page.evaluate(async()=>{
    await TeamBullsPlanHistory.manual('diet');
    const snap=versions()[0];let denied=false,concurrent=false;
    try{await TeamBullsPlanHistory.restore(snap,'workouts');}catch{denied=true;}
    window.confirm=()=>{remote.get('mealPlans/a').plans[0].name='Mudança recente';return true;};
    try{await TeamBullsPlanHistory.restore(snap);}catch{concurrent=true;}
    return [denied,concurrent,remote.get('mealPlans/a').plans[0].name,remote.get('workouts/w').name,versions().length];
  })).toEqual([true,true,'Mudança recente','Plano A',1]);
});
