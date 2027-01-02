import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const core=fs.readFileSync('app_v10_10_9_core.js','utf8').replace(/\r\n/g,'\n');
const config=fs.readFileSync('config_v10_7.js','utf8').replace(/\r\n/g,'\n');
const viewport=fs.readFileSync('viewport_v10_10_9.js','utf8').replace(/\r\n/g,'\n');
const between=(text,start,end)=>text.slice(text.indexOf(start),text.indexOf(end,text.indexOf(start)));
const sdkState=between(core,'const SDK_LOAD_PROMISES=', 'async function ensureFirebaseCore(');
const sdkCore=between(core,'async function ensureFirebaseCore(', '\nasync function ensureFirebaseReady(');
const sdkLoader=between(core,'function loadSdkOnce(', '\nensureFirebaseReady=function(');
const quiet={warn(){},error(){},log(){}};
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function clock(){
  let now=0,id=0;const jobs=new Map();
  const set=(fn,ms=0,interval=0)=>{jobs.set(++id,{fn,at:now+ms,interval});return id;};
  return {setTimeout:set,clearTimeout:key=>jobs.delete(key),setInterval:(fn,ms)=>set(fn,ms,ms),clearInterval:key=>jobs.delete(key),
    requestAnimationFrame:fn=>set(fn,16),get now(){return now;},get pending(){return jobs.size;},
    async until(predicate,max=3000){
      for(let i=0;i<max;i++){
        await flush();if(predicate())return;
        const next=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
        if(!next)break;
        const [key,job]=next;jobs.delete(key);now=job.at;
        if(job.interval)jobs.set(key,{...job,at:now+job.interval});job.fn();
      }
      await flush();assert.ok(predicate(),'A inicialização não terminou dentro do limite de eventos.');
    }
  };
}
function events(){const map=new Map();return {addEventListener:(name,fn)=>{if(!map.has(name))map.set(name,[]);map.get(name).push(fn);},removeEventListener:(name,fn)=>map.set(name,(map.get(name)||[]).filter(item=>item!==fn)),dispatchEvent:event=>{for(const fn of map.get(event.type)||[])fn(event);}};}
function runtime(role='student',{initialScreen,failScript=()=>false}={}){
  const time=clock(),loaded=[],scripts=[],links=[],observers=[];let screen=initialScreen||(role==='trainer'?'screen-trainer':'screen-home');
  const body={classList:{contains:name=>name==='trainer-desktop'&&role==='trainer'}},window={...events(),TeamBulls107:{}};
  const document={...events(),visibilityState:'visible',body,documentElement:{dataset:{}},
    getElementById:()=>({}),querySelector:()=>({id:screen}),
    createElement:tag=>({tag,dataset:{},remove(){this.isConnected=false;}}),
    head:{querySelector:query=>links.find(link=>query.includes(link.href)),appendChild(node){
      if(node.tag==='link'){links.push(node);return;}
      scripts.push(node);node.isConnected=true;
      time.setTimeout(()=>{if(failScript(node.src)){node.onerror?.();return;}loaded.push(node.src);if(node.src.includes('student-home-layout-'))window.TeamBullsStudentHomeLayout={syncHotbar(){}};node.onload?.();},node.src.includes('student-home-profile-')?1100:5);
    }}
  };
  const context=vm.createContext({window,document,navigator:{onLine:true},console:quiet,localStorage:{getItem:()=>null},CURRENT_USER:{role},MODE:'cloud',...time,
    CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},MutationObserver:class{constructor(fn){observers.push(fn);}observe(){}}});
  vm.runInContext(config,context);
  return {time,loaded,scripts,window,context,change(nextRole){role=nextRole;context.CURRENT_USER={role};screen=role==='trainer'?'screen-trainer':'screen-home';for(const fn of observers)fn();}};
}

const failures=[];
async function test(name,run){try{await run();console.log('APROVADO — '+name);}catch(error){failures.push(name);console.error('FALHA — '+name+': '+error.message);}}

await test('Home conclui carga sem navegação; retomadas não duplicam scripts nem criam loop',async()=>{
  const r=runtime();await r.time.until(()=>r.loaded.length>=4);
  for(let i=0;i<20;i++)r.window.dispatchEvent({type:'pageshow'});
  await r.time.until(()=>r.window.TeamBullsRuntimeLoader.state().complete,600);
  assert.equal(r.window.TeamBullsRuntimeLoader.state().loaded,r.window.TeamBullsRuntimeLoader.state().total,'A contagem deve incluir somente módulos obrigatórios do perfil atual.');
  assert.ok(r.loaded.some(src=>src.includes('usability-checkup-')),'Suíte pós-sessão deve carregar mesmo permanecendo na Home.');
  assert.equal(r.loaded.filter(src=>src.includes('student-home-profile-')).length,1);
  assert.equal(new Set(r.loaded).size,r.loaded.length,'Eventos simultâneos não podem executar módulos duas vezes.');
  assert.ok(!r.loaded.some(src=>src.includes('trainer-workspace-')));
  assert.ok(r.loaded[0].includes('stability_')&&r.loaded[1].includes('security-hardening'));
  const count=r.loaded.length;
  for(let i=0;i<20;i++)r.window.dispatchEvent({type:'pageshow'});
  await r.time.until(()=>r.time.pending===0,100);assert.equal(r.loaded.length,count);
  r.change('trainer');await r.time.until(()=>r.window.TeamBullsRuntimeLoader.state().complete);
  assert.equal(r.window.TeamBullsRuntimeLoader.state().loaded,r.window.TeamBullsRuntimeLoader.state().total,'Módulos do aluno não podem aparecer como ausentes no perfil treinador.');
  assert.ok(r.loaded.some(src=>src.includes('trainer-workspace-')));
});

