// Sem arquivos reais. Cada leitura pode terminar depois da troca de contexto.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const core=readFileSync('app_v10_10_9_core.js','utf8');
const moduleSource=readFileSync('modules/report-photo-ux-v10_10_10.js','utf8');
function section(start,end){
  const a=core.indexOf(start),b=core.indexOf(end,a);
  assert(a!==-1&&b>a);
  return core.slice(a,b);
}
const code=section('const photoObservers=new WeakMap();','const jsArg=')+
  section('function capturePhotoReadContext(','async function openPhotoView(pid,readonly,reportRecord)');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const scenarios={
  'sessão renovada':state=>state.AUTH_STATE_REVISION++,
  'outro aluno':state=>state.VIEW_STUDENT={uid:'outro'},
  'outro perfil':state=>state.CURRENT_USER.role='student',
  'conta desconectada':state=>state.auth.currentUser=null,
  'mesma conta e aluno':()=>{}
};
let failures=0;
for(const [name,change] of Object.entries(scenarios)){
  const allowed=name==='mesma conta e aluno';
  const record={id:'a',userId:'aluno',checkinId:'semanal'};
  let finish,click,opened=0;
  const src=new Promise(resolve=>{finish=resolve;});
  const image={dataset:{photoId:'a',photoRecord:'progress'},isConnected:true};
  const button={dataset:{tbReportPhoto:'a'},addEventListener(type,handler){click=handler;}};
  const grid={isConnected:true,closest:()=>({classList:{contains:()=>true}}),
    contains:node=>node===image||node===button,querySelectorAll:selector=>selector.startsWith('img')?[image]:[button]};
  const el={innerHTML:''};
  const state=vm.createContext({
    CURRENT_USER:{uid:'coach',role:'trainer'},auth:{currentUser:{uid:'coach'}},VIEW_STUDENT:{uid:'aluno'},
    AUTH_STATE_REVISION:1,NAVIGATION_SEQ:1,PHOTOS_CACHE:[record],PHOTOS_CACHE_UID:'aluno',
    PHOTO_VIEW_REPORT_RECORD:null,PHOTO_VIEW_REQUEST:0,CUR_PHOTO_ID:null,
    window:{},console,document:{head:{appendChild(){}},createElement:()=>({}),getElementById:id=>
      id==='checkin-view-photo-grid'?grid:id==='weekly-checkin-view-body'?el:null},
    resolvePhotoSource:()=>src,openModal(){},viewWeeklyCheckin(){},WEEKLY_CHECKINS:[{id:'semanal',studentId:'aluno'}],
    reportLinkedPhotoIds:()=>['a'],reportAnswerRows:()=>'',attachReportDetailDates(){},fmt:()=>'',esc:String,
    firebase:{},db:{collection:()=>({doc:()=>({})})},cloudGet:async()=>({id:'a',exists:true,data:()=>record})
  });
  vm.runInContext(code+'\n'+moduleSource,state);
  state.openPhotoView=()=>opened++;
  await state.viewWeeklyCheckin('semanal');
  assert.equal(typeof click,'function');
  const context=state.beginPhotoViewRequest(record,'a',true);
  assert(state.photoViewRequestCurrent(context));
  change(state);
  finish('data:,teste');
  await tick();
  click();
  const outcome=[!!image.src,state.photoViewRequestCurrent(context),opened===1];
  if(outcome.some(ok=>ok!==allowed))failures++;
  console.log(name,{miniatura:outcome[0],original:outcome[1],clique:outcome[2]});
}
assert.equal(failures,0,'Uma foto só pode carregar e abrir no contexto de origem');
