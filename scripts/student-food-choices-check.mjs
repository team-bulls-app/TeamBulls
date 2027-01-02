import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const core=fs.readFileSync('app_v10_10_9_core.js','utf8');
const source=fs.readFileSync('modules/student-food-choices-v10_10_64.js','utf8');
const portionSource=fs.readFileSync('modules/diet-portion-presets-v10_10_9.js','utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const settle=async()=>{for(let i=0;i<40;i++)await new Promise(resolve=>setImmediate(resolve));};
const denied=()=>Object.assign(new Error('Permission denied'),{code:'permission-denied'});

// Execute the real catalog, rendering and feature in independent JS contexts.
// Reusing only the storage/server demonstrates closing and reopening the app.
export function foodApp(options={}){
  const local=options.local||new Map(),remote=options.remote||new Map(),listeners=new Map(),writes=[];
  const meal={id:'meal-a',time:'12:00',items:'2 Porção de Proteína\n1,5 porções de carboidratos\n120g Vegetais\nÁgua <livre>'};
  const variant={id:'variant-a',meals:[meal]},plan={id:'diet-a',variants:[variant]};
  const list={innerHTML:''},empty={style:{}},toasts=[];
  const listen=(name,fn)=>{const list=listeners.get(name)||[];list.push(fn);listeners.set(name,list);};
  const context={console:{warn(){}},Intl,TextEncoder,Uint8Array,crypto:webcrypto,Map,Set,Promise,setTimeout:(fn,ms)=>setTimeout(fn,options.shortTimeout&&ms===10000?5:ms),clearTimeout,
    CURRENT_USER:{uid:'student-a',role:'student'},auth:{currentUser:{uid:'student-a'}},MODE:options.offline?'local':'cloud',navigator:{onLine:!options.offline},
    DIET_CONTEXT:{targetUid:'student-a',trainer:false,local:!!options.offline},MEAL_CTX:{targetUid:'student-a',listId:'diet-meals-list',emptyId:'diet-meals-empty',canEditContent:false,canToggleDone:true},
    MEAL_PLAN_CACHE:{meals:[meal]},MEAL_COMPLETIONS_TODAY:new Set(),currentDiet:()=>plan,currentDietVariant:()=>variant,
    localStorage:{getItem:key=>local.get(key)||null,removeItem:key=>local.delete(key),setItem(key,value){if(options.storageFailure)throw new Error('Quota exceeded');local.set(key,value);}},
    document:{readyState:'complete',head:{appendChild(){}},getElementById:id=>id==='diet-meals-list'?list:id==='diet-meals-empty'?empty:null,createElement:()=>({}),addEventListener:listen},
    showToast:(message,error)=>toasts.push({message,error}),today:()=>options.date||'2026-10-08',uid:()=>webcrypto.randomUUID(),FOOD_CATALOG_VERSION:2,
    cloudGet:reference=>reference.get(),loadFoodOptions:async()=>context.FOOD_OPTIONS,
    esc:value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),jsArg:JSON.stringify,
    isMealDoneToday:entry=>context.MEAL_COMPLETIONS_TODAY.has(entry.id),toggleMealDone:()=>{},openDietDetail:async()=>{},
    firebase:options.firebase||{firestore:{FieldValue:{serverTimestamp:()=>({timestamp:true})}}}
  };
  const query=(name,filters=[])=>({where:(field,op,value)=>query(name,[...filters,[field,value]]),get:async()=>{
    if(options.readFailure)throw new Error('Unavailable');
    if(!filters.some(([field,value])=>field==='studentUid'&&value===context.auth.currentUser.uid))throw denied();
    const docs=[...remote].filter(([,value])=>filters.every(([field,expected])=>value[field]===expected)).map(([id,value])=>({id,data:()=>clone(value)}));
    if(options.readGate)await options.readGate;
    return{docs};
  },doc:id=>({
    get:async()=>{const value=remote.get(id);if(!value||value.studentUid!==context.auth.currentUser.uid)throw denied();return{exists:true,data:()=>clone(value)};},
    set:async value=>{
      if(options.gate)await options.gate;
      const old=remote.get(id);if(options.writeFailure||value.studentUid!==context.auth.currentUser.uid||(old&&['studentUid','mealId','date'].some(field=>old[field]!==value[field])))throw denied();
      writes.push({id,value:clone(value)});remote.set(id,clone(value));
    },
    update:async value=>{const old=remote.get(id);if(!old||old.studentUid!==context.auth.currentUser.uid||options.writeFailure)throw denied();writes.push({id,value:clone(value)});remote.set(id,{...old,...clone(value)});}
  })});
  context.db=options.db||{collection:name=>{assert.equal(name,'mealCompletions');return query(name);}};
  context.window={addEventListener:listen};context.window.window=context.window;
  vm.createContext(context);
  vm.runInContext(core.slice(core.indexOf('function normalizedName('),core.indexOf('function sessionFingerprint(')),context);
  vm.runInContext(core.slice(core.indexOf('function defaultFoodOptions('),core.indexOf('const DEFAULT_EXERCISE_VIDEO_URLS=')),context);
  context.FOOD_OPTIONS=context.defaultFoodOptions();
  vm.runInContext(core.slice(core.indexOf('function renderMealsList('),core.indexOf('function openAddMealModal(')),context);
  vm.runInContext(source,context);
  const api=context.window.TeamBullsStudentFoodChoices;
  const ctx=(row=0,extra={})=>({studentUid:context.CURRENT_USER.uid,dietId:plan.id,variantId:variant.id,mealId:meal.id,lineKey:api.rows(meal).filter(item=>item.lineKey)[row].lineKey,...extra});
  const protein=()=>api.foods(api.rows(meal)[0]),chicken=()=>protein().find(item=>/frango/i.test(item.name)),fish=()=>protein().find(item=>/til.pia/i.test(item.name));
  const ready=async()=>{await api.refresh();await settle();};
  const emit=(name,event)=>{for(const fn of listeners.get(name)||[])fn(event);};
  return{api,context,meal,plan,variant,local,remote,list,writes,toasts,ctx,chicken,fish,ready,emit};
}