await test('Autorreparo não anuncia conclusão antes de carregar os recursos da sessão',async()=>{
  const r=runtime();await r.time.until(()=>r.loaded.length>=4);
  await r.window.TeamBullsRuntimeLoader.retry();
  assert.equal(r.window.TeamBullsRuntimeLoader.state().complete,false);
  await r.time.until(()=>r.window.TeamBullsRuntimeLoader.state().complete,600);
});

await test('Treinador carrega módulos sem esperar recursos exclusivos do aluno',async()=>{
  const r=runtime('trainer');await r.time.until(()=>r.window.TeamBullsRuntimeLoader.state().complete);
  assert.ok(r.loaded.some(src=>src.includes('trainer-workspace-')));
  assert.ok(!r.loaded.some(src=>src.includes('student-home-profile-')));
  assert.equal(r.window.TeamBullsRuntimeLoader.state().loaded,r.window.TeamBullsRuntimeLoader.state().total,'O diagnóstico deve comparar apenas módulos exigidos do treinador.');
});

await test('Módulo crítico volta a carregar sozinho quando a rede melhora na tela de acesso',async()=>{
  let attempts=0;
  const r=runtime('student',{initialScreen:'screen-auth',failScript:src=>src.includes('stability_')&&++attempts<=2});
  await r.time.until(()=>r.loaded.some(src=>src.includes('stability_')));
  assert.equal(attempts,3);
  assert.ok(!r.loaded.some(src=>src.includes('usability-checkup-')),'A tentativa não deve antecipar os módulos pós-sessão.');
});

function authWarmupFixture({loadSdk,cloudGet,online=true}={}){
  const time=clock(),values=new Map([['teamms_last_user_uid','student-a']]);
  const window=events(),document={...events(),visibilityState:'visible',getElementById:()=>null};
  const connection={...events(),type:'wifi',effectiveType:'4g'},navigator={onLine:online,connection};
  const calls={sdk:0,listener:0,reads:0};
  const context=vm.createContext({window,document,navigator,console:quiet,...time,
    Date:class extends Date{static now(){return time.now;}},auth:null,db:null,AUTH_STATE_REVISION:0,
    localStorage:{getItem:key=>values.get(key)||null},isNetworkLikeError:()=>true,
    ensureFirebaseReady(){calls.sdk++;return loadSdk?.(context,time,calls.sdk)||Promise.resolve(!!context.auth);},
    cloudGet(ref){calls.reads++;return cloudGet?.(context,time,calls.reads,ref)||Promise.resolve(null);},
    startAuthListener(){calls.listener++;}});
  vm.runInContext(between(core,'function withTimeout(', '\nfunction cloudGet('),context);
  vm.runInContext(config.slice(0,config.indexOf('\n(()=>{\n  let requested=')),context);
  return {time,values,window,document,connection,navigator,calls,context};
}

await test('SDK recupera sessão mesmo quando a segunda tentativa passa do prazo curto da interface',async()=>{
  const f=authWarmupFixture({loadSdk:(c,t,count)=>count===1?Promise.resolve(false):new Promise(resolve=>t.setTimeout(()=>{c.auth={currentUser:{uid:'student-a'}};c.db={};resolve(true);},6000))});
  let result;
  f.context.ensureFirebaseReady().then(value=>{result=value;});
  await f.time.until(()=>result!==undefined);
  assert.equal(result,false);
  assert.equal(f.time.now,3750);
  assert.equal(f.calls.listener,0);
  await f.time.until(()=>f.calls.listener===1);
  assert.equal(f.time.now,6250);
  assert.equal(f.calls.sdk,2);
  assert.equal(f.window.TeamBullsAuthWarmup.state().ready,true);
});

await test('Retomada tardia respeita decisão de usar o modo local',async()=>{
  const f=authWarmupFixture({loadSdk:(c,t,count)=>count===1?Promise.resolve(false):new Promise(resolve=>t.setTimeout(()=>{c.auth={};c.db={};resolve(true);},6000))});
  await f.time.until(()=>f.calls.sdk===2);
  f.values.set('teamms_offline_mode','guest');
  await f.time.until(()=>f.window.TeamBullsAuthWarmup.state().ready);
  assert.equal(f.calls.listener,0);
});

await test('Troca de Wi-Fi para dados móveis retoma uma sessão quando o navegador permanece online',async()=>{
  const f=authWarmupFixture({online:false});
  f.context.auth={currentUser:{uid:'student-a'}};f.context.db={};
  f.navigator.onLine=true;
  f.connection.type='cellular';f.connection.dispatchEvent({type:'change'});f.connection.dispatchEvent({type:'change'});
  await f.time.until(()=>f.calls.listener===1);
  assert.equal(f.time.now,650);
  assert.equal(f.calls.sdk,0,'SDK já carregado não deve ser baixado novamente.');
});

await test('Validação de perfil tem prazo suficiente para resposta internacional lenta',async()=>{
  const f=authWarmupFixture();let result;
  const profile={uid:'student-a',role:'student'};
  f.context.withTimeout(new Promise(resolve=>f.time.setTimeout(()=>resolve(profile),6000)),2500,'leitura do perfil').then(value=>{result=value;},error=>{result=error;});
  await f.time.until(()=>result!==undefined);
  assert.deepEqual(result,profile);
});

