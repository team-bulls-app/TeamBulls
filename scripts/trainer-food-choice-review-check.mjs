import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source=fs.readFileSync('modules/trainer-food-choice-review-v10_10_74.js','utf8');
const button={addEventListener(){}},status={},results={},listeners=new Map(),queries=[];
const host={querySelector:selector=>({'[data-tb-food-review-refresh]':button,'[data-tb-food-review-status]':status,'[data-tb-food-review-results]':results})[selector]};
const activeScreen={value:false},screen={classList:{contains:()=>activeScreen.value}};
const plan={id:'diet-a',variants:[
  {id:'variant-a',name:'Divisão A',meals:[{id:'meal-a',time:'20:00',items:'1 porção de proteína\n1 porção de gordura'},{id:'meal-early',time:'08:00',items:'1 porção de fruta'}]},
  {id:'variant-b',name:'Divisão B',meals:[{id:'meal-b',items:'1 porção de fruta'}]}
]};
const docs=[{studentUid:'student-a',dietId:'diet-a',variantId:'variant-a',mealId:'meal-a',lineKey:'prot_1_0',recordType:'food_choice',foodId:'chicken',selections:[{foodId:'chicken',portions:1}]}];
let holdRead=null,readError=null,lookupCount=0,override=null;
const context={console:{warn(){}},Intl,Map,Set,Promise,Number,String,Array,Math,
  auth:{currentUser:{uid:'trainer-a'}},AUTH_STATE_REVISION:1,
  CURRENT_USER:{uid:'trainer-a',role:'trainer'},MODE:'cloud',VIEW_STUDENT:{uid:'student-a',name:'Bianca'},
  DIET_CONTEXT:{targetUid:'student-a',trainer:true},MEAL_CTX:{targetUid:'student-a',listId:'ts-diet-meals-list'},CURRENT_DIET_ID:'diet-a',
  currentDiet:()=>plan,FOOD_OPTIONS:{categories:[],misc:[]},
  cloudGet:async reference=>reference.get(),openDietDetail:async()=>true,renderMealsList(){},
  document:{readyState:'complete',getElementById:id=>id==='trainer-food-choice-review'?host:id==='screen-ts-diet-detail'?screen:null,addEventListener(name,handler){const group=listeners.get(name)||[];group.push(handler);listeners.set(name,group);}},
  window:{addEventListener(name,handler){listeners.set(name,handler);}},
  db:{collection(name){
    if(name==='foodOptions')return{doc(id){assert.equal(id,'main');return{async get(options){assert.equal(options.source,'server');lookupCount++;return{exists:true,data:()=>({categories:[{id:'prot',items:[{id:'chicken',name:'Frango grelhado'}]}]})};}};}};
    assert.equal(name,'mealCompletions');
    const filters=[];
    return{
      where(field,op,value){assert.equal(op,'==');filters.push([field,value]);return this;},
      limit(value){this.limitValue=value;return this;},
      async get(options){
        queries.push({filters:[...filters],limit:this.limitValue,source:options?.source});
        if(holdRead)await holdRead;
        if(readError)throw readError;
        if(override)return override;
        return{docs:docs.map(data=>({data:()=>data}))};
      }
    };
  }}
};
context.window.window=context.window;
vm.createContext(context);vm.runInContext(source,context);

const api=context.window.TeamBullsTrainerFoodChoiceReview;
assert.equal(api.version,'10.10.74-trainerfood3');
assert.equal(await api.refresh(true),false,'The panel must not read while the student detail screen is closed.');
assert.equal(queries.length,0);
activeScreen.value=true;
assert.equal(await context.openDietDetail('diet-a',true),true,'Opening a trainer diet must load the read-only choice panel.');
assert.equal(queries.length,1);
assert.match(results.innerHTML,/Divisão A · Refeição 2[\s\S]+Frango grelhado · 1 porção/);
assert.match(results.innerHTML,/Divisão B/);
assert.match(results.innerHTML,/Ainda sem escolha registrada/);
assert.deepEqual(queries[0].filters,[['studentUid','student-a'],['recordType','food_choice'],['dietId','diet-a']]);
assert.equal(queries[0].limit,500);
assert.equal(queries[0].source,'server');
assert.equal(lookupCount,1,'A late catalog must resolve names using a read-only server request.');

readError=Object.assign(new Error(),{code:'permission-denied'});
assert.equal(await api.refresh(true),false);
assert.match(status.textContent,/Sem permissão/);
assert.equal(results.innerHTML,'','A revoked permission must clear previously shown choices.');
readError=null;

context.CURRENT_USER={uid:'student-a',role:'student'};
assert.equal(await api.refresh(true),false);
assert.equal(queries.length,2,'A student session must never query trainer review data.');
context.CURRENT_USER={uid:'trainer-a',role:'trainer'};
context.DIET_CONTEXT.targetUid='someone-else';
assert.equal(await api.refresh(true),false);
assert.equal(queries.length,2,'A trainer must never query an unselected student scope.');
context.DIET_CONTEXT.targetUid='student-a';
let releaseRead;
holdRead=new Promise(resolve=>{releaseRead=resolve;});
const pending=api.refresh(true);
await Promise.resolve();
assert.equal(queries.length,3);
context.CURRENT_USER={uid:'trainer-b',role:'trainer'};
releaseRead();
assert.equal(await pending,false);
assert.equal(results.innerHTML,'','The previous account response cannot render for the next trainer.');

context.CURRENT_USER={uid:'trainer-a',role:'trainer'};
holdRead=null;
assert(await api.refresh(true));
for(const flag of ['fromCache','hasPendingWrites']){
  for(const child of [false,true]){
    const metadata={[flag]:true};
    override=child?{docs:[{metadata,data:()=>({...docs[0],foodId:'other',selections:[]})}]}:{metadata,docs:[]};
    assert.equal(await api.refresh(true),false,'Uma consulta incompleta não confirma escolhas nem ausência de registros');
    assert.match(status.textContent,/últimas escolhas confirmadas/);
    assert.match(results.innerHTML,/Frango grelhado/);
  }
}
override=null;
for(const switchUid of [false,true]){
  holdRead=new Promise(resolve=>{releaseRead=resolve;});
  const request=api.refresh(true);
  await Promise.resolve();
  if(switchUid)context.auth.currentUser.uid='trainer-b';
  else context.AUTH_STATE_REVISION++;
  releaseRead();
  assert.equal(await request,false);
  assert.equal(results.innerHTML,'');
  if(switchUid)assert.equal(await api.refresh(true),false);
  context.auth.currentUser.uid='trainer-a';holdRead=null;
  assert(await api.refresh(true));
  assert.match(results.innerHTML,/Frango grelhado/);
}
for(const file of ['config_v10_7.js','sw.js','sw_47.js','update_v10_10_9.js'])assert.ok(fs.readFileSync(file,'utf8').includes('trainer-food-choice-review-v10_10_74.js?v=10.10.74-trainerfood3'),file);
assert.ok(fs.readFileSync('index.html','utf8').includes('id="trainer-food-choice-review"'));

console.log('APROVADO — escolhas do treinador: consulta confirmada, isolamento por aluno/dieta, leitura das divisões e bloqueio fora do contexto autorizado.');
