import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source=fs.readFileSync('modules/trainer-food-choice-review-v10_10_74.js','utf8');
const host={innerHTML:''},activeScreen={value:false},screen={classList:{contains:()=>activeScreen.value}},listeners=new Map(),queries=[];
const plan={id:'diet-a',variants:[
  {id:'variant-a',name:'Divisão A',meals:[{id:'meal-a',items:'1 porção de proteína\n1 porção de gordura'}]},
  {id:'variant-b',name:'Divisão B',meals:[{id:'meal-b',items:'1 porção de fruta'}]}
]};
const docs=[{studentUid:'student-a',dietId:'diet-a',variantId:'variant-a',mealId:'meal-a',lineKey:'prot_1_0',recordType:'food_choice',foodId:'chicken',selections:[{foodId:'chicken',portions:1}]}];
const context={console:{warn(){}},Intl,Map,Set,Promise,Number,String,Array,Math,
  CURRENT_USER:{uid:'trainer-a',role:'trainer'},MODE:'cloud',VIEW_STUDENT:{uid:'student-a',name:'Bianca'},
  DIET_CONTEXT:{targetUid:'student-a',trainer:true},MEAL_CTX:{targetUid:'student-a',listId:'ts-diet-meals-list'},CURRENT_DIET_ID:'diet-a',
  currentDiet:()=>plan,FOOD_OPTIONS:{categories:[{id:'prot',items:[{id:'chicken',name:'Frango grelhado'}]}],misc:[]},
  cloudGet:async reference=>reference.get(),openDietDetail:async()=>true,renderMealsList(){},
  document:{readyState:'complete',getElementById:id=>id==='trainer-food-choice-review'?host:id==='screen-ts-diet-detail'?screen:null,addEventListener(name,handler){const group=listeners.get(name)||[];group.push(handler);listeners.set(name,group);}},
  window:{addEventListener(){},dispatchEvent(){},},
  db:{collection(name){assert.equal(name,'mealCompletions');const filters=[];const query={where(field,op,value){assert.equal(op,'==');filters.push([field,value]);return this;},limit(value){query.limitValue=value;return this;},async get(options){queries.push({filters:[...filters],limit:query.limitValue,source:options?.source});return{docs:docs.map(data=>({data:()=>data}))};}};return query;}}
};
context.window.window=context.window;
vm.createContext(context);vm.runInContext(source,context);

const api=context.window.TeamBullsTrainerFoodChoiceReview;
assert.equal(api.version,'10.10.74-trainerfood1');
assert.equal(await api.refresh(true),false,'The panel must not read while the student detail screen is closed.');
assert.equal(queries.length,0);
activeScreen.value=true;
assert.equal(await context.openDietDetail('diet-a',true),true,'Opening a trainer diet must load the read-only choice panel.');
assert.equal(queries.length,1);
assert.ok(host.innerHTML.includes('Divisão A'));
assert.ok(host.innerHTML.includes('Divisão B'));
assert.ok(host.innerHTML.includes('Frango grelhado · 1 porção'));
assert.ok(host.innerHTML.includes('Ainda sem escolha registrada'));
assert.deepEqual(queries[0].filters,[['studentUid','student-a'],['recordType','food_choice'],['dietId','diet-a']]);
assert.equal(queries[0].limit,500);
assert.equal(queries[0].source,'server');

context.CURRENT_USER={uid:'student-a',role:'student'};
assert.equal(await api.refresh(true),false);
assert.equal(queries.length,1,'A student session must never query trainer review data.');
context.CURRENT_USER={uid:'trainer-a',role:'trainer'};
context.DIET_CONTEXT.targetUid='someone-else';
assert.equal(await api.refresh(true),false);
assert.equal(queries.length,1,'A trainer must never query an unselected student scope.');

for(const file of ['config_v10_7.js','sw.js','sw_47.js','update_v10_10_9.js'])assert.ok(fs.readFileSync(file,'utf8').includes('trainer-food-choice-review-v10_10_74.js?v=10.10.74-trainerfood1'),file);
assert.ok(fs.readFileSync('index.html','utf8').includes('id="trainer-food-choice-review"'));

console.log('APROVADO — escolhas do treinador: consulta confirmada, isolamento por aluno/dieta, leitura das divisões e bloqueio fora do contexto autorizado.');