await test('Leitura repete apenas falha rápida, com a mesma conta e rede',async()=>{
  for(const situation of ['quick','timeout','denied','account-change','session-revision','offline','late']){
    const error={code:situation==='timeout'?'team-bulls/timeout':situation==='denied'?'permission-denied':'unavailable'};
    const f=authWarmupFixture({online:false,cloudGet:(c,t,count)=>{
      if(count>1)return Promise.resolve('confirmed');
      if(situation==='late')return new Promise((resolve,reject)=>t.setTimeout(()=>reject(error),2400));
      return Promise.reject(error);
    }});
    f.context.auth={currentUser:{uid:'student-a'}};f.context.db={};f.navigator.onLine=true;
    let result;
    f.context.cloudGet({}).then(value=>{result=value;},failure=>{result=failure;});
    if(situation==='account-change')f.time.setTimeout(()=>{f.context.auth.currentUser={uid:'student-b'};},150);
    if(situation==='session-revision')f.time.setTimeout(()=>{f.context.AUTH_STATE_REVISION++;},150);
    if(situation==='offline')f.time.setTimeout(()=>{f.navigator.onLine=false;},150);
    await f.time.until(()=>result!==undefined);
    assert.equal(f.calls.reads,situation==='quick'?2:1,situation);
    assert.equal(result,situation==='quick'?'confirmed':error,situation);
  }
});

await test('Cold start permite duas etapas de SDK sem anunciar falha antecipada',async()=>{
  const time=clock(),scripts=[],window={...events()},document={...events(),getElementById:()=>null,scripts,visibilityState:'visible',
    createElement:()=>{const node={...events(),dataset:{},isConnected:true,remove(){this.isConnected=false;}};return node;},
    head:{appendChild(node){scripts.push(node);time.setTimeout(()=>{
      if(node.src.includes('firebase-app-compat'))context.firebase={initializeApp(){},apps:[]};
      if(node.src.includes('firebase-auth-compat'))context.firebase.auth=()=>({});
      if(node.src.includes('firebase-firestore-compat'))context.firebase.firestore=()=>({});
      node.dispatchEvent({type:'load'});
    },8000);}}};
  const context=vm.createContext({window,document,navigator:{onLine:true},console:quiet,queueMicrotask,...time,localStorage:{getItem:()=>null},
    cloudGet(){},initFirebase(){vm.runInContext('auth={};db={};',context);return true;}});
  vm.runInContext('let auth=null,db=null;'+sdkState+between(core,'function withTimeout(', '\nfunction cloudGet(')+sdkCore+'let V106_FIREBASE_READY_PROMISE=null;'+sdkLoader+between(core,'ensureFirebaseReady=function(', '\n/* Cache de cálculos'),context);
  vm.runInContext(config.slice(0,config.indexOf('\n(()=>{\n  let requested=')),context);
  let result;
  vm.runInContext('ensureFirebaseReady()',context).then(value=>{result=value;});
  await time.until(()=>result!==undefined);
  assert.equal(result,true,'SDK app + auth/firestore que concluem em 16 s são válidos dentro dos limites individuais de 9 s.');
  assert.equal(time.now,16000);assert.equal(scripts.length,3,'Warmup deve compartilhar os downloads.');
});

await test('App instalado aceita um SDK oficial lento e preserva os demais prazos do Service Worker',async()=>{
  const origin='https://app.example.test',scope=origin+'/TeamBulls/';
  const sdk='https://www.gstatic.com/firebasejs/13.1.0/firebase-auth-compat.js';
  for(const name of ['sw.js','sw_47.js']){
    for(const {url,latency,expected,deadline} of [
      {url:sdk,latency:6000,expected:200,deadline:6000},
      {url:sdk,latency:9500,expected:504,deadline:8500},
      {url:scope+'assets/module-v1.0.js',latency:6000,expected:504,deadline:4500}
    ]){
      const time=clock(),listeners=new Map(),cache={match:async()=>null,put:async()=>{}};
      const self={registration:{scope},location:{origin},addEventListener:(type,listener)=>listeners.set(type,listener)};
      const context=vm.createContext({self,caches:{open:async()=>cache,keys:async()=>[]},URL,Response,Headers,AbortController,console:quiet,...time,
        fetch:(resource,{signal,mode,credentials})=>new Promise((resolve,reject)=>{
          if(url===sdk){assert.equal(resource,sdk);assert.equal(mode,'cors');assert.equal(credentials,'omit');}
          const timer=time.setTimeout(()=>resolve(new Response('script em teste')),latency);
          signal.addEventListener('abort',()=>{time.clearTimeout(timer);reject(new Error('Prazo da rede'));},{once:true});
        })});
      vm.runInContext(fs.readFileSync(name,'utf8'),context);
      const fetchEvent=listeners.get('fetch');
      fetchEvent({request:{url:sdk.replace('13.1.0','13.0.0'),method:'GET',destination:'script'},respondWith(){throw new Error('SDK fora da versão fixada');}});
      let result;
      fetchEvent({request:{url,method:'GET',destination:'script'},respondWith:response=>{Promise.resolve(response).then(value=>{result=value;});}});
      await time.until(()=>result!==undefined);
      assert.equal(result.status,expected,name);
      assert.equal(time.now,deadline,name);
    }
  }
});

