// Click-level regression on real app markup, photo wrappers and catalog actions.
import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';import http from 'node:http';import os from 'node:os';import path from 'node:path';import {spawn,spawnSync} from 'node:child_process';import {waitForChromePage} from './chrome-readiness.mjs';
const core=fs.readFileSync('app_v10_10_9_core.js','utf8');
const feedbackSender=core.split('\n').find(line=>line.startsWith('sendFeedback=async function(){const message='));
const feedbackBanner=core.split('\n').find(line=>line.startsWith('showFeedbackBanner=function(fid,data)'));
assert(feedbackSender&&feedbackBanner,'Canonical feedback sender/banner are required');

function fn(name){const start=core.indexOf(`function ${name}(`);assert(start>=0,name);const line=core.slice(start).split('\n')[0].trimEnd(),prefix=core.slice(start-6,start)==='async '?'async ':'';return prefix+(line.endsWith('}')?line:core.slice(start,core.indexOf('\n}',start)+2));}
const names=['v1010FeedbackType','v1010FeedbackFields','v1010FeedbackDataType','v1010FeedbackLabel','syncFeedbackEditorType','updateFeedbackCharacterCount','validIsoDate','safeDayName','safeWorkoutGuidance','dayIdFromName','normalizeWorkoutDays','getWorkoutDays','normalizePrescriptionSet','normalizeWeeklyPlan','clonePrescriptionSets','resolveWeekPrescription','prescribedRangeLabel','formatGerLevel','prescriptionCompactSummary','hasManualOrder','createdMillis','exerciseOrderComparator','exercisesForDayUnsorted','exercisesForDay','normalizedName','renderWorkoutMuscleChoices','normalizeDietMeal','normalizeDietVariant','currentDiet','currentDietVariant','dietViewAllowed','v104ActivateVariantMeals','renderDietVariantTabs','persistDietDocumentDraft','shouldAutoFocusEditor','capturePhotoReadContext','photoReadContextCurrent','beginPhotoViewRequest','photoViewRequestCurrent','openPhotoView','openComparePhotos','runComparePhotos','openModal','closeModal','showConfirm','beginAction','endAction','captureCatalogEditor','commitCatalogAction','catalogPreserveFields','persistSharedCatalog','persistGeneralInstructions','persistTechniqueCatalog','cacheGeneralInstructions','cacheTechniqueCatalog','saveInstructionFolder','saveInstructionItem','deleteInstructionItem','saveTechnique','deleteTechnique','renderInstructions','renderTechniques','instructionVideoAction','openInstructionFolderModal','openInstructionItemModal','openTechniqueEditor'];
const markup=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,'');
const muscleSource=core.slice(core.indexOf('const WORKOUT_MUSCLE_GROUPS='),core.indexOf('function safeWorkoutGuidance('));
const focusWrappers=core.slice(core.indexOf('const V106_MODAL_RETURN_FOCUS='),core.indexOf("document.addEventListener('keydown',event=>",core.indexOf('const V106_MODAL_RETURN_FOCUS=')));
const reportDetailsSource=core.slice(core.indexOf('let reportDayFormatter;'),core.indexOf('function renderQuestList('));
const requestStatusSource=core.slice(core.indexOf('async function classifyTrainerRequests('),core.indexOf('function v109ReportMode('));
assert(focusWrappers.includes("V106_MODAL_RETURN_FOCUS.set"));
const setup=`<script>
window.errors=[];window.addEventListener('error',e=>errors.push(e.message));window.alerts=[];window.alert=e=>alerts.push(String(e));
let CURRENT_USER={uid:'coach',role:'trainer'},VIEW_STUDENT={uid:'student',name:'Aluno teste'},MODE='cloud',NAVIGATION_SEQ=1,PHOTOS_CACHE_UID='student',CUR_PHOTO_ID=null,PHOTO_VIEW_REQUEST=0,PHOTO_COMPARE_REQUEST=0,TRAINING_RECOMMENDATIONS_CONTEXT=null,MODAL_TARGET='student';
const auth={currentUser:{uid:'coach'}};
window.__TEAM_BULLS_INTERACTION_V10101__=window.innerWidth<900;
let refreshes=0;
function refreshStudentScreen(){refreshes++;return Promise.resolve(true);}
let PHOTOS_CACHE=[{id:'a',userId:'student',date:'2026-11-02',weight:80,dataUrl:'/download-a.png'},{id:'b',userId:'student',date:'2026-10-01',weight:85,dataUrl:'/download-b.png'}];
let PHOTOS_LOAD_SEQ=0,PHOTO_VIEW_REPORT_RECORD=null;
const PROGRESS_PHOTO_QUERY_SIZE=12,PROGRESS_PHOTO_PAGE_SIZE=12,photoObservers=new WeakMap();
const FREE_MEAL_LOGS=[],legacyPayload='data:image/jpeg;base64,'+'A'.repeat(800000);
const photoHistory=Array.from({length:27},(_,i)=>({id:String(i+1).padStart(2,'0'),userId:'student',date:'2026-10-'+String(i+1).padStart(2,'0'),dataUrl:legacyPayload}));
const photoQuerySizes=[];
function progressPhotoCollection(collection){
  return {collection,where(field,operator,value){return {...this,[field]:value};},
    orderBy(){return this;},limit(size){return {...this,limitCount:size};},
    startAfter(after){return {...this,after};},doc(id){return {...this,id};}};
}
let GENERAL_INSTRUCTIONS={revision:1,folders:[{id:'f1',name:'Original',active:true,items:[{id:'i1',title:'Orientação',text:'Texto',active:true}]}]},TECHNIQUE_CATALOG={revision:1,items:[{id:'t1',code:'T',name:'Original',description:'Descrição'}]},EDIT_INSTRUCTION_FOLDER_ID='f1',EDIT_INSTRUCTION_ITEM_ID='i1',EDIT_TECHNIQUE_ID='t1',INSTRUCTIONS_FORCED=false;
const CATALOG_EDITOR_CONTEXTS={};const GENERAL_INSTRUCTIONS_CACHE_KEY='fixture-instructions',TECHNIQUE_CATALOG_CACHE_KEY='fixture-techniques',ACTION_LOCKS=new Set();
let fixtureIds=0;
const normalizeGeneralInstructions=s=>structuredClone(s),normalizeTechniqueCatalog=s=>structuredClone(s),uid=()=> 'new-item-'+(++fixtureIds),extractYouTubeId=()=>true,fmt=s=>s,showToast=()=>{},storageSet=(key,value)=>{localStorage.setItem(key,value);return true;};
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}const jsArg=s=>esc(JSON.stringify(s));
window.pendingHigh={};window.pendingThumb={};window.deferThumb=false;
function resolvePhotoSource(record,{full=false}={}){if(full)return new Promise(resolve=>(pendingHigh[record.id]??=[]).push(resolve));if(deferThumb)return new Promise(resolve=>(pendingThumb[record.id]??=[]).push(resolve));return Promise.resolve('/thumb-'+record.id+'.png');}
window.release=(id,thumb=false)=>{const queue=thumb?pendingThumb:pendingHigh;const resolve=queue[id]?.shift();if(!resolve)throw new Error('Missing photo request '+id);resolve('/'+(thumb?'thumb-':'full-')+id+'.png');};
const ensureStorageService=async()=>null,withTimeout=p=>p,safePhotoPath=()=>'',safePhotoDataUrl=s=>s||'';
window.downloads=[];window.fetch=async url=>{downloads.push(String(url));return {ok:true,blob:async()=>new Blob(['fake'],{type:'image/jpeg'})};};HTMLAnchorElement.prototype.click=function(){downloads.push(this.download);};
window.feedbackWrites=[];window.feedbackDraft=0;
const idempotentDraftId=()=> 'feedback-fixture-'+feedbackDraft,clearIdempotentDraft=()=>{feedbackDraft++;},cloudWriteError=error=>error.message;
const V109_PROTOCOL_REVIEW_SCHEDULE={startDate:'2026-11-01',intervalWeeks:4},v109ProtocolState=()=>({pendingCycle:2});
function fixtureCollection(collection){
  if(collection==='progressPhotos')return progressPhotoCollection(collection);
  const reference={collection,where:()=>reference,limit:()=>reference,get:()=>cloudGet(reference),doc:id=>({collection,set:async data=>{
    if(failWrites)throw new Error('Sem conexão (simulada)');
    if(CURRENT_USER?.role!=='trainer'||data.studentId!==VIEW_STUDENT.uid||data.trainerId!==CURRENT_USER.uid)throw new Error('permission-denied');
    if(collection!=='feedback'||!['general','weekly_report','protocol_update','monthly_full','weekly_diet','weekly_training','extra'].includes(data.feedbackType))throw new Error('Unsupported stored feedback type');
    feedbackWrites.push({id,...structuredClone(data)});
  }})};return reference;
}
window.failWrites=false;window.writes=0;let remoteLibraries={};const firebase={firestore:{FieldPath:{documentId:()=> '__name__'},FieldValue:{serverTimestamp:()=>123}}},cloudWrite=async p=>p,db={collection:fixtureCollection,runTransaction:async task=>{let staged;await task({get:async ref=>({exists:true,data:()=>remoteLibraries[ref.collection]||structuredClone(ref.collection==='trainingInstructions'?GENERAL_INSTRUCTIONS:TECHNIQUE_CATALOG)}),set:(ref,payload)=>{staged={ref,payload};}});if(staged){if(failWrites)throw new Error('Sem conexão (simulada)');remoteLibraries[staged.ref.collection]=structuredClone(staged.payload);delete remoteLibraries[staged.ref.collection].updatedAt;writes++;}}};


let VIEW_STUDENT_WORKOUT={id:'current-w',name:'Treino atual',startDate:'2026-11-16',exercises:[]};
VIEW_STUDENT.workouts=[VIEW_STUDENT_WORKOUT,
{id:'old-early',name:'Treino anterior antigo',startDate:'2026-10-01',updateDate:'2026-11-26',days:[],exercises:[]},
{id:'old-recent',name:'Treino anterior recente',startDate:'2026-11-02',updateDate:'2026-12-28',days:[{id:'old-day',name:'Inferiores',order:0}],exercises:[
{id:'old-ex',name:'Agachamento',dayName:'Inferiores',order:0,instructions:'Controlar a descida',techniqueIds:['t1'],weeklyPlan:{w1:[{targetMin:8,targetMax:12,ger:3}],w2:[{targetMin:6,targetMax:8,ger:4}]}}]},
{id:'future-w',name:'Próximo treino',startDate:'2026-12-01',exercises:[]}];
const resolveWeekTechniqueConfig=exercise=>({techniqueIds:exercise.techniqueIds||[]});

let DIET_CONTEXT={targetUid:'student',trainer:true,local:false},CURRENT_DIET_ID='diet-fixture',CURRENT_DIET_VARIANT_ID='training',AUTH_STATE_REVISION=1;
const DIET_SECTION_DEFS=[],MEAL_PLAN_CACHE={meals:[]},MEAL_CTX={};
let DIET_DOCUMENT={plans:[{id:'diet-fixture',name:'Dieta',isActive:true,variants:[
{id:'training',name:'Dia de treino',daysPerWeek:5,weekdays:[1,2,3,4,5],dayType:'training',order:0,meals:[
{id:'meal-1',name:'Café',time:'08:00',items:'100 g de arroz',notes:'Orientação',doneDates:['2026-11-16']},
{id:'meal-2',name:'Almoço',time:'12:00',items:'2 porções de carboidrato',doneDates:[]}]},
{id:'rest',name:'Dia sem treino',daysPerWeek:2,weekdays:[0,6],dayType:'rest',order:1,meals:[]}],meals:[]}]};
const dietCanEdit=()=>CURRENT_USER?.role==='trainer'&&DIET_CONTEXT.trainer;
const normalizeDietDocument=value=>structuredClone(value);
const v104DietDistribution=plan=>({total:plan.variants.reduce((sum,v)=>sum+v.daysPerWeek,0)});
const dietVariantForDate=()=>null,today=()=> '2026-11-17';
const dietVariantDayLabel=()=>'',dietVariantWorkoutLabels=()=>[],renderDietEnergySummary=()=>{};
const renderMealsList=()=>{document.getElementById(MEAL_CTX.listId).textContent=MEAL_PLAN_CACHE.meals.map(m=>m.name+' '+m.items).join(' | ');};
window.dietCopyWrites=[];
async function persistNormalizedDietDocument(data,context){
  if(failWrites)throw new Error('Sem conexão (simulada)');
  dietCopyWrites.push({data:structuredClone(data),context:structuredClone(context)});return data;
}
function openEditDietVariantModal(id){document.getElementById('input-diet-variant-name').value=currentDiet().variants.find(v=>v.id===id).name;openModal('modal-diet-variant');}

${muscleSource}
${names.concat(['clearSecureImages','capturePhotoSession','hydrateSecureImages','loadPhotos','renderPhotosGallery','readLegacyProgressPhoto','parseCivilDate']).map(fn).join('\n')}
${reportDetailsSource}
${requestStatusSource}
${feedbackSender}
${feedbackBanner}
${focusWrappers}
function showScreen(id){document.querySelectorAll('.screen').forEach(el=>el.classList.toggle('active',el.id===id));}
function openFeedbackModal(){}

function viewWeeklyCheckin(){}
function viewQuestionnaire(){}
const CHECKIN_POSES=['Frente','Costas'];let WEEKLY_CHECKINS=[{id:'weekly',studentId:'student',weight:80,submittedDate:'2026-11-17',createdAt:'2026-11-18T01:30:00Z',photoIds:['a','b'],questions:['Como foi?','Data do relatório:'],answers:['Bem','10/11/2026']}];
let TS_QUEST_CACHE=[{id:'quest',studentId:'student',answered:true,photoIds:['a','b'],questions:['Como foi?'],answers:['Bem']}];
const fetchWeeklyCheckins=async()=>WEEKLY_CHECKINS;
function cloudGet(reference){
  if(reference.collection==='progressPhotos'){
    const records=reference.limitCount?photoHistory:PHOTOS_CACHE;
    const makeDoc=record=>({id:record.id,exists:true,data:()=>({...record})});
    if(reference.id){const record=[...photoHistory,...PHOTOS_CACHE].find(record=>record.id===reference.id);return Promise.resolve(record?makeDoc(record):{exists:false});}
    const matches=records.filter(record=>record.userId===reference.userId&&record.id>(reference.after||''));
    const page=reference.limitCount?matches.slice(0,reference.limitCount):matches.filter(record=>reference.__name__.includes(record.id));
    if(reference.limitCount)photoQuerySizes.push(page.length);
    return Promise.resolve({docs:page.map(makeDoc)});
  }
  if(reference.collection==='users')return Promise.resolve({docs:[{id:VIEW_STUDENT.uid,data:()=>({...VIEW_STUDENT,role:'student',status:'active',trainerId:CURRENT_USER.uid})}]});
  if(reference.collection==='feedback')return Promise.resolve({docs:feedbackWrites.map(item=>({id:item.id,data:()=>item}))});
  return Promise.resolve(reference.collection==='questionnaires'?{docs:TS_QUEST_CACHE.map(item=>({id:item.id,data:()=>item}))}:{exists:true,data:()=>({studentNotes:{student:{text:'Rascunho salvo'}}})});
}
cacheGeneralInstructions();cacheTechniqueCatalog();document.querySelectorAll('.screen').forEach(e=>e.classList.remove('active'));document.getElementById('screen-photos').classList.add('active');
</script><script src="/quality.js"></script><script src="/photo-ux.js"></script>`;
const setupScript=setup.slice(8,setup.indexOf('</script>'));new vm.Script(setupScript);
const fixture=markup.replace('</head>','<link rel="stylesheet" href="/styles_v10_10_9.css"></head>').replace('</body>','<script src="/fixture.js"></script><script src="/quality.js"></script><script src="/photo-ux.js"></script><script src="/diet-copy.js"></script><script src="/modal-stack.js"></script><script src="/interaction.js"></script><script src="/form-guard.js"></script><script src="/workflow.js"></script><script src="/feedback-archive.js"></script><script src="/preopen.js"></script><script src="/workspace.js"></script></body>');
const routes=new Map([['/feedback-archive.js','modules/trainer-feedback-archive-v10_10_46.js'],['/workflow.js','modules/workflow-controls-v10_10_10.js'],['/form-guard.js','modules/modal-form-guard-v10_10_9.js'],['/workspace.js','modules/trainer-workspace-v10_10_9.js'],['/diet-copy.js','modules/diet-copy-v10_10_28.js'],['/quality.js','modules/photo-quality-download-v10_10_9.js'],['/photo-ux.js','modules/report-photo-ux-v10_10_10.js'],['/modal-stack.js','modules/modal-stack-stability-v10_10_9.js'],['/interaction.js','interaction_v10_10_9.js'],['/styles_v10_10_9.css','styles_v10_10_9.css']]);
const preopenScript='if(new URLSearchParams(location.search).has("late-reference"))document.addEventListener("DOMContentLoaded",()=>openModal("modal-weekly-checkin-view"),{once:true});';
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;if(pathname==='/preopen.js'){res.setHeader('Content-Type','text/javascript');return res.end(preopenScript);}if(pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(setupScript);}if(pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fixture);}if(pathname.endsWith('.png')){res.setHeader('Content-Type','image/png');return res.end(fs.readFileSync('icon-192-v9-8.png'));}const file=routes.get(pathname);if(!file){res.writeHead(404);return res.end();}res.setHeader('Content-Type',pathname.endsWith('.css')?'text/css':'text/javascript');res.end(fs.readFileSync(file));});
const executable = process.env.CHROME_BIN || (process.platform === 'win32'
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : ['google-chrome','chromium','chromium-browser'].map(name => spawnSync('which',[name],{encoding:'utf8'}).stdout?.trim()).find(Boolean));
assert(executable && fs.existsSync(executable), 'Chrome is required (set CHROME_BIN).');
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'tb-login-css-'));
const args = ['--headless=new','--no-first-run','--disable-gpu','--hide-scrollbars','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'];
// Headless hosts without a mouse otherwise expose pointer:none/hover:none.
// Same baseline used by Playwright's Chromium headless launcher:
// https://github.com/microsoft/playwright/blob/main/packages/playwright-core/src/server/chromium/chromium.ts
args.push('--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4');
if (process.platform !== 'win32') args.push('--no-sandbox');
const chrome = spawn(executable,args,{stdio:['ignore','ignore','pipe'],windowsHide:true});
let stderr = '';
chrome.stderr.on('data',chunk => stderr += chunk);
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
let socket;
let sequence = 0;
const pending = new Map();
function command(method,params={}) {
  const id = ++sequence;
  return new Promise((resolve,reject) => {
    const timer = setTimeout(()=>{pending.delete(id);reject(new Error(`Timed out: ${method}`));},12000);
    pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression) {
  const result = await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  assert(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function mouseClick(point){
  await command('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
}
async function drag(selector,dx,dy){
  const point=await evaluate('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()');
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await command('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+dx,y:point.y+dy,button:'left',buttons:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+dx,y:point.y+dy,button:'left',clickCount:1});
  await sleep(80);
}
async function waitForUi(expression,label){
  for(let i=0;i<60;i++){
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    if(await evaluate(expression))return;
    await sleep(25);
  }
  assert.fail(label+': '+await evaluate('JSON.stringify({width:innerWidth,height:innerHeight,body:document.body.className,report:window.activeReport?.getBoundingClientRect().toJSON()})'));
}
async function resizeDesktop(width,height){
  await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false,screenOrientation:{type:'landscapePrimary',angle:90}});
  await waitForUi('innerWidth==='+width+'&&innerHeight==='+height+'&&document.body.classList.contains("tb-workspace-wide")==='+String(width>=900)+'&&matchMedia("(min-width:900px) and (pointer:fine)").matches==='+String(width>=900)+'&&(!window.activeReport||!activeReport.classList.contains("open")||'+(width>=900?'(()=>{const r=activeReport.getBoundingClientRect();return r.width>300&&r.left>=14&&r.top>=14&&r.right<=innerWidth-14&&r.bottom<=innerHeight-14;})()':'getComputedStyle(activeReport.querySelector(".tb-workspace-expand")).display==="none"')+')','The browser did not settle the requested viewport '+width+'x'+height);

}
async function reportBounds(id){
  return evaluate('document.getElementById('+JSON.stringify(id)+').getBoundingClientRect().toJSON()');
}
const screenshotIndex = process.argv.indexOf('--screenshots');
const screenshotDir = screenshotIndex < 0 ? null : path.resolve(process.argv[screenshotIndex+1]);
if (screenshotDir) fs.mkdirSync(screenshotDir,{recursive:true});
const results = [],exceptions=[];
try {
  socket = new WebSocket(await waitForChromePage(chrome, profile, {stderr: () => stderr}));
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage = event => {
    const message=JSON.parse(event.data);if(message.method==='Runtime.exceptionThrown')exceptions.push(message.params.exceptionDetails); const task=pending.get(message.id); if(!task)return;
    pending.delete(message.id);
    message.error ? task.reject(new Error(JSON.stringify(message.error))) : task.resolve(message.result);
  };
  await command('Runtime.enable');await command('Page.enable');
  await command('Network.enable');
  await command('Network.setBlockedURLs',{urls:['https://*']});
  for(const [width,height] of [[390,844],[1440,1000]]){
    await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<800,screenOrientation:{type:width<800?'portraitPrimary':'landscapePrimary',angle:width<800?0:90}});
    await command('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});
    for(let i=0;i<60;i++){if(await evaluate('document.readyState === "complete" && !!window.TeamBullsReportPhotoUX && !!window.TeamBullsNavigation'))break;await sleep(50);}
    assert.deepEqual(exceptions,[]);assert.deepEqual(await evaluate('window.errors'),[]);
    if(width===390){
      await evaluate(`(()=>{
        CURRENT_USER.role='student';
        const app=document.getElementById('app');
        app.scrollTop=0;
        const touch=clientY=>new Touch({identifier:1,target:app,clientX:120,clientY});
        app.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(100)],bubbles:true,cancelable:true}));
        app.dispatchEvent(new TouchEvent('touchmove',{touches:[touch(260)],bubbles:true,cancelable:true}));
        app.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(260)],bubbles:true}));
      })()`);
      await waitForUi("refreshes===1&&!document.getElementById('pull-refresh-indicator').classList.contains('refreshing')",'Mobile gesture should finish soft refresh even while the old gesture is blocked');
      assert(await evaluate("CURRENT_USER.uid==='coach'&&document.getElementById('screen-photos').classList.contains('active')&&!document.documentElement.classList.contains('pull-refresh-running')"));
      await evaluate("CURRENT_USER.role='trainer'");
      await command('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      const bounds=await evaluate(`(()=>{
        const screen=document.querySelector('.screen.active'),board=document.createElement('div');
        board.id='mobile-scroll-probe';board.className='weekly-plan-scroll';
        board.style.cssText='width:100%;height:260px;margin:0';
        board.innerHTML='<div style="width:900px;height:240px"></div>';
        screen.prepend(board);
        const extra=document.createElement('div');extra.id='scroll-probe-spacer';extra.style.height='1800px';screen.append(extra);
        document.getElementById('app').scrollTop=0;
        const r=board.getBoundingClientRect();return {x:r.left+100,y:r.top+230};
      })()`);
      await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[bounds]});
      for(const distance of [30,60,90,130,160]){
        await command('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:bounds.x,y:bounds.y-distance}]});
        await sleep(25);
      }
      await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await waitForUi("document.getElementById('app').scrollTop>50",'Vertical swipe from a horizontal training table should scroll the tab');
      await evaluate("document.getElementById('mobile-scroll-probe').remove();document.getElementById('scroll-probe-spacer').remove();document.getElementById('app').scrollTop=0");
      await command('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
    if(width===1440){
      const target=await evaluate(`(()=>{
        const parent=document.createElement('div');
        parent.id='nested-scroll-probe';
        parent.style.cssText='position:fixed;top:150px;right:100px;width:320px;height:240px;overflow:auto;z-index:50;background:#111';
        parent.innerHTML='<div id="nested-scroll-child" style="height:130px;overflow:auto"><div style="height:500px"></div></div><div style="height:900px"></div>';
        document.querySelector('.screen.active').append(parent);
        const child=parent.firstElementChild;child.scrollTop=child.scrollHeight;
        const extra=document.createElement('div');extra.id='scroll-probe-spacer';extra.style.height='1800px';document.querySelector('.screen.active').append(extra);
        const r=child.getBoundingClientRect();return {x:r.x+70,y:r.y+70};
      })()`);
      await command('Input.dispatchMouseEvent',{type:'mouseWheel',...target,deltaX:0,deltaY:160});
      await waitForUi("document.getElementById('nested-scroll-probe').scrollTop>80",'Mouse wheel should continue scrolling the enclosing panel after the inner list reaches its end');
      assert.equal(await evaluate("document.getElementById('app').scrollTop"),0,'Nested wheels must not scroll the main tab in the background');
      await evaluate("document.getElementById('nested-scroll-probe').remove();document.getElementById('scroll-probe-spacer').remove()");
      const gallery=await evaluate(`(async()=>{
        const previous=PHOTOS_CACHE;
        await loadPhotos('student');
        const grid=document.getElementById('photos-grid-el');
        renderPhotosGallery(grid.id,'photos-empty-el',true);
        const count=grid.querySelectorAll('img').length,first=grid.querySelector('img')?.dataset.photoId;
        grid.querySelector('button[data-photo-page="1"]').click();
        const next=grid.querySelector('img')?.dataset.photoId;
        const legacy=(await readLegacyProgressPhoto(PHOTOS_CACHE[0]))===legacyPayload;
        const result={sizes:photoQuerySizes,count,first,next,legacy,total:PHOTOS_CACHE.length,
          mediaRetained:PHOTOS_CACHE.some(record=>'dataUrl' in record)};
        clearSecureImages(grid);PHOTOS_CACHE=previous;
        return result;
      })()`);
      assert.deepEqual(gallery,{sizes:[12,12,3],count:12,first:'27',next:'15',legacy:true,total:27,mediaRetained:false});
      assert.deepEqual(await evaluate(`(() => {
        const report={...WEEKLY_CHECKINS[0],writtenReportDate:'2026-11-13'};
        return [reportTimelineDate(report,'weekly'),reportWrittenDateValue(report)];
      })()`),['2026-11-17','2026-11-13']);
    }
    await evaluate('void openPhotoView("a",true);void openPhotoView("b",true)');await sleep(40);
    await evaluate('release("b")');await sleep(30);assert((await evaluate('document.getElementById("photo-view-img").getAttribute("src")')).endsWith('full-b.png'));
    await evaluate('release("a")');await sleep(30);assert((await evaluate('document.getElementById("photo-view-img").getAttribute("src")')).endsWith('full-b.png'),'Stale A must not replace B');
    await evaluate('document.getElementById("btn-download-photo").click()');await sleep(30);assert((await evaluate('downloads')).includes('/download-b.png'),'Download must match displayed record');
    await evaluate('void openPhotoView("a",true)');await sleep(30);
    await evaluate(`document.querySelector('#modal-photo-view button[onclick*="closeModal"]').click();release('a')`);await sleep(30);
    assert(await evaluate('!document.getElementById("modal-photo-view").classList.contains("open") && !document.getElementById("photo-view-img").getAttribute("src")'),'Closing while loading must not reopen viewer');
    await evaluate("deferThumb=true;window.pendingSwitch=openPhotoView('a',true);void 0");
    await waitForUi('pendingHigh.a?.length===1&&pendingThumb.a?.length===1','Both photo requests should be in flight before switching students');
    assert.deepEqual(await evaluate(`(async()=>{
      const original=VIEW_STUDENT;
      VIEW_STUDENT={uid:'other-student'};
      release('a',true);
      release('a');
      await pendingSwitch;
      delete window.pendingSwitch;
      const result=[document.getElementById('photo-view-img').getAttribute('src'),
        document.getElementById('btn-download-photo').style.display];
      closeModal('modal-photo-view');
      VIEW_STUDENT=original;
      deferThumb=false;
      return result;
    })()`),[null,'none'],'A late preview or original must not open for another student');
    await waitForUi('history.state?.modal!=="modal-photo-view"&&!document.getElementById("modal-photo-view").classList.contains("open")','Old photo must stay closed');
    assert.equal(await evaluate('VIEW_STUDENT.uid'),'student','A delayed browser back must not restore the previous student');
    await evaluate('deferThumb=true;void openPhotoView("b",true)');await sleep(30);await evaluate('release("b")');await sleep(30);await evaluate('release("b",true)');await sleep(30);
    assert((await evaluate('document.getElementById("photo-view-img").getAttribute("src")')).endsWith('full-b.png'),'Late thumbnail must not replace original');
    await evaluate('closeModal("modal-photo-view");deferThumb=false;openComparePhotos()');
    assert.equal(await evaluate('document.getElementById("select-compare-a").value'),'b');assert.equal(await evaluate('document.getElementById("select-compare-b").value'),'a');
    await evaluate(`document.querySelector('#modal-compare-photos .btn-primary').click()`);await sleep(30);await evaluate('release("a");release("b")');await sleep(30);
    assert.equal(await evaluate('document.getElementById("compare-result").style.display'),'block');
    await evaluate('void runComparePhotos()');await sleep(30);await evaluate('closeModal("modal-compare-photos");release("a");release("b")');await sleep(30);
    assert.equal(await evaluate('document.getElementById("compare-result").style.display'),'none');
    await evaluate('openInstructionFolderModal("f1");document.getElementById("input-instruction-folder-name").value="Nova pasta";failWrites=true;document.querySelector("#modal-instruction-folder .btn-primary").click()');await sleep(30);
    assert.equal(await evaluate('GENERAL_INSTRUCTIONS.folders[0].name'),'Original');assert.equal(await evaluate('JSON.parse(localStorage.getItem("fixture-instructions")).folders[0].name'),'Original');assert(await evaluate('document.getElementById("modal-instruction-folder").classList.contains("open")'));
    await evaluate('failWrites=false;document.querySelector("#modal-instruction-folder .btn-primary").click()');await sleep(30);assert.equal(await evaluate('GENERAL_INSTRUCTIONS.folders[0].name'),'Nova pasta');assert(await evaluate('!document.getElementById("modal-instruction-folder").classList.contains("open")'));
    await evaluate('deleteInstructionItem("f1","i1");failWrites=true;document.getElementById("confirm-ok-btn").click()');await sleep(30);assert.equal(await evaluate('GENERAL_INSTRUCTIONS.folders[0].items.length'),1);assert(await evaluate('document.getElementById("modal-confirm").classList.contains("open")'));
    await evaluate('failWrites=false;document.getElementById("confirm-ok-btn").click()');await sleep(30);assert.equal(await evaluate('GENERAL_INSTRUCTIONS.folders[0].items.length'),0);
    await evaluate('openTechniqueEditor("t1");document.getElementById("input-technique-name").value="Nova técnica";failWrites=true;document.querySelector("#modal-technique-editor .btn-primary").click()');await sleep(30);assert.equal(await evaluate('TECHNIQUE_CATALOG.items[0].name'),'Original');
    await evaluate('failWrites=false;document.querySelector("#modal-technique-editor .btn-primary").click()');await sleep(30);assert.equal(await evaluate('TECHNIQUE_CATALOG.items[0].name'),'Nova técnica');
    for(const [openReport,modalId] of [['viewWeeklyCheckin("weekly")','modal-weekly-checkin-view'],['viewQuestionnaire("quest",true)','modal-view-quest']]){
      await evaluate(openReport);
      // A visibilidade das miniaturas é calculada em outro quadro. As duas
      // devem ocupar a posição correta antes de comparar todo o HTML ao voltar.
      await waitForUi(`['a','b'].every(id=>document.getElementById("${modalId}").querySelector('[data-tb-report-photo="'+id+'"] img')?.getAttribute('src')==='/thumb-'+id+'.png')`,'Both report thumbnails must load in their original slots');
      for(const [photo,method] of [['a','button'],['b','back'],['a','button']]){
        const before=await evaluate(`(()=>{
          const modal=document.getElementById("${modalId}");
          const first=modal.querySelector('[data-tb-report-photo="${photo}"]');
          const panel=modal.querySelector('.modal-sheet');
          panel.scrollTop=110;modal.scrollTop=110;
          first.focus({preventScroll:true});
          window.reportPhotoOpener=first;
          return {key:history.state.key,html:modal.innerHTML,scroll:modal.scrollTop,panelScroll:panel.scrollTop,length:history.length};
        })()`);
        await evaluate(`reportPhotoOpener.click()`);
        await sleep(30);
        const openedKey=await evaluate('history.state.key');
        await evaluate(`release("${photo}")`);
        await sleep(50);
        assert.equal(await evaluate('history.state.key'),openedKey,'The original replacing the thumbnail cannot push another photo entry');
        assert(await evaluate(`document.getElementById("${modalId}").classList.contains('open')`),'Opening the photo must keep the report mounted');
        if(method==='button'){
          await sleep(250);
          await evaluate(`document.querySelector('#modal-photo-view button[onclick*="closeModal"]').scrollIntoView({block:'center'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
          const point=await evaluate(`(()=>{
            const button=document.querySelector('#modal-photo-view button[onclick*="closeModal"]');
            button.scrollIntoView({block:'center'});
            const rect=button.getBoundingClientRect();
            return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
          })()`);
          assert(await evaluate(`!!document.elementFromPoint(${point.x},${point.y})?.closest('#modal-photo-view button')`),`Close button is obscured: ${JSON.stringify(await evaluate(`({point:document.elementFromPoint(${point.x},${point.y})?.outerHTML?.slice(0,400),box:document.querySelector('#modal-photo-view').getBoundingClientRect().toJSON(),pointX:${point.x},pointY:${point.y}})`))}`);
          await command('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
          await command('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
        }else await evaluate('history.back()');
        for(let i=0;i<100;i++){if(await evaluate(`history.state.key===${JSON.stringify(before.key)}`))break;await sleep(20);}
        await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
        const after=await evaluate(`(()=>{
          const modal=document.getElementById("${modalId}");
          return {open:modal.classList.contains('open'),photoOpen:document.getElementById('modal-photo-view').classList.contains('open'),
            key:history.state.key,html:modal.innerHTML,scroll:modal.scrollTop,panelScroll:modal.querySelector('.modal-sheet').scrollTop,
            focus:document.activeElement===reportPhotoOpener,focusLabel:document.activeElement?.outerHTML?.slice(0,180),layers:[...document.querySelectorAll('.modal-backdrop.open')].map(m=>[m.id,m.dataset.tbModalOpenSeq,m.style.pointerEvents]),pointer:getComputedStyle(modal).pointerEvents};
        })()`);
        assert(after.open&&!after.photoOpen,`Close/back ${modalId}/${photo}/${method}/${width}: ${JSON.stringify({...after,html:undefined})}`);
        assert.equal(after.key,before.key,'The history must point to the same report');
        assert.equal(after.html,before.html,'Closing a photo must preserve all photos and answers');
        assert.equal(after.scroll,before.scroll,'The report scroll position must be preserved');
        assert.equal(after.panelScroll,before.panelScroll,'The sheet scroll position must be preserved');
        assert(after.focus&&after.pointer==='auto',`Focus ${modalId}/${photo}/${method}/${width}: ${JSON.stringify({...after,html:undefined})}`);
      }
      await evaluate(`closeModal("${modalId}")`);
      await sleep(80);
    }
    assert.deepEqual(await evaluate('window.errors'),[]);

    await evaluate('showScreen("screen-ts-diet-detail");renderDietVariantTabs(true);v104ActivateVariantMeals(true)');
    assert.equal(await evaluate('document.querySelectorAll("#ts-diet-variant-tabs .tb-diet-copy-btn").length'),2);
    await evaluate('window.beforeDiet=structuredClone(DIET_DOCUMENT);document.querySelector("#ts-diet-variant-tabs .tb-diet-copy-btn").click()');
    assert.equal(await evaluate('document.getElementById("diet-copy-target").value'),'rest');
    await sleep(300);await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const copyBounds=await evaluate('(()=>{const r=document.querySelector("#modal-diet-variant-copy .modal-sheet").getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};})()');
    assert(copyBounds.left>=0&&copyBounds.right<=copyBounds.width&&copyBounds.top>=0&&copyBounds.bottom<=copyBounds.height,'Copy dialog must fit the viewport');
    if(screenshotDir){const shot=await command('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(screenshotDir,'day-copy-'+width+'.png'),Buffer.from(shot.data,'base64'));}
    const copyButton=await evaluate('(()=>{const b=document.querySelector("#modal-diet-variant-copy .btn-primary"),r=b.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b};})()');
    assert(copyButton.hit,'Copy action must be reachable by a real pointer');
    await command('Input.dispatchMouseEvent',{type:'mousePressed',x:copyButton.x,y:copyButton.y,button:'left',clickCount:1});
    await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:copyButton.x,y:copyButton.y,button:'left',clickCount:1});await sleep(100);
    assert.equal(await evaluate('dietCopyWrites.length'),1);
    assert(await evaluate('JSON.stringify(DIET_DOCUMENT.plans[0].variants[0])===JSON.stringify(beforeDiet.plans[0].variants[0])'));
    assert(await evaluate('currentDietVariant().id==="rest"&&MEAL_PLAN_CACHE.meals.length===2&&MEAL_PLAN_CACHE.meals.every(m=>m.doneDates.length===0)&&new Set(MEAL_PLAN_CACHE.meals.map(m=>m.id)).size===2'));
    assert(await evaluate('DIET_DOCUMENT.plans[0].variants[1].weekdays.join()===beforeDiet.plans[0].variants[1].weekdays.join()'));
    await evaluate('document.querySelector("#ts-diet-variant-tabs .tb-diet-copy-btn").click();document.querySelector("#modal-diet-variant-copy .btn-primary").click()');
    assert(await evaluate('document.getElementById("modal-confirm").classList.contains("open")'),'Existing meals need confirmation');
    assert.equal(await evaluate('dietCopyWrites.length'),1);
    await evaluate('closeModal("modal-confirm")');await sleep(100);
    assert(await evaluate('document.getElementById("modal-diet-variant-copy").classList.contains("open")'),'Canceling replacement must return to day selection');
    await evaluate('failWrites=true;document.querySelector("#modal-diet-variant-copy .btn-primary").click();document.getElementById("confirm-ok-btn").click()');await sleep(100);
    assert.equal(await evaluate('dietCopyWrites.length'),1,'Failed copy must preserve existing meals');
    assert(await evaluate('!document.getElementById("confirm-ok-btn").disabled'),'Failed copy must allow retry');
    await evaluate('failWrites=false;document.getElementById("confirm-ok-btn").click()');await sleep(100);
    assert.equal(await evaluate('dietCopyWrites.length'),2);
    assert(await evaluate('!document.getElementById("modal-diet-variant-copy").classList.contains("open")&&!document.getElementById("modal-confirm").classList.contains("open")'));
    await evaluate('document.querySelector("#ts-diet-variant-tabs .tb-diet-copy-btn").click();document.getElementById("diet-copy-target").value="";document.getElementById("diet-copy-target").dispatchEvent(new Event("change"));document.getElementById("diet-copy-name").value="Carbo médio";document.querySelector("#modal-diet-variant-copy .btn-primary").click()');await sleep(100);
    assert.equal(await evaluate('dietCopyWrites.length'),3);
    assert(await evaluate('currentDiet().variants.length===3&&currentDietVariant().name==="Carbo médio"&&currentDietVariant().daysPerWeek===0'));
    assert(await evaluate('document.getElementById("modal-diet-variant").classList.contains("open")'),'New division must offer day scheduling');
    await evaluate('closeModal("modal-diet-variant");CURRENT_USER.role="student";renderDietVariantTabs(false)');await sleep(80);
    assert.equal(await evaluate('document.querySelectorAll("#diet-variant-tabs .tb-diet-copy-btn").length'),0);
    assert.equal(await evaluate('TeamBullsDietCopy.openVariantCopy("training")'),false);
    await evaluate('CURRENT_USER.role="trainer"');

    await evaluate('renderWorkoutMuscleChoices(["Bíceps","Tríceps","Ombros","Trapézio"]);openModal("modal-day")');await sleep(300);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#day-muscle-group-options input")].map(el=>el.dataset.muscleGroup)'),['Peito','Costas','Ombros e trapézios','Braços','Abdômen','Quadríceps','Posteriores','Glúteos','Panturrilhas','Adutores']);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#day-muscle-group-options input:checked")].map(el=>el.dataset.muscleGroup)'),['Ombros e trapézios','Braços']);
    await evaluate('closeModal("modal-day")');await sleep(80);

    await evaluate('showScreen("screen-ts-day");openModal("modal-exercise");TeamBullsTrainerWorkspace.sync()');
    if(width>=1200)assert(await evaluate('document.getElementById("tb-trainer-tools").classList.contains("visible")'),'Reference tools are available from the editor');
    await evaluate('TeamBullsTrainerWorkspace.openNote()');await sleep(100);
    await evaluate('document.getElementById("tb-private-note-text").value="Rascunho em edição";document.getElementById("tb-private-note-text").dispatchEvent(new Event("input"));TeamBullsTrainerWorkspace.openReports()');await sleep(100);
    await waitForUi('!!document.querySelector("#tb-trainer-reports-content [data-tb-weekly]")','The weekly report should be available in the trainer workspace');
    await evaluate('document.querySelector("#tb-trainer-reports-content [data-tb-weekly]").click()');await sleep(120);
    assert(await evaluate('document.getElementById("tb-trainer-reports-modal").classList.contains("open")'),'Opening a report must preserve the reference list');
    await evaluate('void openPhotoView("a",true)');await sleep(60);await evaluate('release("a");openModal("modal-exercise");TeamBullsTrainerWorkspace.sync()');await sleep(350);
    for(const id of ['tb-trainer-note-modal','tb-trainer-reports-modal','modal-weekly-checkin-view','modal-photo-view','modal-exercise'])assert(await evaluate('document.getElementById('+JSON.stringify(id)+').classList.contains("open")'),'All requested windows must stay open: '+id);
    if(width>=1200){
      const panels=await evaluate('(()=>{const ids=["modal-exercise","modal-photo-view","tb-trainer-note-modal"];return ids.map(id=>{const modal=document.getElementById(id),r=modal.querySelector(".modal-sheet").getBoundingClientRect();return{id,left:r.left,right:r.right,top:r.top,bottom:r.bottom,pointer:getComputedStyle(modal).pointerEvents};});})()');
      assert(panels.every(r=>r.left>=0&&r.right<=width&&r.top>=0&&r.bottom<=height),JSON.stringify(panels));
      assert(panels[2].right<panels[1].left&&panels.slice(1).every(p=>p.pointer==='auto'),'The photo and private note must be usable side by side');
      assert(await evaluate('["modal-photo-view","modal-weekly-checkin-view","tb-trainer-note-modal","tb-trainer-reports-modal"].every(id=>{const m=document.getElementById(id);return m.querySelector(".tb-report-resize")&&m.querySelector(".tb-workspace-minimize")&&m.getAttribute("aria-modal")==="false";})'),'All reference windows must provide independent controls');
      await drag('#modal-photo-view .tb-report-resize',-130,-80);
      const smaller=await reportBounds('modal-photo-view');
      assert(Math.abs(smaller.width-(panels[1].right-panels[1].left-130))<2&&Math.abs(smaller.height-(panels[1].bottom-panels[1].top-80))<2,'Photo window resizes independently');
      await evaluate('document.querySelector("#modal-photo-view .tb-workspace-minimize").click();TeamBullsModalStackStability.recover()');
      assert(await evaluate('document.querySelector("#modal-photo-view.open.tb-workspace-minimized")!==null&&!!document.getElementById("photo-view-img").getAttribute("src")'),'Minimizing a photo must keep it loaded');
      await evaluate('document.getElementById("tb-restore-modal-photo-view").click()');
      assert.equal((await reportBounds('modal-photo-view')).width,smaller.width,'Restored photo keeps the selected size');
      if(screenshotDir){const shot=await command('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(screenshotDir,'workspace-'+width+'.png'),Buffer.from(shot.data,'base64'));}
    }
    if(width>=1200){
      await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    }else await evaluate('closeModal("modal-photo-view")');
    await waitForUi('!document.getElementById("modal-photo-view").classList.contains("open")','Closing photo should dismiss only its overlay');
    assert(await evaluate('document.getElementById("modal-exercise").classList.contains("open")'));
    await evaluate('closeModal("modal-exercise")');
    await sleep(120);
    assert(await evaluate('!document.getElementById("modal-exercise").classList.contains("open")'),'Closing the editor must affect that editor alone');
    for(const id of ['tb-trainer-note-modal','tb-trainer-reports-modal','modal-weekly-checkin-view'])assert(await evaluate('document.getElementById('+JSON.stringify(id)+').classList.contains("open")'),'Closing editor must preserve reference: '+id);
    assert(await evaluate('document.getElementById("tb-trainer-note-modal").classList.contains("open")&&document.getElementById("modal-weekly-checkin-view").classList.contains("open")'));
    assert.equal(await evaluate('document.getElementById("tb-private-note-text").value'),'Rascunho em edição');
    await evaluate(width>=1200?'document.querySelector("#tb-trainer-note-modal .tb-workspace-close").click()':'closeModal("tb-trainer-note-modal")');await sleep(100);
    assert(await evaluate('document.getElementById("modal-weekly-checkin-view").classList.contains("open")'),'Closing the note must preserve the report');
    await evaluate('TeamBullsTrainerWorkspace.openNote()');await sleep(80);
    assert.equal(await evaluate('document.getElementById("tb-private-note-text").value'),'Rascunho em edição','Reopening a draft must preserve unsaved text');
    await evaluate('showScreen("screen-ts-exercise")');await sleep(80);await evaluate('history.back()');await sleep(150);
    assert(await evaluate('document.getElementById("tb-trainer-note-modal").classList.contains("open")&&document.getElementById("modal-weekly-checkin-view").classList.contains("open")'),'Changing prescription screens and returning must preserve references for the same student');
    await evaluate('closeModal("tb-trainer-note-modal");closeModal("modal-weekly-checkin-view");closeModal("tb-trainer-reports-modal")');await sleep(150);
    if(width>=1200){
      for(const [openReport,modalId] of [['viewWeeklyCheckin("weekly")','modal-weekly-checkin-view'],['viewQuestionnaire("quest",true)','modal-view-quest']]){
        for(const screen of ['screen-ts-quest','screen-ts-day','screen-ts-diet-detail']){
          await evaluate('showScreen('+JSON.stringify(screen)+');'+openReport+';window.activeReport=document.getElementById('+JSON.stringify(modalId)+')');
          await waitForUi('activeReport.classList.contains("tb-workspace-report-window")&&Math.abs(activeReport.getBoundingClientRect().left+activeReport.getBoundingClientRect().width/2-innerWidth/2)<2','Report must open centered for '+screen);
          const initial=await reportBounds(modalId);
          assert(Math.abs(initial.left+initial.width/2-width/2)<2,'A single report must never be pinned on the right');
          await evaluate('window.activeReport=document.getElementById('+JSON.stringify(modalId)+');activeReport.querySelector(".modal-sheet").insertAdjacentHTML("beforeend",Array.from({length:30},(_,i)=>\'<div class="quest-view-qa" style="min-height:80px"><div class="q">\'+(i+2)+\'. Como foi o acompanhamento?</div><div class="a">Resposta de teste para conferir a leitura completa do relatório.</div></div>\').join(""));openFeedbackForWeeklyReport("weekly")');
          await sleep(150);
          assert(await evaluate('(()=>{const m=document.getElementById("modal-feedback"),r=m.querySelector(".feedback-editor-sheet").getBoundingClientRect();return m.getAttribute("aria-modal")==="false"&&r.right<activeReport.getBoundingClientRect().left&&r.bottom<=innerHeight;})()'),'Feedback and report must open side by side and fit the viewport');
          const field=await evaluate('(()=>{const r=document.getElementById("input-feedback").getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+20};})()');
          await mouseClick(field);await command('Input.insertText',{text:'Feedback preservado'});
          assert(await evaluate('activeReport.classList.contains("open")&&getComputedStyle(activeReport).pointerEvents==="auto"'),'The report remains interactive next to the editor');
          const before=await reportBounds('modal-feedback');
          await drag('#modal-feedback .tb-report-resize',-96,-70);
          await drag('#modal-feedback .tb-report-move',40,15);
          const after=await reportBounds('modal-feedback');
          assert(Math.abs(after.width-before.width+96)<2&&Math.abs(after.height-before.height+70)<2&&Math.abs(after.left-before.left-40)<2&&Math.abs(after.top-before.top-15)<2,'Feedback must move and resize through real pointer input');
          await evaluate('document.querySelector("#modal-feedback .tb-workspace-minimize").click()');
          assert(await evaluate('!document.getElementById("modal-feedback").getClientRects().length&&document.getElementById("tb-restore-modal-feedback").getClientRects().length>0'),'A minimized feedback remains reachable');
          await evaluate('document.getElementById("tb-restore-modal-feedback").click();document.querySelector("#modal-feedback .tb-workspace-expand").click()');
          await waitForUi('document.getElementById("modal-feedback").getBoundingClientRect().width===innerWidth-28','Maximized feedback must fit the viewport');
          await evaluate('document.querySelector("#modal-feedback .tb-workspace-expand").click()');
          await waitForUi('document.getElementById("modal-feedback").getBoundingClientRect().width==='+after.width,'Restoring the feedback editor must restore its previous size');
          assert.equal(await evaluate('document.getElementById("input-feedback").value'),'Feedback preservado');
          await evaluate('showConfirm("Confirmar ação","Aviso de teste",()=>false)');await sleep(100);
          assert(await evaluate('getComputedStyle(document.getElementById("modal-feedback")).pointerEvents==="none"'),'Confirmation must block the background editor');
          await evaluate('closeModal("modal-confirm")');await sleep(100);
          assert.equal(await evaluate('document.getElementById("input-feedback").value'),'Feedback preservado');
          await resizeDesktop(1000,780);
          assert(await evaluate('document.getElementById("modal-feedback").getAttribute("aria-modal")==="false"'));
          await resizeDesktop(800,900);
          assert(await evaluate('document.getElementById("modal-feedback").getAttribute("aria-modal")==="true"&&document.getElementById("input-feedback").value==="Feedback preservado"'));
          await resizeDesktop(width,height);
          await evaluate('closeModal("modal-feedback")');await sleep(120);
          assert(await evaluate('activeReport.classList.contains("open")&&getComputedStyle(activeReport).pointerEvents!=="none"'),'Closing feedback must restore access to the source report');
          const point=await evaluate('(()=>{const r=activeReport.getBoundingClientRect();return{x:r.right-32,y:r.top+r.height*.6};})()');
          await evaluate('activeReport.querySelector(".modal-sheet").scrollTop=0');
          await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:point.x,y:point.y,deltaX:0,deltaY:550});
          await sleep(180);
          assert(await evaluate('activeReport.querySelector(".modal-sheet").scrollTop>100'),'Report contents remain scrollable afterward');

          const beforeDrag=await reportBounds(modalId);
          await drag('#'+modalId+' .tb-report-move',-120,12);
          const moved=await reportBounds(modalId);
          assert(Math.abs(moved.left-(beforeDrag.left-120))<2&&Math.abs(moved.top-(beforeDrag.top+12))<2,'Dragging the visible header must move the window without scrolling the report '+JSON.stringify({screen,modalId,beforeDrag,moved,bar:await evaluate('activeReport.querySelector(".tb-report-move").getBoundingClientRect().toJSON()'),css:await evaluate('activeReport.style.cssText')}));
          await evaluate('openModal('+JSON.stringify(modalId)+')');await sleep(100);
          assert(Math.abs((await reportBounds(modalId)).left-moved.left)<2,'Reopening for late report content must not reset the dragged position');
          await drag('#'+modalId+' .tb-report-move',-3000,-3000);
          const clamped=await reportBounds(modalId);
          assert(clamped.left>=14&&clamped.top>=14,'Dragging past the screen edge must keep the whole report accessible');
          await evaluate('activeReport.querySelector(".tb-report-move").focus({preventScroll:true})');
          await command('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
          await command('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
          await waitForUi('Math.abs(activeReport.getBoundingClientRect().left-'+(clamped.left+20)+')<2','Keyboard movement must settle');const keyboardBounds=await reportBounds(modalId);assert(Math.abs(keyboardBounds.left-clamped.left-20)<2,'The report must also be movable using the keyboard '+JSON.stringify({screen,modalId,clamped,keyboardBounds,focus:await evaluate('document.activeElement.outerHTML'),blocked:await evaluate('document.body.className')}));
          await drag('#'+modalId+' .tb-report-move',3000,3000);
          await resizeDesktop(1200,720);
          const resized=await reportBounds(modalId);
          assert(resized.left>=14&&resized.top>=14&&resized.right<=1186&&resized.bottom<=706,'Resizing must retain access to the entire dragged report');
          await resizeDesktop(width,height);
          if(screenshotDir&&screen==='screen-ts-quest'){const shot=await command('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(screenshotDir,'report-drag-'+modalId+'.png'),Buffer.from(shot.data,'base64'));}
          const close=await evaluate('(()=>{const b=activeReport.querySelector(".tb-workspace-close"),r=b.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()');
          await mouseClick(close);await sleep(120);
          assert(await evaluate('!activeReport.classList.contains("open")'),'The sticky close button must remain usable after scrolling and dragging');
        }
      }
    }
    await evaluate('showScreen("screen-trainer-student");document.querySelector(\'#screen-trainer-student .header button[onclick="openFeedbackModal()"]\').click()');
    await waitForUi('!!document.querySelector("#modal-feedback.open.tb-workspace-window")','Student dashboard feedback must use the shared window');
    const generalBounds=await reportBounds('modal-feedback');
    assert(Math.abs(generalBounds.left+generalBounds.width/2-width/2)<2,'General feedback must not be pinned on the right');
    await evaluate('document.getElementById("input-feedback-title").value="Título preservado";document.querySelector("#modal-feedback .tb-workspace-minimize").click()');
    await waitForUi('document.getElementById("tb-restore-modal-feedback").getClientRects().length>0','Minimized general feedback remains available on mobile and desktop');
    await evaluate('openFeedbackModal()');
    assert(await evaluate('!document.getElementById("modal-feedback").classList.contains("tb-workspace-minimized")&&document.getElementById("input-feedback-title").value==="Título preservado"'),'Dashboard shortcut must restore the draft instead of starting a new one');
    await evaluate('closeModal("modal-feedback")');await sleep(100);
    await evaluate('TeamBullsTrainerWorkspace.openNote()');await sleep(80);
    await evaluate('document.querySelector("#tb-trainer-note-modal .tb-workspace-minimize").click();CURRENT_USER.role="student";TeamBullsTrainerWorkspace.sync()');await sleep(100);
    assert(await evaluate('!document.getElementById("tb-restore-tb-trainer-note-modal")'),'A different account must not be offered the minimized private note');
    assert(await evaluate('!document.getElementById("tb-trainer-note-modal").classList.contains("open")&&document.getElementById("tb-private-note-text").value===""'),'Private draft must be cleared when the trainer session ends');
    await evaluate('CURRENT_USER.role="trainer";TeamBullsTrainerWorkspace.sync()');



    await evaluate('showScreen("screen-ts-workout");TeamBullsTrainerWorkspace.sync();window.originalWorkouts=JSON.stringify(VIEW_STUDENT.workouts);window.originalCurrent=VIEW_STUDENT_WORKOUT;document.getElementById("tb-open-previous-workout").click()');await sleep(200);
    assert.equal(await evaluate('document.getElementById("tb-previous-workout-select").value'),'old-recent','The closest earlier protocol must be selected by date');
    assert.deepEqual(await evaluate('[...document.getElementById("tb-previous-workout-select").options].map(o=>o.value)'),['old-recent','old-early']);
    assert.equal(await evaluate('document.getElementById("tb-previous-workout-week").options.length'),8);
    assert((await evaluate('document.getElementById("tb-previous-workout-content").textContent')).includes('Agachamento'));
    assert((await evaluate('document.getElementById("tb-previous-workout-content").textContent')).includes('8–12'));
    await evaluate('document.getElementById("tb-previous-workout-week").value="2";document.getElementById("tb-previous-workout-week").dispatchEvent(new Event("change"))');
    assert((await evaluate('document.getElementById("tb-previous-workout-content").textContent')).includes('6–8'));
    assert(await evaluate('JSON.stringify(VIEW_STUDENT.workouts)===originalWorkouts&&VIEW_STUDENT_WORKOUT===originalCurrent'),'Comparing a prior protocol cannot modify either prescription or the current editor context');
    await evaluate('closeModal("tb-trainer-previous-workout-modal")');await sleep(100);
    await evaluate('CURRENT_USER.role="student"');assert.equal(await evaluate('TeamBullsTrainerWorkspace.openPreviousWorkout()'),false);await evaluate('CURRENT_USER.role="trainer"');

    for(const [type,label] of [['protocol_start','Início dos protocolos'],['protocol_return','Retorno aos protocolos']]){
      const priorScreen=await evaluate('({id:document.querySelector(".screen.active").id,key:history.state.key})');
      await evaluate('showScreen("screen-ts-quest")');
      await waitForUi('document.querySelector(".screen.active").id==="screen-ts-quest"'+(priorScreen.id==='screen-ts-quest'?'':'&&history.state.key!=='+JSON.stringify(priorScreen.key)),'Returning to reports must settle before clicking another feedback');
      await evaluate('openFeedbackModal("extra")');
      await waitForUi('document.getElementById("modal-feedback").classList.contains("open")','The feedback editor must be ready before selection');
      await evaluate('document.getElementById("input-feedback-type").value='+JSON.stringify(type)+';document.getElementById("input-feedback-type").dispatchEvent(new Event("change"))');
      assert.equal(await evaluate('document.getElementById("input-feedback-title").value'),label);
      assert.equal(await evaluate('document.getElementById("modal-feedback-title").textContent'),label);
      if(type==='protocol_return'){
        await evaluate('document.getElementById("input-feedback-title").value="Seu retorno à consultoria";document.getElementById("input-feedback-type").value="extra";syncFeedbackEditorType();document.getElementById("input-feedback-type").value="protocol_return";syncFeedbackEditorType()');
        assert.equal(await evaluate('document.getElementById("input-feedback-title").value'),'Seu retorno à consultoria','Keep a custom title when changing feedback category');
      }
      const before=await evaluate('feedbackWrites.length');
      await evaluate('document.getElementById("input-feedback").value="Orientação privada para a próxima etapa";failWrites=true;document.querySelector("#modal-feedback .btn-primary").click()');await sleep(60);
      assert.equal(await evaluate('feedbackWrites.length'),before);
      assert(await evaluate('document.getElementById("modal-feedback").classList.contains("open")&&!document.querySelector("#modal-feedback .btn-primary").disabled'),'Failed send must preserve the editor and allow retry '+JSON.stringify({width,type,state:await evaluate('({open:document.getElementById("modal-feedback").classList.contains("open"),disabled:document.querySelector("#modal-feedback .btn-primary").disabled,locks:[...ACTION_LOCKS],alerts:alerts.slice(-4),errors:window.errors,writes:feedbackWrites.length})')}));
      assert.equal(await evaluate('document.getElementById("input-feedback-type").value'),type);
      assert.equal(await evaluate('document.getElementById("input-feedback").value'),'Orientação privada para a próxima etapa');
      if(screenshotDir){const shot=await command('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(screenshotDir,'feedback-'+type+'-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await evaluate('failWrites=false;document.querySelector("#modal-feedback .btn-primary").click()');
      await waitForUi('feedbackWrites.length==='+String(before+1)+'&&!document.getElementById("modal-feedback").classList.contains("open")','Feedback send must finish and close only its editor');
      const payload=await evaluate('feedbackWrites.at(-1)');
      assert.equal(payload.feedbackType,'extra','Store the new categories using the type already allowed by current Firebase rules');
      assert.equal(payload.feedbackCategory,type);assert.equal(payload.protocolCycle,0);assert.equal(payload.protocolStartDate,'');
      await evaluate('showFeedbackBanner("fixture",feedbackWrites.at(-1))');
      assert.equal(await evaluate('document.getElementById("feedback-banner-label").textContent'),payload.title,'The student must see the correct feedback title');
      await evaluate('TeamBullsTrainerFeedbackArchive.open()');
      await waitForUi('!!document.querySelector(\'[data-tb-open-feedback="'+payload.id+'"]\')','The saved feedback must appear in trainer history');
      const card=await evaluate('document.querySelector(\'[data-tb-open-feedback="'+payload.id+'"]\').closest("article").textContent');
      assert(card.includes(label)&&card.includes(payload.title),'History must preserve both the category and the trainer title');
      await evaluate('document.querySelector(\'[data-tb-open-feedback="'+payload.id+'"]\').click()');await sleep(60);
      assert((await evaluate('document.getElementById("tb-feedback-detail-meta").textContent')).includes(label));
      const detailKey=await evaluate('history.state.key');
      await evaluate('closeModal("modal-trainer-feedback-detail")');
      await waitForUi('!document.getElementById("modal-trainer-feedback-detail").classList.contains("open")&&history.state.key!=='+JSON.stringify(detailKey),'Closing the detail must settle navigation before opening the next editor');
    }

    assert.deepEqual(await evaluate('window.errors'),[]);results.push({width,height});
  }
  await command('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?late-reference=1'});
  for(let i=0;i<60;i++){if(await evaluate('location.search.includes("late-reference")&&document.readyState==="complete"&&!!window.TeamBullsTrainerWorkspace&&!!window.TeamBullsNavigation'))break;await sleep(50);}
  await sleep(150);
  assert(await evaluate('document.getElementById("modal-weekly-checkin-view").classList.contains("open")'),'Loading the workspace after a report opened must preserve that report');
  assert.deepEqual(await evaluate('window.errors'),[]);
  console.log('PASS real click flows on mobile/desktop: photo selection/close/download/late thumbnail, nested weekly/questionnaire close/back with preserved scroll, focus and history, chronological comparison, catalog failure+retry, delete confirmation, technique save and full diet-day copy with replacement, retry, new-day scheduling and stacked trainer photo/draft/editor windows, prior-protocol comparison across eight weeks, contextual report placement, bounded pointer/keyboard dragging, resize and report wheel scrolling after closing contextual feedback with confirmation protection, plus protocol start/return feedback saved with current-rule compatibility, retry, custom titles, student banner and trainer history.');
} finally {
  if(socket?.readyState===1){try{await command('Browser.close');}catch{}socket.close();}
  chrome.kill();
  server.close();
  // Only the randomly created isolated Chrome profile is disposable.
  if(path.dirname(profile)===os.tmpdir()&&path.basename(profile).startsWith('tb-login-css-')){
    for(let i=0;i<8;i++){try{fs.rmSync(profile,{recursive:true,force:true});break;}catch{await sleep(150);}}
  }
}