export async function checkFoodChoices(){
  // The active override must reject stale trainer opens before changing the student's meal context.
  const scope=vm.createContext({
    MODE:'cloud',CURRENT_USER:{uid:'student-a',role:'student'},auth:{currentUser:{uid:'student-a'}},AUTH_STATE_REVISION:1,
    DIET_CONTEXT:{targetUid:'student-a',trainer:false,local:false},VIEW_STUDENT:null,
    MEAL_CTX:{listId:'diet-meals-list',canEditContent:false,canToggleDone:true},
    DIET_DOCUMENT:{plans:[{id:'diet-a',variants:[{id:'variant-a'}]}]},CURRENT_DIET_ID:'diet-a',CURRENT_DIET_VARIANT_ID:'variant-a',
    normalizeDietDocument:value=>value,beginAsyncNavigation:()=>1,isNavigationCurrent:()=>true
  });
  const portion=(from,to)=>core.slice(core.indexOf(from),core.indexOf(to,core.indexOf(from)));
  vm.runInContext([
    portion('function dietCanEdit(','function cacheOwnDietDocument('),
    portion('function v104ActivateVariantMeals(','renderDietList=function('),
    'let openDietDetail;',portion('openDietDetail=async function(id,trainerMode=false){','openAddDietModal=function('),
    'globalThis.openDiet=openDietDetail;'
  ].join('\n'),scope);
  assert.equal(await scope.openDiet('diet-a',true),false);
  assert.equal(scope.selectDietVariant('variant-b',true),false);
  assert.equal(scope.v104ActivateVariantMeals(true),false);
  assert.equal(scope.CURRENT_DIET_VARIANT_ID,'variant-a');
  assert.equal(scope.MEAL_CTX.canEditContent,false);
  assert.equal(scope.MEAL_CTX.canToggleDone,true);
  scope.MODE='local';scope.DIET_CONTEXT.targetUid=null;
  assert.equal(scope.dietViewAllowed(false),true);
  scope.CURRENT_USER=null;scope.DIET_CONTEXT.local=true;
  assert.equal(scope.dietViewAllowed(false),true);
  assert.equal(scope.dietViewAllowed(true),false);
  scope.MODE='cloud';scope.CURRENT_USER={uid:'coach',role:'trainer'};scope.auth.currentUser.uid='coach';
  scope.VIEW_STUDENT={uid:'student-a'};scope.DIET_CONTEXT={targetUid:'student-a',trainer:true,local:false};
  assert.equal(scope.dietViewAllowed(true),true);
  let completeRead;scope.fetchCompletionsToday=()=>new Promise(resolve=>{completeRead=resolve;});
  const pendingOpen=scope.openDiet('diet-a',true);
  scope.VIEW_STUDENT={uid:'student-b'};completeRead(new Set());
  assert.equal(await pendingOpen,false);
  assert.equal(scope.MEAL_CTX.canEditContent,false);
  const a=foodApp();await a.ready();
  vm.runInContext(portionSource,a.context);
  const presets=a.context.window.TeamBullsDietPortions.presets.filter(item=>['carbo','proteina','gordura','fruta'].includes(item.group));
  assert.ok(presets.length>10);for(const item of presets)assert.ok(a.api.parse(item.label),item.label);
  assert.equal(a.api.parse('2 porções de proteína').count,2);
  assert.equal(a.api.parse('0,5 PORÇÃO DE GORDURA').count,.5);
  for(const text of ['0 porções de proteína','-1 porção de proteína','101 porções de proteína','100g Frango','2 porções de proteína e gordura','120g Vegetais','100ml creme de milho'])assert.equal(a.api.parse(text),null,text);
  assert.equal(a.chicken().quantity,'100 g');assert.equal(a.fish().quantity,'120 g');
  assert.equal(a.api.scale('2 fatias',1.5),'3 fatias');assert.equal(a.api.scale('50g (1 unidade)',2),'100 g (2 unidades)');
  assert.equal(a.api.scale('1 colher de sopa',.5),'0,5 colher de sopa');assert.equal(a.api.scale('200ml',1.5),'300 ml');assert.equal(a.api.scale('a gosto',2),null);
  assert.ok(a.api.foods({group:'fruit',count:1}).some(item=>item.name==='Banana'));
  const duplicated=a.api.rows({items:'2 porções de proteína\n\n2 Porção de Proteína'});assert.notEqual(duplicated[0].lineKey,duplicated[1].lineKey);
  assert.ok(a.list.innerHTML.includes('120g Vegetais'));assert.ok(a.list.innerHTML.includes('Água &lt;livre&gt;'));
  assert.ok(a.list.innerHTML.includes('data-tb-food-save'));assert.ok(a.list.innerHTML.includes('toggleMealDone'));
  await assert.rejects(a.api.save(a.ctx(),a.api.foods({group:'carb',count:2})[0].id),/categoria/);
  assert.equal(a.writes.length,0);
  assert.equal(await a.api.save(a.ctx(),a.chicken().id),true);assert.equal(a.remote.size,1);
  assert.ok(a.list.innerHTML.includes('100 g'));assert.equal(a.context.MEAL_COMPLETIONS_TODAY.size,0);
  const b=foodApp({local:a.local,remote:a.remote,date:'2026-10-09'});await b.ready();assert.ok(b.list.innerHTML.includes('100 g'));
  await b.api.save(b.ctx(),b.fish().id);assert.ok(b.list.innerHTML.includes('120 g'));
  assert.equal([...b.remote.values()][0].date,'2026-10-08');
  assert.equal([...b.remote.values()][0].foodId,b.fish().id);
  const [tabKey,tabValue]=[...b.local][0],tabRecords=JSON.parse(tabValue),tabEntry=Object.keys(tabRecords.records)[0];
  tabRecords.records[tabEntry]={...tabRecords.records[tabEntry],foodId:b.chicken().id,mutationId:'another-tab',pending:false};b.local.set(tabKey,JSON.stringify(tabRecords));b.emit('storage',{key:tabKey});assert.ok(b.list.innerHTML.includes('100 g'));

  // A different meal, division, plan or account never inherits that selection.
  b.meal.id='meal-b';b.context.renderMealsList();assert.ok(!b.list.innerHTML.includes('120 g</div>'));
  b.meal.id='meal-a';b.variant.id='variant-b';b.context.renderMealsList();assert.ok(!b.list.innerHTML.includes('120 g</div>'));
  b.variant.id='variant-a';b.plan.id='diet-b';await b.api.refresh();assert.ok(!b.list.innerHTML.includes('120 g</div>'));
  b.plan.id='diet-a';b.context.CURRENT_USER={uid:'student-b',role:'student'};b.context.auth.currentUser.uid='student-b';b.context.DIET_CONTEXT.targetUid='student-b';b.context.MEAL_CTX.targetUid='student-b';await b.api.refresh();assert.ok(!b.list.innerHTML.includes('120 g</div>'));
  b.context.CURRENT_USER.role='trainer';assert.equal(b.api.items(b.meal),null);

  const offline=foodApp({offline:true});await offline.ready();await offline.api.save(offline.ctx(),offline.chicken().id);assert.equal(offline.writes.length,0);
  assert.ok(JSON.parse([...offline.local.values()][0]).records[JSON.stringify(Object.values(offline.ctx()))].pending);
  const reopened=foodApp({local:offline.local,remote:offline.remote});await reopened.ready();assert.equal(reopened.remote.size,1);assert.ok(reopened.list.innerHTML.includes('100 g'));
  assert.ok(Object.values(JSON.parse([...reopened.local.values()][0]).records).every(entry=>!entry.pending));

  const failed=foodApp({writeFailure:true});await failed.ready();await failed.api.save(failed.ctx(),failed.chicken().id);assert.equal(failed.remote.size,0);
  assert.ok(failed.list.innerHTML.includes('Não foi possível sincronizar'));assert.ok(failed.list.innerHTML.includes('Sincronizar'));
  const recovered=foodApp({local:failed.local,remote:failed.remote});await recovered.ready();assert.equal(recovered.remote.size,1);
  const fullOffline=foodApp({storageFailure:true,offline:true});await fullOffline.ready();await assert.rejects(fullOffline.api.save(fullOffline.ctx(),fullOffline.chicken().id),/não há conexão segura/);assert.equal(fullOffline.writes.length,0);
  const full=foodApp({storageFailure:true});await full.ready();assert.equal(await full.api.save(full.ctx(),full.chicken().id),true);assert.equal(full.remote.size,1);assert.equal(full.writes.length,1);assert.ok(full.toasts.some(item=>item.message.includes('não conseguiu manter uma cópia offline')));
  const fullFailure=foodApp({storageFailure:true,writeFailure:true});await fullFailure.ready();await assert.rejects(fullFailure.api.save(fullFailure.ctx(),fullFailure.chicken().id),/não foi possível confirmar/);assert.equal(fullFailure.remote.size,0);
  let releaseFull;const fullGate=new Promise(resolve=>{releaseFull=resolve;});const concurrent=foodApp({storageFailure:true,gate:fullGate});await concurrent.ready();
  const firstSave=concurrent.api.save(concurrent.ctx(),concurrent.chicken().id);await settle();
  assert.equal(await concurrent.api.save(concurrent.ctx(),concurrent.fish().id),false,'A second selection must not race the in-flight fallback write.');
  releaseFull();assert.equal(await firstSave,true);assert.equal(concurrent.writes.length,1);assert.equal([...concurrent.remote.values()][0].foodId,concurrent.chicken().id);
  const olderBrowser=foodApp();await olderBrowser.ready();olderBrowser.context.crypto={subtle:webcrypto.subtle};await olderBrowser.api.save(olderBrowser.ctx(),olderBrowser.chicken().id);assert.equal(olderBrowser.remote.size,1);

  // A fresh device with a failed read reconciles an existing immutable date.
  const race=foodApp({remote:a.remote,readFailure:true,date:'2026-10-10'});await race.ready();await race.api.save(race.ctx(),race.chicken().id);
  assert.equal([...race.remote.values()][0].date,'2026-10-08');assert.equal(race.writes.length,1);

  const failedReadOptions={local:new Map(a.local),remote:new Map(a.remote),readFailure:true},unverified=foodApp(failedReadOptions);await unverified.api.refresh(true);
  assert.ok(unverified.api.status().loadError,'A failed online read must be visible to the diet screen.');
  assert.ok(unverified.list.innerHTML.includes('Não foi possível confirmar seus alimentos salvos.'),'The student must see a retry banner for an unconfirmed server read.');
  assert.ok(unverified.list.innerHTML.includes('100 g'),'A failed read must keep the last locally saved choice visible after reopening.');
  assert.match(unverified.list.innerHTML,/disabled/,'Food changes must stay blocked until saved choices are confirmed.');
  failedReadOptions.readFailure=false;assert.equal(await unverified.api.refresh(true),true);
  assert.equal(unverified.api.status().loadError,'');assert.ok(unverified.list.innerHTML.includes('100 g'),'A successful retry must restore the server choice.');
  // A refresh failure after a successful load keeps the known choices editable.
  failedReadOptions.readFailure=true;assert.equal(await unverified.api.refresh(true),false);
  assert.equal(unverified.api.status().loaded,true);
  assert.match(unverified.api.status().loadError,/dados já carregados/);
  assert.doesNotMatch(unverified.list.innerHTML,/<select data-tb-food-select[^>]*disabled/);
  unverified.context.navigator.onLine=false;
  assert.equal(await unverified.api.save(unverified.ctx(),unverified.fish().id),true);
  assert.equal(unverified.api.diagnostics().pending,1);
  assert.ok(unverified.list.innerHTML.includes('120 g'));
  failedReadOptions.readFailure=false;unverified.context.navigator.onLine=true;
  assert.equal(await unverified.api.refresh(true),true);await settle();
  assert.equal(unverified.api.diagnostics().pending,0);
  assert.equal(unverified.api.status().loadError,'');
  assert.ok(unverified.list.innerHTML.includes('120 g'));
  const catalogFailed=foodApp({remote:a.remote});catalogFailed.context.FOOD_OPTIONS_LOAD_ERROR='catalogue unavailable';
  await catalogFailed.api.refresh(true);assert.ok(catalogFailed.api.status().loadError,'A cached catalog must not be mistaken for a server-confirmed catalog.');

  let release;const gate=new Promise(resolve=>{release=resolve;});
  const late=foodApp({gate,shortTimeout:true});await late.ready();await late.api.save(late.ctx(),late.chicken().id);
  assert.equal(late.remote.size,0);assert.ok(late.list.innerHTML.includes('Sincronizando'));
  assert.equal(await late.api.save(late.ctx(),late.fish().id),false);
  const [storageKey,stored]=[...late.local][0],records=JSON.parse(stored),key=Object.keys(records.records)[0];
  records.records[key]={...records.records[key],foodId:late.fish().id,mutationId:'newer-intent'};late.local.set(storageKey,JSON.stringify(records));
  release();await settle();assert.equal(JSON.parse(late.local.get(storageKey)).records[key].mutationId,'newer-intent');assert.equal(JSON.parse(late.local.get(storageKey)).records[key].pending,true);
  await late.api.flush();assert.equal([...late.remote.values()][0].foodId,late.fish().id);
  late.meal.items='3 porções de proteína';late.context.renderMealsList();assert.ok(!late.list.innerHTML.includes('180 g</div>'));
  let finishRead;const readOptions={},stale=foodApp(readOptions);await stale.ready();await stale.api.save(stale.ctx(),stale.chicken().id);
  readOptions.readGate=new Promise(resolve=>{finishRead=resolve;});const refresh=stale.api.refresh(true);await settle();await stale.api.save(stale.ctx(),stale.fish().id);finishRead();await refresh;
  assert.ok(stale.list.innerHTML.includes('120 g'));assert.equal([...stale.remote.values()][0].foodId,stale.fish().id);

  // Exercise the actual delegated change/click callbacks, including retry.
  const buttons=foodApp({offline:true});await buttons.ready();const ctx=buttons.ctx(),select={value:buttons.chicken().id},button={disabled:true,textContent:''},quantity={textContent:''},status={textContent:''};
  const node={dataset:{tbFoodRow:JSON.stringify(Object.values(ctx))},querySelector:selector=>selector.includes('quantity')?quantity:selector.includes('status')?status:selector.includes('select')?select:button};
  select.closest=selector=>selector.includes('select')?select:selector.includes('row')?node:null;button.closest=selector=>selector.includes('save')?button:selector.includes('row')?node:null;
  buttons.emit('change',{target:select});assert.equal(quantity.textContent,'100 g');assert.equal(button.disabled,false);
  buttons.emit('click',{target:button,preventDefault(){}});await settle();assert.ok(buttons.list.innerHTML.includes('100 g'));
  const old=buttons.chicken().amount;buttons.context.FOOD_OPTIONS.categories.find(item=>item.id==='prot').items.find(item=>item.id===buttons.chicken().id).amount='65g';buttons.context.renderMealsList();assert.ok(buttons.list.innerHTML.includes('130 g'));
  assert.equal(old.replace(/\s/g,''),'50g');

  // Saved rows stay compact while changing, cancelling and confirming a food.
  const compact=foodApp();await compact.ready();await compact.api.save(compact.ctx(),compact.chicken().id);
  const first=()=>compact.api.items(compact.meal).match(/<li[^>]*data-tb-food-row[^>]*>[\s\S]*?<\/li>/)[0];
  assert.ok(first().includes('tb-food-choice-compact'));assert.ok(first().includes('data-tb-food-select'));assert.ok(first().includes('100 g</span>'));
  for(const duplicate of ['Guardar escolha','Quantidade para','Escolha guardada para todos os dias'])assert.ok(!first().includes(duplicate));
  const compactSelect={value:compact.fish().id},compactSave={disabled:false},cancel={disabled:false},compactNode={dataset:{tbFoodRow:JSON.stringify(Object.values(compact.ctx())),tbFoodCompact:'1'},querySelector:selector=>selector.includes('select')?compactSelect:null};
  compactSelect.closest=selector=>selector.includes('select')?compactSelect:selector.includes('row')?compactNode:null;
  compactSave.closest=selector=>selector.includes('save')?compactSave:selector.includes('row')?compactNode:null;
  cancel.closest=selector=>selector.includes('cancel')?cancel:selector.includes('row')?compactNode:null;
  compact.emit('change',{target:compactSelect});assert.ok(first().includes('120 g</span>'));assert.ok(first().includes('>Guardar</button>'));assert.equal(compact.writes.length,1);
  compact.context.renderMealsList();assert.ok(first().includes('120 g</span>'));
  compact.emit('click',{target:cancel,preventDefault(){}});assert.ok(first().includes('100 g</span>'));assert.ok(!first().includes('>Guardar</button>'));assert.equal(compact.writes.length,1);
  compact.emit('change',{target:compactSelect});compact.emit('click',{target:compactSave,preventDefault(){}});
  // A gravação usa Web Crypto assíncrono. Aguarde o resultado, inclusive em máquinas ocupadas.
  const deadline=Date.now()+2500;
  while([...compact.remote.values()][0]?.foodId!==compact.fish().id&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
  await settle();
  assert.ok(first().includes('120 g</span>'));assert.ok(!first().includes('>Guardar</button>'));assert.equal([...compact.remote.values()][0].foodId,compact.fish().id);

  // Choice records cannot become completion marks or inflate adherence.
  const completionContext={CURRENT_USER:{role:'student',uid:'student-a'},ownMealCompletionCache:new Map(),db:{collection:()=>({where(){return this;},get:async()=>({docs:[{data:()=>({mealId:'choice',recordType:'food_choice'})},{data:()=>({mealId:'done'})}]})})},cloudGet:ref=>ref.get(),today:()=> '2026-10-08',Set,console};
  vm.runInNewContext(core.slice(core.indexOf('async function fetchCompletionsToday('),core.indexOf('function isMealDoneToday(')),completionContext);
  assert.deepEqual([...await completionContext.fetchCompletionsToday('student-a')],['done']);
  assert.ok(fs.readFileSync('modules/v107-operations.js','utf8').includes("filter(item=>item.recordType!=='food_choice')"));
  const src='student-food-choices-v10_10_64.js?v=10.10.64-foodchoices19';
  for(const file of ['config_v10_7.js','sw.js','sw_47.js','update_v10_10_9.js'])assert.ok(fs.readFileSync(file,'utf8').includes(src),file);
  assert.ok(!source.includes('setInterval('));assert.ok(!source.includes("collection('mealPlans')"));
  console.log('APROVADO — escolhas por porção: tabela real, botões, quantidades, reabertura, offline, erro, confirmação tardia, isolamento e conclusão independente.');
}

export async function checkMixedFoodChoices(){
  const app=foodApp(),mixedCtx=app.ctx(0,{lineKey:'misc'});
  const {api,context,meal,list}=app;
  const food=(name)=>api.foods({mixed:true}).find(item=>item.name.startsWith(name));
  assert.equal(api.foods({mixed:true}).length,context.FOOD_OPTIONS.misc.length,'Every existing catalog note must be recognized');
  const milk=food('Leite desnatado'),salmon=food('Salmão'),powder=food('Leite em pó');
  assert.deepEqual(clone(milk.macros),{prot:500,carb:500});
  assert.deepEqual(clone(salmon.macros),{prot:1000,gord:1000});
  context.FOOD_OPTIONS.misc.push(
    {id:'custom',name:'Alimento do treinador',note:'Equivale a 1/2 porção de proteína + 0,25 porção de carboidrato.'},
    {id:'ambiguous',name:'Composição desconhecida',note:'Subtrair 1 porção de proteína e ajustar a gordura.'}
  );
  assert.deepEqual(clone(food('Alimento do treinador').macros),{prot:500,carb:250});
  assert.equal(food('Composição desconhecida'),undefined);
  await app.ready();
  assert.match(list.innerHTML,new RegExp('value="'+salmon.id+'" [^>]*disabled[^>]*>[^<]*falta gordura'));
  await assert.rejects(api.save(mixedCtx,[{foodId:salmon.id,portions:1}]),/todos os macros/);
  await assert.rejects(api.save(mixedCtx,[{foodId:milk.id,portions:2},{foodId:powder.id,portions:2}]),/todos os macros/);
  assert.equal(app.writes.length,0,'Missing or insufficient macro must block saving');

  const protein=app.ctx(0),carbs=app.ctx(1);
  const rice=api.foods({group:'carb',count:1}).find(item=>/^arroz/i.test(item.name));
  const chicken=app.chicken(),fish=app.fish();
  await api.save(protein,[{foodId:chicken.id,portions:1},{foodId:fish.id,portions:1}]);
  await api.save(carbs,rice.id);
  const originalPrescription=meal.items;
  assert.equal(await api.save(mixedCtx,[{foodId:milk.id,portions:1}]),true);
  assert.match(list.innerHTML,/restam 1,5/);
  assert.match(list.innerHTML,/37,5 g \+ 45 g/);
  assert.match(list.innerHTML,/250 ml/);
  assert.match(list.innerHTML,/Desconto em porções: 0,5 de proteína · 0,5 de carboidrato/);
  assert.equal(meal.items,originalPrescription);
  assert.equal(context.MEAL_COMPLETIONS_TODAY.size,0);
  const record=()=>[...app.remote.values()].find(item=>item.lineKey==='misc');
  assert.deepEqual(record().selections,[{foodId:milk.id,portions:1}]);
  assert.equal(await api.save(carbs,[{foodId:rice.id,portions:1}]),true,'Regular choice must use the available amount');
  await assert.rejects(api.save(carbs,[{foodId:rice.id,portions:1.5}]),/exatamente 1/);
  const reopened=foodApp({remote:app.remote});await reopened.ready();
  assert.match(reopened.list.innerHTML,/37,5 g \+ 45 g/,'A second device must see the same remaining quantities');
  await api.save(mixedCtx,[]);
  assert.deepEqual(record().selections,[]);
  assert.match(list.innerHTML,/50 g \+ 60 g/,'Removing the mixed food restores the existing selections');
  assert.doesNotMatch(list.innerHTML,/restam 1,5/);
  await reopened.api.refresh(true);
  assert.match(reopened.list.innerHTML,/50 g \+ 60 g/);

  const capped=foodApp({offline:true});capped.meal.items='0,25 porção de carboidrato\n1 porção de proteína';await capped.ready();
  const ctx=capped.ctx(0,{lineKey:'misc'}),milkId=milk.id;
  const select={value:milkId},button={disabled:true,textContent:''},quantity={textContent:''};
  const node={dataset:{tbFoodRow:JSON.stringify(Object.values(ctx))},querySelector:selector=>selector.includes('quantity')?quantity:selector.includes('save')?button:null};
  select.closest=selector=>selector.includes('select')?select:selector.includes('row')?node:null;
  button.closest=selector=>selector.includes('save')?button:selector.includes('row')?node:null;
  capped.emit('change',{target:select});
  assert.equal(quantity.textContent,'125 ml','Selecting the food caps its amount at the limiting macro');
  assert.equal(button.disabled,false);
  capped.emit('click',{target:button,preventDefault(){}});await settle();
  assert.match(capped.list.innerHTML,/carboidrato · coberta pelos alimentos diversos/);
  assert.match(capped.list.innerHTML,/proteína · restam 0,75/);
  capped.meal.items='1 porção de proteína';capped.context.renderMealsList();
  assert.match(capped.list.innerHTML,/descontos foram suspensos/,'Changing the prescription invalidates an incompatible prior choice');
  assert.doesNotMatch(capped.list.innerHTML,/restam/);
  const recovered=foodApp({local:capped.local,remote:capped.remote});
  recovered.meal.items='0,25 porção de carboidrato\n1 porção de proteína';await recovered.ready();
  assert.equal([...recovered.remote.values()][0].selections[0].portions,.5,'The offline mixed selection syncs on reopening');
  console.log('APROVADO — alimentos diversos: equivalências legadas, macros obrigatórios, saldo conjunto, ajuste automático, remoção, reabertura e sincronização offline.');
}

async function checkPortionBalance(){
  const app=foodApp({offline:true});
  app.meal.items='1 porção de carboidrato\n1 porção de proteína';
  await app.ready();
  const foods=app.api.foods(app.api.rows(app.meal)[0]);
  const bread=foods.find(item=>item.name==='Pão Mandi'),potato=foods.find(item=>item.name==='Batata-doce');
  const key=JSON.stringify(Object.values(app.ctx())),draftKey='team_bulls_food_draft_v1_'+key;
  const values=()=>JSON.parse(app.local.get(draftKey)).values;
  const portions=()=>values().map(item=>item.portions);
  const distribution={},save={},add={};
  const node={dataset:{tbFoodRow:key},querySelector:selector=>({
    '[data-tb-food-distribution]':distribution,'[data-tb-food-save]':save,'[data-tb-food-add]':add
  })[selector]||null};
  const field={};
  const edit=(action,index,value)=>{
    const allocation={dataset:{tbFoodAllocation:String(index)},querySelector:()=>field};
    const target={value,dataset:{tbFoodRemove:String(index)},closest:selector=>{
      if(selector==='[data-tb-food-row]')return node;
      if(selector==='[data-tb-food-allocation]')return allocation;
      return selector==='[data-tb-food-'+action+']'?target:null;
    }};
    app.emit(['select','portions'].includes(action)?'input':'click',{target,preventDefault(){}});
  };
  edit('select',0,bread.id);edit('portions',0,'0,25');edit('add',0);
  assert.deepEqual(portions(),[.25,.75],'A nova linha reserva apenas o saldo disponível');
  edit('select',1,potato.id);edit('portions',1,'0.333');
  assert.match(distribution.textContent,/Saldo: 0,417/);assert.equal(save.disabled,true);
  const resumed=foodApp({offline:true,local:new Map(app.local)});resumed.meal.items=app.meal.items;await resumed.ready();
  assert.match(resumed.list.innerHTML,/Usar saldo de 0,417 no alimento 2 · Batata-doce/);
  assert.match(resumed.list.innerHTML,/46,62 g/);
  app.context.DIET_CONTEXT.trainer=true;edit('balance',0);app.context.DIET_CONTEXT.trainer=false;
  app.context.MEAL_CTX.targetUid='student-b';edit('balance',1);app.context.MEAL_CTX.targetUid='student-a';
  assert.deepEqual(portions(),[.25,.333],'Uma mudança de perfil ou de aluno invalida o toque');
  app.context.document.activeElement=field;
  edit('balance',1);edit('balance',1);
  assert.deepEqual(portions(),[.25,.75]);assert.equal(field.value,'0,75');
  assert.equal(save.disabled,false);assert.match(distribution.textContent,/0,25 de Pão Mandi \+ 0,75 de Batata-doce/);
  edit('portions',0,'0,251');assert.equal(save.disabled,true);assert.equal(add.disabled,true);
  assert.match(distribution.textContent,/Reduza 0,001/);
  edit('balance',0);edit('add',0);
  assert.deepEqual(portions(),[.251,.75],'Um toque atrasado não redistribui um excesso');
  edit('remove',1);assert.deepEqual(portions(),[.251]);
  edit('balance',0);assert.deepEqual(portions(),[1]);
  assert.equal(app.api.syncItems().length,0,'Apenas Guardar confirma a escolha');
  assert.equal(app.context.MEAL_COMPLETIONS_TODAY.size,0);
  console.log('APROVADO — saldo por alimento, precisão de milésimos, remoção sem redistribuição, rascunho, excesso e troca de perfil.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await checkFoodChoices();
  await checkMixedFoodChoices();
  await checkPortionBalance();
}