await test('Carregamento incompleto do SDK pode ser tentado de novo na mesma página',async()=>{
  const time=clock(),scripts=[];let available=false,requests=0;
  const document={scripts,createElement(){return {...events(),dataset:{},remove(){scripts.splice(scripts.indexOf(this),1);}};},head:{appendChild(node){
    requests++;scripts.push(node);time.setTimeout(()=>{if(requests===2)available=true;node.dispatchEvent({type:'load'});},5);
  }}};
  const context=vm.createContext({document,...time,ready:()=>available});
  vm.runInContext(sdkState+sdkLoader,context);
  let result;const start=()=>vm.runInContext("loadSdkOnce('sdk.js',ready)",context).then(ok=>{result=ok;});
  const first=start();start();await time.until(()=>result!==undefined);await first;
  assert.equal(requests,1);assert.equal(result,false);assert.equal(scripts.length,0);
  result=undefined;start();await time.until(()=>result!==undefined);
  assert.equal(result,true);assert.equal(requests,2);
});

await test('Falha inesperada ao preparar conexão libera o botão para tentar novamente',async()=>{
  const button={disabled:false,textContent:'ACESSAR SISTEMA'},errors=[];
  const context=vm.createContext({document:{getElementById:id=>id==='btn-login'?button:{value:id==='login-email'?'aluno@example.test':'senha'}},
    navigator:{onLine:true},auth:null,prepareConnectionAttestation:async()=>{},clearAuthError(){},showAuthError:(_,message)=>errors.push(message),
    ensureFirebaseReady:async()=>{throw new Error('bootstrap indisponível');},isNetworkLikeError:()=>false});
  vm.runInContext(between(core,'async function doLogin(', '\nasync function sendPasswordReset('),context);
  await vm.runInContext('doLogin()',context).catch(()=>{});
  assert.equal(button.disabled,false);assert.equal(button.textContent,'ACESSAR SISTEMA');assert.equal(errors.length,1);
});

await test('Leitura inicial do perfil mantém um listener e o reutiliza como guarda',async()=>{
  let listenerCount=0,unsubscribeCount=0,oneShotReads=0,nextSnapshot=null,result;
  const cache=[];
  const context=vm.createContext({navigator:{onLine:true},console:quiet,PROFILE_READ_TIMEOUT_MS:2500,
    db:{collection:()=>({doc:()=>({get(){oneShotReads++;return Promise.resolve({exists:false});},onSnapshot(options,next){
      assert.equal(options.includeMetadataChanges,true,'A confirmação do servidor precisa ser observável mesmo quando os dados não mudam.');
      listenerCount++;nextSnapshot=next;return()=>unsubscribeCount++;
    }})})},
    auth:{signOut:async()=>{}},CURRENT_USER:{uid:'trainer-a',role:'trainer'},ACCESS_MODE:'trainer',
    sanitizeCachedProfile:(profile,uid)=>({...profile,uid}),cacheUserProfile:profile=>cache.push(profile),updateOfflineCredentialProfile(){},
    setTimeout,clearTimeout});
  vm.runInContext(between(core,'function withTimeout(', '\nfunction cloudGet(')+between(core,'let AUTH_HANDLED=false;', '\nlet AUTH_CALLBACK_SEEN='),context);
  vm.runInContext("getUserProfileWithRetry('trainer-a')",context).then(value=>{result=value;},error=>{result=error;});
  await flush();assert.equal(listenerCount,1);assert.equal(oneShotReads,0,'O cold start não pode abrir um get() que encerra o alvo temporário.');
  const profile=(fromCache,name='Treinador')=>({exists:true,metadata:{fromCache,hasPendingWrites:false},data:()=>({role:'trainer',name,status:'active'})});
  nextSnapshot(profile(true));await flush();assert.equal(result,undefined,'Cache isolado não deve liberar um perfil online antes da confirmação do servidor.');
  nextSnapshot(profile(false));await flush();assert.equal(result.exists,true);assert.equal(unsubscribeCount,0,'O primeiro snapshot precisa manter a escuta aberta.');
  vm.runInContext("startProfileGuard('trainer-a')",context);await flush();
  assert.equal(listenerCount,1,'A guarda permanente reutiliza a leitura inicial.');assert.equal(unsubscribeCount,0);
  nextSnapshot(profile(false,'Nome atualizado'));await flush();assert.equal(cache.at(-1).name,'Nome atualizado');
  const latest=await vm.runInContext("getUserProfileWithRetry('trainer-a')",context);
  assert.equal(latest.data().name,'Nome atualizado');assert.equal(listenerCount,1);
  await nextSnapshot(profile(true,'Em cache'));
  await assert.rejects(vm.runInContext("getUserProfileWithRetry('trainer-a')",context),/confirmação atual/);
  vm.runInContext('stopProfileGuard()',context);assert.equal(unsubscribeCount,1,'A escuta só encerra no ciclo normal de saída.');
});

await test('Cache ou escrita pendente durante queda de rede não validam o perfil',async()=>{
  let next,result;
  const context=vm.createContext({navigator:{onLine:true},console:quiet,PROFILE_READ_TIMEOUT_MS:2500,
    ACCESS_MODE:'cloud-active',setTimeout,clearTimeout,db:{collection:()=>({doc:()=>({onSnapshot(options,fn){next=fn;return()=>{};}})})}});
  vm.runInContext(between(core,'function withTimeout(', '\nfunction cloudGet(')+between(core,'let AUTH_HANDLED=false;', '\nlet AUTH_CALLBACK_SEEN='),context);
  const pending=vm.runInContext("getUserProfileWithRetry('same')",context).then(row=>{result=row?.data().role;});
  const profile=(role,metadata)=>({exists:true,metadata,data:()=>({role})});
  await next(profile('trainer',{}));await flush();
  assert.equal(result,undefined,'Uma resposta sem confirmação não libera o perfil.');
  context.navigator.onLine=false;
  await next(profile('trainer',{fromCache:true}));await flush();
  const offline=result;
  context.navigator.onLine=true;
  await next(profile('trainer',{fromCache:false,hasPendingWrites:true}));await flush();
  const unconfirmed=result;
  await next(profile('student',{fromCache:false,hasPendingWrites:false}));await pending;
  assert.equal(offline,undefined,'A queda de rede não deve liberar um perfil do cache.');
  assert.equal(unconfirmed,undefined,'Escritas pendentes não confirmam permissão.');
  assert.equal(result,'student');
});
await test('Perfil criado durante a janela inicial ausente não é rejeitado nem perde o listener',async()=>{
  const time=clock();let nextSnapshot=null,result;
  const context=vm.createContext({...time,ACCESS_MODE:'cloud-active',navigator:{onLine:true},console:quiet,PROFILE_READ_TIMEOUT_MS:2500,
    db:{collection:()=>({doc:()=>({onSnapshot(options,next){nextSnapshot=next;return()=>{};}})})}});
  vm.runInContext(between(core,'function withTimeout(', '\nfunction cloudGet(')+between(core,'let AUTH_HANDLED=false;', '\nlet AUTH_CALLBACK_SEEN='),context);
  vm.runInContext("getUserProfileWithRetry('new-trainer')",context).then(value=>{result=value;},error=>{result=error;});
  await flush();nextSnapshot({exists:false,metadata:{fromCache:false,hasPendingWrites:false},data:()=>({})});
  time.setTimeout(()=>nextSnapshot({exists:true,metadata:{fromCache:false,hasPendingWrites:false},data:()=>({role:'trainer'})}),150);
  await time.until(()=>result!==undefined);
  assert.equal(result.exists,true,'O documento criado logo após Auth deve chegar pela mesma escuta.');
  assert.equal(time.now,150,'A gravação do perfil vence a janela curta de documento ausente.');
});

await test('Senha incorreta preserva validação e libera nova tentativa sem acesso offline',async()=>{
  const button={disabled:false},errors=[];let offline=0;
  const context=vm.createContext({document:{getElementById:id=>id==='btn-login'?button:{value:'valor'}},navigator:{onLine:true},
    auth:{signInWithEmailAndPassword:async()=>{throw Object.assign(new Error('senha'),{code:'auth/invalid-credential'});}},
    prepareConnectionAttestation:async()=>{},clearAuthError(){},showAuthError:(_,message)=>errors.push(message),startAuthListener(){},startBootWatchdog(){},setLoadingMessage(){},
    withTimeout:task=>task,isNetworkLikeError:()=>false,offlineRegisteredLogin:()=>offline++});
  vm.runInContext(between(core,'async function doLogin(', '\nasync function sendPasswordReset('),context);
  await vm.runInContext('doLogin()',context);
  assert.equal(button.disabled,false);assert.equal(offline,0);assert.deepEqual(errors,['E-mail ou senha incorretos.']);
});

await test('Falha de perfil libera tela de acesso mesmo com usuário Firebase restaurado',async()=>{
  let screen='screen-loading';const state={pending:true,phase:'validating-online-profile'};
  const context=vm.createContext({state,PAGE_STARTED_AT:Date.now(),readyAccess:()=>false,processingUid:()=> 'trainer-a',
    firebaseUser:()=>({uid:'trainer-a'}),activeScreen:()=>screen,authCallbackSeen:()=>true,knownReturningSession:()=>true,
    prepareAuthFields(){},window:{TeamBullsRecovery:{reveal(){}}},committedAccess:()=>false,
    showScreen:id=>{screen=id;return true;}});
  vm.runInContext(between(viewport,'function setPending(', '\n  function profileEmail('),context);
  vm.runInContext("function bootToAuth(){showScreen('screen-auth');}",context);
  vm.runInContext(between(viewport,'    if(!showScreen.__tbSessionStable)', '    if(!doLogin.__tbSessionStable)')+between(viewport,"    if(typeof bootToAuth==='function'", "    if(typeof authTab==='function'"),context);
  vm.runInContext("showScreen('screen-auth')",context);assert.equal(screen,'screen-loading','Durante validação, a proteção visual continua ativa.');
  vm.runInContext('bootToAuth()',context);assert.equal(screen,'screen-auth','Uma falha concluída precisa permitir nova tentativa, sem exigir fechar o app.');
});

function authFixture(){
  const pending=new Map(),screens=[],calls={subscribe:0,unsubscribe:0,profiles:0,trainer:0,profileGuard:0,inactive:0,stopProfileGuard:0,deviceSaves:[]};
  let callback,onError;
  const auth={currentUser:null,onAuthStateChanged(next,error){calls.subscribe++;callback=next;onError=error;return()=>calls.unsubscribe++;}};
  const context=vm.createContext({auth,navigator:{onLine:true},console:quiet,queueMicrotask,AUTH_UNSUBSCRIBE:null,AUTH_HANDLED:false,AUTH_EXPECTED_LOCAL_SIGNOUT:false,
    window:{TeamBullsDeviceAccess:{remember(user){calls.deviceSaves.push(user.uid);return Promise.resolve(true);}}},
    CURRENT_USER:null,ACCESS_MODE:'cloud-active',document:{body:{classList:{add(){},remove(){}}}},stopProfileGuard(){calls.stopProfileGuard++;},startProfileGuard(){calls.profileGuard++;},
    enterInactiveLocalMode:async()=>{calls.inactive++;context.ACCESS_MODE='local-inactive';return true;},renderHome(){},MODE:'cloud',
    storageGet:()=>'',storageSet(){},selectLocalOwner(){},setLoadingMessage(){},restoreCachedStudentAccess:()=>false,getUserProfileWithRetry:uid=>{calls.profiles++;return new Promise((resolve,reject)=>pending.set(uid,{resolve,reject}));},
    prepareConnectionAttestation:async()=>{},cacheUserProfile(){},updateOfflineCredentialProfile(){},configureAuthPersistence(){},showScreen:screen=>screens.push(screen),renderTrainer:()=>calls.trainer++,bootToAuth:()=>screens.push('error'),isNetworkLikeError:()=>false});
  vm.runInContext(between(core,'let AUTH_CALLBACK_SEEN=', '\n/* ══════════════════════════════════════════════════\n   SCREENS'),context);
  return {context,auth,pending,screens,calls,emit(user){auth.currentUser=user;return callback(user);},error(error){onError(error);},start(){return vm.runInContext('startAuthListener()',context);}};
}
await test('Retomar app reutiliza listener; falha real permite nova assinatura',async()=>{
  const f=authFixture();f.auth.currentUser={uid:'trainer-a'};f.start();await flush();
  for(let i=0;i<20;i++)f.start();await flush();
  assert.equal(f.calls.subscribe,1);assert.equal(f.calls.profiles,1);
  assert.deepEqual(f.calls.deviceSaves,[],'O aparelho não pode lembrar acesso antes da validação do perfil.');
  f.pending.get('trainer-a').resolve({data:()=>({role:'trainer',status:'active'})});await flush();
  for(let i=0;i<20;i++)f.start();await flush();
  assert.equal(f.calls.trainer,1);assert.equal(f.calls.subscribe,1);
  assert.deepEqual(f.calls.deviceSaves,['trainer-a']);
  f.error(new Error('listener encerrado'));f.start();await flush();assert.equal(f.calls.subscribe,2);
});
await test('Conta inativa mantém a guarda de perfil sem abrir outra assinatura',async()=>{
  const f=authFixture();f.start();const login=f.emit({uid:'student-a'});await flush();
  f.pending.get('student-a').resolve({data:()=>({role:'student',status:'inactive'})});await login;await flush();
  assert.equal(f.calls.inactive,1);assert.equal(f.calls.profileGuard,1,'A leitura inicial permanece como única guarda enquanto o aluno usa o plano local.');
  assert.equal(f.calls.unsubscribe,0);
});
await test('Perfil sem função válida encerra a guarda que começou a leitura inicial',async()=>{
  const f=authFixture();f.start();const login=f.emit({uid:'unknown-a'});await flush();
  f.pending.get('unknown-a').resolve({data:()=>({role:'unknown',status:'active'})});await login;await flush();
  assert.equal(f.calls.stopProfileGuard,1,'Um perfil inválido não pode deixar uma assinatura de Firestore ociosa.');
  assert.equal(f.calls.profileGuard,0);
  assert.deepEqual(f.calls.deviceSaves,[],'Perfil sem função válida não pode salvar acesso.');
});
await test('Perfil atrasado não reabre conta anterior após saída ou troca de usuário',async()=>{
  const f=authFixture();f.start();const old=f.emit({uid:'trainer-a'});await flush();
  await f.emit(null);const current=f.emit({uid:'trainer-b'});await flush();
  f.pending.get('trainer-a').resolve({data:()=>({role:'trainer'})});await old;
  assert.equal(f.context.CURRENT_USER,null);assert.equal(f.calls.trainer,0);
  f.pending.get('trainer-b').resolve({data:()=>({role:'trainer'})});await current;await flush();
  assert.equal(f.context.CURRENT_USER.uid,'trainer-b');assert.equal(f.calls.trainer,1);
  assert.deepEqual(f.calls.deviceSaves,['trainer-b'],'Perfil atrasado de outra conta não pode salvar acesso.');
});
await test('Perfil confirmado após demora recupera os treinos do mesmo aluno',async()=>{
  const f=authFixture(),loads=[],state={uid:'student-a'};
  f.auth.currentUser={uid:'student-a'};
  Object.assign(f.context,{PROFILE_GUARD_STATE:state,CURRENT_USER:{uid:'student-a',role:'student'},ACCESS_MODE:'offline-registered',
    storageRemove(){},OFFLINE_MODE_KEY:'offline',loadCloudBackup:()=>[{id:'local-plan'}],
    populateHistoryFromWorkouts(){},hasStoredLocal:()=>false,loadCloudHome:async()=>loads.push(f.context.CURRENT_USER.uid)});
  f.context.document.getElementById=()=>null;
  vm.runInContext("resumeOfflineProfile({uid:'other'})",f.context);
  assert.equal(f.calls.profiles,0);
  vm.runInContext('resumeOfflineProfile(PROFILE_GUARD_STATE)',f.context);await flush();
  f.pending.get('student-a').resolve({data:()=>({role:'student',status:'active'})});await flush();
  assert.equal(f.context.ACCESS_MODE,'cloud-active');assert.equal(f.screens.at(-1),'screen-home');
  assert.deepEqual(loads,['student-a']);assert.equal(f.context.CLOUD_WORKOUTS[0].id,'local-plan');
});

await test('Retomada automática mantém a edição do aluno e não duplica a leitura',async()=>{
  for(const id of ['screen-diet-detail','screen-exercise','screen-my-quest']){
    const f=authFixture(),loads=[];
    f.auth.currentUser={uid:'student-a'};
    Object.assign(f.context,{CURRENT_USER:{uid:'student-a',role:'student',status:'offline'},ACCESS_MODE:'offline-registered',MODE:'local',
      activeScreenId:()=>id,storageRemove(){},OFFLINE_MODE_KEY:'offline',loadCloudBackup:()=>[{id:'local-plan'}],
      populateHistoryFromWorkouts(){},hasStoredLocal:()=>false,loadCloudHome:async()=>loads.push(f.context.CURRENT_USER.uid)});
    f.context.document.getElementById=()=>null;
    f.context.document.querySelector=selector=>selector==='.screen.active'?{id}:null;
    f.start();await flush();
    for(let i=0;i<10;i++)f.start();
    f.pending.get('student-a').resolve({data:()=>({role:'student',status:'active'})});await flush();
    assert.equal(f.context.ACCESS_MODE,'cloud-active');
    assert.equal(f.calls.profiles,1);assert.equal(f.calls.subscribe,1);
    assert.deepEqual(f.screens,[],'A volta da rede não deve tirar o aluno de '+id);
    assert.deepEqual(loads,['student-a']);
  }
});
await test('A retomada só preserva telas permitidas, na própria conta e até o fim da espera',async()=>{
  for(const [previous,initial,atConfirmation,keep] of [
    ['student-a','screen-trainer','screen-trainer',false],
    ['student-a','screen-free-meal-catalog','screen-free-meal-catalog',false],
    ['student-a','screen-ts-diet-detail','screen-ts-diet-detail',false],
    ['another','screen-diet-detail','screen-diet-detail',false],
    ['student-a','screen-diet-detail','screen-auth',false],
    ['student-a','screen-home','screen-my-quest',true]
  ]){
    const f=authFixture(),screens=f.screens;
    let screen=initial,refreshes=0;
    f.auth.currentUser={uid:'student-a'};
    Object.assign(f.context,{CURRENT_USER:{uid:previous,role:'student',status:'offline'},ACCESS_MODE:'offline-registered',MODE:'local',
      storageRemove(){},OFFLINE_MODE_KEY:'offline',loadCloudBackup:()=>[],populateHistoryFromWorkouts(){},
      openMyQuestionnaires(){refreshes++;},hasStoredLocal:()=>false,loadCloudHome:async()=>true});
    f.context.document.getElementById=()=>null;
    f.context.document.querySelector=selector=>selector==='.screen.active'?{id:screen}:null;
    f.start();await flush();screen=atConfirmation;
    f.pending.get('student-a').resolve({data:()=>({role:'student',status:'active'})});await flush();
    assert.deepEqual(screens,keep?[]:['screen-home'],initial+' → '+atConfirmation);
    assert.equal(refreshes,keep?1:0);
    assert.equal(f.calls.trainer,0);
  }
});
await test('Script defer inicia o Firebase na primeira abertura com documento interativo',async()=>{
  const scripts=[],calls=[];
  const context=vm.createContext({queueMicrotask,setTimeout,clearTimeout,document:{readyState:'interactive',scripts,
    createElement:()=>({...events(),dataset:{},remove(){}}),head:{appendChild(node){
      scripts.push(node);queueMicrotask(()=>{
        if(node.src.includes('firebase-app-compat'))context.firebase={initializeApp(){}};
        else if(node.src.includes('firebase-auth-compat'))context.firebase.auth=()=>({});
        else if(node.src.includes('firebase-firestore-compat'))context.firebase.firestore=()=>({});
        node.dispatchEvent({type:'load'});
      });
    }}}});
  const startup=between(core,"if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initApp",'\nwindow.addEventListener(\'pageshow\'');
  assert(startup.includes('DOMContentLoaded'), 'Usar o trecho de inicialização que está no script entregue.');
  context.report=ok=>calls.push(ok);
  const declarations=['SDK_LOAD_PROMISES','V106_SDK_TIMEOUT_MS','FIREBASE_CORE_TIMEOUT_MS'].map(name=>{
    const code=core.split('\n').find(line=>line.startsWith('const '+name+'='));
    assert.ok(code,name);return {offset:core.indexOf(code),code};
  });
  const phases=[...declarations,
    {offset:core.indexOf(sdkCore),code:sdkCore},
    {offset:core.indexOf(sdkLoader),code:sdkLoader},
    {offset:core.indexOf(startup),code:startup}
  ];
  assert(phases.every(phase=>phase.offset>=0));
  vm.runInContext('function initApp(){ensureFirebaseCore().then(report,()=>report(false));}\n'+phases.sort((a,b)=>a.offset-b.offset).map(phase=>phase.code).join('\n'),context);
  await flush();
  assert.deepEqual(calls,[true]);
  assert.equal(scripts.length,3);
});

await test('Falha inesperada ao criar uma tag do SDK libera nova tentativa',async()=>{
  let attempts=0,available=false;
  const context=vm.createContext({setTimeout,clearTimeout,ready:()=>available,document:{scripts:[],
    createElement(){if(++attempts===1)throw new Error('erro de criação');return {...events(),dataset:{},remove(){}};},
    head:{appendChild(node){available=true;node.dispatchEvent({type:'load'});}}}});
  vm.runInContext(sdkState+sdkLoader,context);
  const load=()=>vm.runInContext("loadSdkOnce('sdk.js',ready)",context);
  assert.equal(await load(),false);
  assert.equal(await load(),true);
  assert.equal(attempts,2);
});

await test('Login offline só abre aluno com perfil previamente validado',async()=>{
  const messages=[],selected=[];let profile=null;
  const student={uid:'owner',role:'student',status:'active',name:'Aluno de teste',email:'student@example.test'};
  const node={classList:{remove(){}}};
  const context=vm.createContext({console:quiet,offlineAttemptWait:()=>0,normalizedName:value=>value,
    offlineCredentialMap:()=>({'student@example.test':{uid:'owner',version:2,salt:'salt',verifier:'matching'}}),
    deriveOfflineVerifier:async()=> 'matching',constantTimeEqual:(a,b)=>a===b,
    showAuthError:(_,message)=>messages.push(message),clearOfflineFailures(){},loadCachedUserProfile:()=>profile,
    selectLocalOwner:uid=>selected.push(uid),localStorage:{setItem(){},removeItem(){}},OFFLINE_MODE_KEY:'offline',
    MODE:'cloud',ACCESS_MODE:'cloud-active',INACTIVE_UID:'',INACTIVE_NAME:'',CURRENT_USER:null,
    document:{body:node,getElementById:()=>node},renderHome(){},showScreen(){},showToast(){}
  });
  vm.runInContext(between(core,'async function offlineRegisteredLogin(', '\nasync function loginWithSavedDeviceAccount('),context);
  const login=()=>vm.runInContext("offlineRegisteredLogin('student@example.test','password')",context);
  profile={...student,role:'trainer'};assert.equal(await login(),false);assert.match(messages.at(-1),/treinador precisa de conexão/);
  profile=null;assert.equal(await login(),false);assert.deepEqual(selected,[]);
  profile=student;assert.equal(await login(),true);assert.deepEqual(selected,['owner']);
  assert.equal(context.CURRENT_USER.role,'student');assert.equal(context.ACCESS_MODE,'offline-registered');
});

await test('Confirmação de leitura sobrevive a falha de armazenamento e ao carregamento tardio do módulo',async()=>{
  const stored=new Map(),opened=[];const nodes=new Map();let screen='screen-home',disk=true;
  const instructions=fs.readFileSync('modules/student-guidance-v10_10_9-v2.js','utf8').replace(/\r\n/g,'\n');
  const context=vm.createContext({console:quiet,CURRENT_USER:{uid:'first',role:'student'},MODE:'cloud',ACCESS_MODE:'cloud-active',
    LOCAL_OWNER_UID:'local',LOCAL_GUEST_OWNER:'guest',GENERAL_INSTRUCTIONS:{revision:34,folders:[{active:true,items:[{active:true}]}]},
    INSTRUCTIONS_PROMPT_RUNNING:false,INSTRUCTIONS_FORCED:false,INSTRUCTIONS_RETURN_SCREEN:null,NAVIGATION_SEQ:0,
    storageGet:key=>stored.get(key),storageSet:(key,value)=>disk&&(stored.set(key,value),true),
    document:{querySelector:()=>({id:screen}),getElementById:id=>nodes.get(id)||null},
    loadGeneralInstructions:async()=>{},beginAsyncNavigation:()=>++context.NAVIGATION_SEQ,isNavigationCurrent:seq=>context.NAVIGATION_SEQ===seq,
    renderInstructions(){},renderHome(){},goHome(){screen='screen-home';},setTimeout(){},
    showScreen:id=>{screen=id;opened.push(id);}});
  vm.runInContext(between(core,'function activeScreenId(){','\nfunction instructionVideoAction('),context);
  const prompt=()=>vm.runInContext('maybePromptInitialInstructions()',context);
  const ack=()=>vm.runInContext('acknowledgeInstructions()',context);
  await prompt();ack();
  assert.equal(stored.get('team_bulls_instruction_ack_first'),'34');
  vm.runInContext("let forcedPromptToken='';const STATIC_REVISION='nutrition-stretch-2',ACK_PREFIX='team_bulls_instruction_ack_v2_';"+between(instructions,'function instructionIdentity(){','\n  function stretchPageHtml(')+'patchInstructionPrompt();',context);
  await prompt();assert.equal(opened.length,1,'A extensão aceita uma leitura confirmada antes de carregar.');
  context.CURRENT_USER={uid:'second',role:'student'};disk=false;
  await prompt();assert.equal(opened.length,2,'O recibo de outro aluno não dispensa a leitura.');
  ack();await prompt();await prompt();assert.equal(opened.length,2,'Recibo em memória evita o ciclo quando o disco recusa gravação.');
  context.CURRENT_USER={uid:'third',role:'student'};context.MODE='local';context.ACCESS_MODE='offline-registered';
  await prompt();assert.equal(opened.length,2,'A leitura inicial não bloqueia o plano já salvo no aparelho.');
});

await test('Dieta de uma conta anterior é descartada ao trocar de sessão',async()=>{
  let deliver,renders=0;
  const context=vm.createContext({MODE:'cloud',CURRENT_USER:{uid:'old'},LOCAL_OWNER_UID:'old',
    DIET_CONTEXT:{targetUid:'new'},DIET_DOCUMENT:{plans:[{id:'new-plan'}]},
    beginAsyncNavigation:()=>1,isNavigationCurrent:()=>true,
    loadDietDocument:()=>new Promise(resolve=>{deliver=resolve;}),renderDietList(){renders++;}});
  vm.runInContext(between(core,'async function openMeals(){','\nasync function openDietDetail('),context);
  const pending=vm.runInContext('openMeals()',context);context.CURRENT_USER={uid:'new'};
  deliver({plans:[{id:'old-plan'}]});await pending;
  assert.equal(context.DIET_DOCUMENT.plans[0].id,'new-plan');assert.equal(renders,0);
});
if(failures.length)process.exitCode=1;
