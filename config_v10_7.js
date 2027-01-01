/* Configuração pública Team Bulls v10.10.61 — conclusão do runtime e retomada estável da sessão.
   A chave do App Check/reCAPTCHA Enterprise é pública por definição.
   Não coloque senhas, chaves privadas ou credenciais administrativas aqui. */
window.TEAM_BULLS_PUBLIC_CONFIG=Object.freeze({
  appCheckSiteKey: ['6Lc3','U28t','AAAA','AB6q','yxP8','GauR','DCg-','4ADi','y8oY','LKXL'].join(''),
  // Chave pública em Firebase Console > Configurações > Cloud Messaging > Web Push.
  webPushVapidKey: ''
});

if('caches' in window){
  caches.keys().then(keys=>Promise.all(keys.filter(name=>name.startsWith('team-bulls-stretch-guide-')).map(name=>caches.delete(name)))).catch(()=>{});
}

(()=>{
  let installed=false,firebaseWarmPromise=null,coldStartRecoveryPromise=null;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const STARTUP_FIREBASE_ERROR='Sem acesso ao servidor. Use sua conta offline já validada, o modo local ou tente novamente.';
  const stored=key=>{try{return typeof storageGet==='function'?storageGet(key):localStorage.getItem(key);}catch(error){return null;}};
  const guestMode=()=>stored('teamms_offline_pref')==='1'||stored('teamms_offline_mode')==='guest';
  const restoringCloudSession=()=>{
    const uid=String(stored('teamms_last_user_uid')||'').trim();
    return !!uid&&!guestMode()&&navigator.onLine!==false;
  };
  const firebaseServices=()=>{
    try{
      if(typeof auth!=='undefined'&&auth&&typeof db!=='undefined'&&db)return{auth,db};
    }catch(error){}
    try{
      if(window.firebase?.apps?.length&&typeof window.firebase.auth==='function'&&typeof window.firebase.firestore==='function'){
        const authService=window.firebase.auth(),firestoreService=window.firebase.firestore();
        if(authService&&firestoreService)return{auth:authService,db:firestoreService};
      }
    }catch(error){}
    return null;
  };
  const firebaseReady=()=>!!firebaseServices();
  const optimizeLocalPersistence=()=>{
    try{
      const services=firebaseServices();
      if(!services||typeof firebase==='undefined'||typeof firebase.auth!=='function')return false;
      const instance=services.auth,local=firebase.auth?.Auth?.Persistence?.LOCAL;
      if(!instance?.setPersistence||!local||instance.setPersistence.__tbLocalPersistenceFast101056)return false;
      const base=instance.setPersistence.bind(instance);
      let localApplied=!!window.TeamBullsAuthPersistence?.state?.().applied,localPending=null;
      const wrapped=function(mode){
        if(mode!==local)return base(mode);
        if(localApplied)return Promise.resolve();
        if(localPending)return localPending;
        localPending=Promise.resolve(base(mode)).then(value=>{localApplied=true;return value;}).finally(()=>{localPending=null;});
        return localPending;
      };
      wrapped.__tbLocalPersistenceFast101056=true;
      instance.setPersistence=wrapped;
      return true;
    }catch(error){return false;}
  };
  const warmFirebase=()=>{
    if(navigator.onLine===false)return Promise.resolve(false);
    if(firebaseReady()){optimizeLocalPersistence();return Promise.resolve(true);}
    if(firebaseWarmPromise)return firebaseWarmPromise;
    if(typeof ensureFirebaseReady!=='function')return Promise.resolve(false);
    firebaseWarmPromise=Promise.resolve().then(()=>ensureFirebaseReady()).then(ok=>{if(ok)optimizeLocalPersistence();return !!ok;}).catch(()=>false).finally(()=>{firebaseWarmPromise=null;});
    return firebaseWarmPromise;
  };
  const hasStartupFirebaseError=()=>{
    const error=document.getElementById('login-error');
    return !!error&&String(error.textContent||'').includes('Sem acesso ao servidor');
  };
  const clearStartupFirebaseError=()=>{
    const error=document.getElementById('login-error');
    if(!error||!String(error.textContent||'').includes('Sem acesso ao servidor'))return false;
    if(typeof clearAuthError==='function')clearAuthError('login-error');
    else{error.textContent='';error.classList.remove('show');}
    return true;
  };
  const shouldRecoverColdStart=()=>navigator.onLine!==false&&!guestMode()&&(restoringCloudSession()||hasStartupFirebaseError());
  const resumeReadySession=()=>{
    optimizeLocalPersistence();
    if(!shouldRecoverColdStart())return false;
    clearStartupFirebaseError();
    if(typeof setLoadingMessage==='function')setLoadingMessage('verificando sessão...');
    if(typeof startAuthListener==='function')startAuthListener();
    return true;
  };
  const recoverColdStartFirebase=(reason='resume')=>{
    if(!shouldRecoverColdStart())return Promise.resolve(false);
    if(firebaseReady()){
      try{return Promise.resolve(resumeReadySession());}catch(error){return Promise.resolve(false);}
    }
    if(coldStartRecoveryPromise)return coldStartRecoveryPromise;
    if(typeof ensureFirebaseReady!=='function')return Promise.resolve(false);
    coldStartRecoveryPromise=Promise.resolve().then(()=>ensureFirebaseReady()).then(ok=>!!ok&&resumeReadySession())
      .catch(error=>{console.warn('[Team Bulls] Retomada do Firebase após cold start continuará disponível.',reason,error?.code||error?.message||error);return false;}).finally(()=>{coldStartRecoveryPromise=null;});
    return coldStartRecoveryPromise;
  };
  const patch=()=>{
    if(installed)return true;
    if(typeof withTimeout!=='function'||typeof ensureFirebaseReady!=='function'||typeof cloudGet!=='function')return false;
    installed=true;
    if(typeof startBootWatchdog==='function'&&!startBootWatchdog.__tbMobileSessionRestore){
      const wrapped=function(){
        BOOT_SETTLED=false;clearTimeout(BOOT_WATCHDOG);clearTimeout(AUTH_UI_FALLBACK_TIMER);
        const restoring=restoringCloudSession(),authDelay=restoring?4200:700,hardDelay=restoring?8500:4600;
        AUTH_UI_FALLBACK_TIMER=setTimeout(()=>{if(BOOT_SETTLED||!document.getElementById('screen-loading')?.classList.contains('active'))return;showScreen('screen-auth');if(restoring)window.TeamBullsRecovery?.reveal?.('A sessão está levando mais tempo que o normal para ser restaurada. Você pode aguardar ou entrar novamente.');},authDelay);
        BOOT_WATCHDOG=setTimeout(()=>{if(BOOT_SETTLED||!document.getElementById('screen-loading')?.classList.contains('active'))return;AUTH_HANDLED=false;showScreen('screen-auth');window.TeamBullsRecovery?.reveal?.('A conexão ainda está sendo conferida. A tela de acesso foi liberada sem apagar seus dados locais.');},hardDelay);
      };wrapped.__tbMobileSessionRestore=true;startBootWatchdog=wrapped;
    }
    if(!withTimeout.__tbFirebaseResilience){
      const base=withTimeout;
      const wrapped=function(task,ms,label='operação'){
        let limit=Math.max(250,Number(ms)||10000);
        if(label==='Firebase')limit=Math.max(limit,21000);
        // O core limita cada etapa do SDK. Não cortar a soma app + auth/firestore.
        else if(label==='App Check')limit=Math.min(limit,2500);
        else if(label==='login')limit=Math.min(limit,12000);
        // A guarda espera o perfil confirmado pelo servidor, inclusive em redes de alta latência.
        else if(label==='leitura do perfil')limit=Math.max(limit,8000);
        return base(task,limit,label);
      };
      wrapped.__tbFirebaseResilience=true;withTimeout=wrapped;
    }
    if(typeof bootToAuth==='function'&&!bootToAuth.__tbColdStartFirebaseRecovery){
      const base=bootToAuth;
      const wrapped=function(message){
        const result=base.apply(this,arguments);
        if(String(message||'')===STARTUP_FIREBASE_ERROR&&navigator.onLine!==false)setTimeout(()=>recoverColdStartFirebase('boot-failover'),0);
        return result;
      };
      wrapped.__tbColdStartFirebaseRecovery=true;bootToAuth=wrapped;
    }
    if(typeof initOptionalAppCheck==='function'&&!initOptionalAppCheck.__tbEnterpriseProvider){const legacy=initOptionalAppCheck;const wrapped=async function(){const key=String(typeof CFG!=='undefined'&&CFG.appCheckSiteKey||'').trim();if(!key||typeof firebase==='undefined')return false;try{const ok=await loadSdkOnce('https://www.gstatic.com/firebasejs/13.1.0/firebase-app-check-compat.js',()=>typeof firebase.appCheck==='function');if(!ok)return false;const Provider=firebase.appCheck?.ReCaptchaEnterpriseProvider;if(typeof Provider==='function'){firebase.appCheck().activate(new Provider(key),true);return true;}return await legacy();}catch(error){const message=String(error?.message||error||'').toLowerCase();if(message.includes('already')&&message.includes('activ'))return true;console.warn('App Check Enterprise não iniciado',error);return false;}};wrapped.__tbEnterpriseProvider=true;initOptionalAppCheck=wrapped;}
    if(typeof ensureFirebaseReady==='function'&&!ensureFirebaseReady.__tbRetry){
      const base=ensureFirebaseReady;let readinessPromise=null,retryPromise=null;
      const waitForRetry=()=>withTimeout(retryPromise,3500,'retomar conexão segura').catch(()=>false);
      const wrapped=function(){
        if(firebaseReady()){optimizeLocalPersistence();return Promise.resolve(true);}
        if(readinessPromise)return readinessPromise;
        if(retryPromise)return waitForRetry();
        readinessPromise=(async()=>{
          const first=await Promise.resolve().then(base).catch(()=>false);
          if(first){optimizeLocalPersistence();return true;}
          if(navigator.onLine===false)return false;
          await delay(250);
          if(navigator.onLine===false)return false;
          // O prazo curto libera a interface; a tentativa compartilhada ainda
          // pode concluir a inicialização nos limites de carregamento do SDK.
          let timedOut=false;
          retryPromise=Promise.resolve().then(base).then(ok=>{
            if(ok){if(timedOut)resumeReadySession();else optimizeLocalPersistence();}
            return !!ok;
          }).catch(()=>false).finally(()=>{retryPromise=null;});
          return waitForRetry().then(ok=>{timedOut=!ok;return ok;});
        })().finally(()=>{readinessPromise=null;});
        return readinessPromise;
      };
      wrapped.__tbRetry=true;ensureFirebaseReady=wrapped;
    }
    if(typeof cloudGet==='function'&&!cloudGet.__tbRetry){
      const base=cloudGet;
      const service=()=>typeof auth!=='undefined'?auth:null;
      const revision=()=>typeof AUTH_STATE_REVISION!=='undefined'?AUTH_STATE_REVISION:null;
      const wrapped=async function(reference,label='consulta'){
        const started=Date.now(),originalAuth=service(),uid=originalAuth?.currentUser?.uid,originalRevision=revision();
        const sameSession=()=>service()===originalAuth&&originalAuth?.currentUser?.uid===uid&&revision()===originalRevision;
        try{return await base(reference,label);}catch(error){
          const code=String(error?.code||'').toLowerCase();
          const terminal=/permission-denied|unauthenticated|resource-exhausted/.test(code);
          const stillRunning=code==='team-bulls/timeout'||(typeof isFirestoreClientInternalFailure==='function'&&isFirestoreClientInternalFailure(error));
          if(terminal||stillRunning||Date.now()-started>2000||!sameSession()||navigator.onLine===false||typeof isNetworkLikeError!=='function'||!isNetworkLikeError(error))throw error;
          await delay(400);
          if(!sameSession()||navigator.onLine===false)throw error;
          return base(reference,label+' · nova tentativa');
        }
      };
      wrapped.__tbRetry=true;cloudGet=wrapped;
    }
    return true;
  };
  const installAndWarm=()=>{const ok=patch();if(ok)setTimeout(()=>warmFirebase(),0);return ok;};
  const resume=reason=>{installAndWarm();setTimeout(()=>recoverColdStartFirebase(reason),0);};
  const markLoginProgress=()=>{
    const btn=document.getElementById('btn-login');
    setTimeout(()=>{if(btn?.disabled&&btn.textContent==='ENTRANDO...')btn.textContent='VALIDANDO CONEXÃO...';},2200);
    setTimeout(()=>{if(btn?.disabled&&(btn.textContent==='ENTRANDO...'||btn.textContent==='VALIDANDO CONEXÃO...'||btn.textContent==='CONECTANDO...'))btn.textContent='CONEXÃO LENTA...';},6500);
  };
  installAndWarm();
  document.addEventListener('DOMContentLoaded',installAndWarm,{once:true});
  window.addEventListener('load',()=>{resume('load');},{once:true});
  window.addEventListener('pageshow',()=>resume('pageshow'),{passive:true});
  window.addEventListener('online',()=>resume('online'),{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resume('visible');},{passive:true});
  const connection=navigator.connection;
  const linkType=()=>[connection?.type,connection?.effectiveType].filter(Boolean).join('|');
  let lastLink=linkType(),linkTimer=0;
  connection?.addEventListener?.('change',()=>{
    const next=linkType();
    if(!next||next===lastLink)return;
    lastLink=next;clearTimeout(linkTimer);
    linkTimer=setTimeout(()=>{if(document.visibilityState!=='hidden'&&navigator.onLine!==false)resume('connection-change');},650);
  },{passive:true});
  document.addEventListener('click',event=>{if(event.target?.closest?.('#btn-login'))markLoginProgress();},true);
  window.TeamBullsAuthWarmup=Object.freeze({version:'10.10.61-authwarm4',warm:warmFirebase,recover:recoverColdStartFirebase,state:()=>({installed,warming:!!firebaseWarmPromise,recovering:!!coldStartRecoveryPromise,ready:firebaseReady()})});
})();

(()=>{
  let requested=false,deferredStarted=false,deferredComplete=false,completedRole='',studentPriorityStarted=false,healing=false,healTimer=null,readyResolved=false,hadFailures=false,screenObserver=null,deferredPhase=false,deferredBatchCount=0,deferredEligible=[];
  let studentPriorityPromise=null,deferredScheduled=false;
  const PRELOAD_WINDOW=3;
  const DEFERRED_YIELD_EVERY=2;
  const STUDENT_YIELD_EVERY=2;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const yieldUi=()=>new Promise(resolve=>{
    if(document.visibilityState==='hidden'){setTimeout(resolve,0);return;}
    requestAnimationFrame(()=>setTimeout(resolve,0));
  });
  const criticalModules=[
    './modules/stability_v10_10_9.js?v=10.10.9&reportdate=2',
    './modules/security-hardening-v10_10_9.js?v=10.10.10-security10',
    './modules/trainer-student-administration-v10_10_71.js?v=10.10.71-studentadmin3',
    './modules/session-restore-recovery-ux-v10_10_31.js?v=10.10.31-sessionrestore1',
    './modules/exercise-video-resilience-v10_10_45.js?v=10.10.45-video2'
  ];
  const reviewModule='./modules/session-review-v10_10_80.js?v=10.10.80-sessionreview1';
  const studentPriorityModules=[
    './modules/student-home-profile-v10_10_12.js?v=10.10.45-studenthome12',
    './modules/student-home-layout-v10_10_15.js?v=10.10.21-home7',
    './modules/button-action-integrity-v10_10_38.js?v=10.10.38-buttonintegrity2',
    './modules/student-home-fast-protocol-date-v10_10_31.js?v=10.10.31-fastdates2',
    reviewModule,
    './modules/session-save-performance-v10_10_9.js?v=10.10.63-sessionperf13',
    './modules/pending-session-mutations-v10_10_34.js?v=10.10.63-pendingsession5',
    './modules/week-selection-fix-v10_10_9.js?v=10.10.9-weekselection2',
    './modules/session-integrity-v10_10_39.js?v=10.10.63-sessionintegrity2',
    './modules/student-request-realtime-v10_10_32.js?v=10.10.32-studentrealtime8',
    './modules/student-weekly-report-entry-v10_10_35.js?v=10.10.35-weeklyentry3',
    './modules/pdf-export-v10_10_12.js?v=10.10.12-pdf1&fix=student1',
    './modules/student-workout-library-v10_10_24.js?v=10.10.24-workoutlibrary1',
    './modules/student-diet-compact-live-v10_10_23.js?v=10.10.23-dietcompact3',
    './modules/student-diet-layout-v10_10_24.js?v=10.10.24-dietlayout1',
    './modules/student-food-choices-v10_10_64.js?v=10.10.64-foodchoices18',
    './modules/student-hotbar-payments-v10_10_22.js?v=10.10.22-studentpay2'
  ];
  const modules=[
    './modules/destructive-actions-supply-fix-v10_10_29.js?v=10.10.29-destructive-supply3','./modules/supply-options-label-v10_10_24.js?v=10.10.24-supplylabel1','./modules/app-update-v10_10_9.js?v=10.10.9&device=local-access2&dietscroll=3','./modules/diet-scroll-fix-v10_10_9.js?v=10.10.9&scroll=stable2','./modules/modal-form-guard-v10_10_9.js?v=10.10.9&independent=2','./modules/trainer-workspace-v10_10_9.js?v=10.10.9-workspace10','./modules/cardio-timer-fix-v10_10_9.js?v=10.10.9-cardio1','./modules/global-performance-v10_10_9.js?v=10.10.9-perf2','./modules/workout-ux-fix-v10_10_9.js?v=10.10.9-workout3','./modules/desktop-performance-v10_10_9.js?v=10.10.9-desktop1','./modules/ger-bulk-v10_10_9.js?v=10.10.9-ger2','./modules/prescription-actions-layout-v10_10_9.js?v=10.10.9-actions2','./modules/prescription-propagation-v10_10_9.js?v=10.10.9-propagation2','./modules/diet-delete-fix-v10_10_9.js?v=10.10.9-dietdelete1','./modules/student-guidance-v10_10_9-v2.js?v=10.10.9-guidance6','./modules/remove-stretch-planilha-v10_10_9.js?v=10.10.9-stretchremove2','./modules/registration-integrity-v10_10_9.js?v=10.10.9-registration2','./modules/photo-quality-download-v10_10_9.js?v=10.10.9-photoquality5','./modules/heic-report-conversion-v10_10_12.js?v=10.10.12-heic4','./modules/usability-checkup-v10_10_9.js?v=10.10.21-usability36','./modules/legacy-student-link-repair-v10_10_10.js?v=10.10.10-legacy-links6','./modules/workflow-controls-v10_10_10.js?v=10.10.10-workflow6','./modules/prescription-lock-bridge-v10_10_10.js?v=10.10.10-lockbridge1','./modules/ger-lock-bridge-v10_10_10.js?v=10.10.10-gerlock1','./modules/report-photo-ux-v10_10_10.js?v=10.10.10-reportphotos6','./modules/usability-audit-v10_10_10.js?v=10.10.10-audit2','./modules/modal-stack-stability-v10_10_9.js?v=10.10.9-modal2&fix=freeze1&layers=independent2','./modules/diet-calculation-math-v10_10_9.js?v=10.10.10-dietmath1','./modules/diet-calculation-evolution-v10_10_9.js?v=10.10.10-dietcalc3','./modules/diet-portion-presets-v10_10_9.js?v=10.10.10-portions1','./modules/diet-personalization-v10_10_11.js?v=10.10.11-dietpersonal2','./modules/diet-live-calories-v10_10_11.js?v=10.10.11-dietcalories3','./modules/training-integrity-v10_10_11.js?v=10.10.11-training1','./modules/report-schedule-consistency-v10_10_11.js?v=10.10.11-reportschedule2','./modules/weekly-report-access-v10_10_28.js?v=10.10.28-weeklyaccess1','./modules/trainer-overdue-report-status-v10_10_33.js?v=10.10.33-overduestatus4','./modules/cardio-finish-alert-v10_10_11.js?v=10.10.11-cardioalert2','./modules/release-coherence-v10_10_10.js?v=10.10.12-release6','./modules/custom-food-calorie-bridge-v10_10_12.js?v=10.10.13-customfood7','./modules/trainer-diet-workspace-v10_10_11.js?v=10.10.11-dietworkspace4','./modules/diet-copy-v10_10_28.js?v=10.10.28-dietcopy2','./modules/trainer-inbox-payments-v10_10_12.js?v=10.10.12-inboxpayments8','./modules/trainer-sent-reports-v10_10_33.js?v=10.10.33-sentreports1','./modules/trainer-feedback-archive-v10_10_37.js?v=10.10.37-feedbackarchive3','./modules/trainer-billing-student-projection-v10_10_22.js?v=10.10.22-billingprojection2','./modules/trainer-food-choice-review-v10_10_74.js?v=10.10.74-trainerfood2','./modules/trainer-evolution-v10_10_75.js?v=10.10.75-evolution3',
    reviewModule,'./modules/intake-v10_10_80.js?v=10.10.80-intake1'
  ];
  const MODULE_ROOT='./modules/';
  const trainerOnlyModules=new Set([
    MODULE_ROOT+'trainer-workspace-v10_10_9.js?v=10.10.9-workspace10',
    MODULE_ROOT+'trainer-diet-workspace-v10_10_11.js?v=10.10.11-dietworkspace4',
    MODULE_ROOT+'diet-copy-v10_10_28.js?v=10.10.28-dietcopy2',
    MODULE_ROOT+'trainer-inbox-payments-v10_10_12.js?v=10.10.12-inboxpayments8',
    MODULE_ROOT+'trainer-sent-reports-v10_10_33.js?v=10.10.33-sentreports1',
    MODULE_ROOT+'trainer-feedback-archive-v10_10_37.js?v=10.10.37-feedbackarchive3',
    MODULE_ROOT+'trainer-overdue-report-status-v10_10_33.js?v=10.10.33-overduestatus4',
    MODULE_ROOT+'trainer-billing-student-projection-v10_10_22.js?v=10.10.22-billingprojection2',
    MODULE_ROOT+'trainer-food-choice-review-v10_10_74.js?v=10.10.74-trainerfood2',
    MODULE_ROOT+'trainer-evolution-v10_10_75.js?v=10.10.75-evolution3'
  ]);
  const studentExcludedModules=new Set([
    MODULE_ROOT+'ger-bulk-v10_10_9.js?v=10.10.9-ger2',
    MODULE_ROOT+'prescription-actions-layout-v10_10_9.js?v=10.10.9-actions2',
    MODULE_ROOT+'prescription-propagation-v10_10_9.js?v=10.10.9-propagation2',
    MODULE_ROOT+'diet-delete-fix-v10_10_9.js?v=10.10.9-dietdelete1',
    MODULE_ROOT+'diet-calculation-math-v10_10_9.js?v=10.10.10-dietmath1',
    MODULE_ROOT+'diet-calculation-evolution-v10_10_9.js?v=10.10.10-dietcalc3',
    MODULE_ROOT+'diet-portion-presets-v10_10_9.js?v=10.10.10-portions1',
    MODULE_ROOT+'diet-live-calories-v10_10_11.js?v=10.10.11-dietcalories3',
    MODULE_ROOT+'custom-food-calorie-bridge-v10_10_12.js?v=10.10.13-customfood7'
  ]);
  const loadedModules=new Set(),failedModules=new Set();let readyResolve=null;const ready=new Promise(resolve=>{readyResolve=resolve;});
  const activeScreen=()=>document.querySelector('.screen.active')?.id||'';
  const runtimeRole=()=>{
    try{const role=String(typeof CURRENT_USER!=='undefined'&&CURRENT_USER?.role||'');if(role==='student'||role==='trainer')return role;}catch(error){}
    const screen=activeScreen();
    if(document.body?.classList.contains('trainer-desktop')||screen==='screen-trainer'||screen.startsWith('screen-ts-'))return'trainer';
    if(document.body?.classList.contains('student-desktop'))return'student';
    return'';
  };
  const cloudStudentRuntime=()=>{
    if(runtimeRole()!=='student')return false;
    try{if(typeof MODE!=='undefined'&&MODE==='local')return false;}catch(error){}
    return true;
  };
  const roleAllowsModule=src=>{
    const role=runtimeRole();
    if(trainerOnlyModules.has(src))return role==='trainer';
    if(studentExcludedModules.has(src))return !cloudStudentRuntime();
    return true;
  };
  const activeFailures=()=>[...failedModules].filter(roleAllowsModule);
  const requiredRuntimeModules=()=>[...new Set([...criticalModules,...modules.filter(roleAllowsModule),...(studentPriorityStarted&&runtimeRole()!=='trainer'?studentPriorityModules:[])])];
  const runtimeComplete=()=>deferredComplete&&completedRole===(runtimeRole()||'shared')&&activeFailures().length===0;
  const sessionUiReady=()=>{const screen=activeScreen();return !!screen&&screen!=='screen-loading'&&screen!=='screen-auth';};
  const studentHomeActive=()=>{
    if(activeScreen()!=='screen-home'||document.body?.classList.contains('trainer-desktop'))return false;
    try{if(typeof CURRENT_USER!=='undefined'&&CURRENT_USER?.role==='trainer')return false;}catch(error){}
    return true;
  };
  const preloadModules=items=>items.forEach(src=>{if(document.head.querySelector(`link[rel="preload"][as="script"][href="${src}"]`))return;const link=document.createElement('link');link.rel='preload';link.as='script';link.href=src;document.head.appendChild(link);});
  const preloadAhead=(eligible,index)=>preloadModules(eligible.slice(Math.max(0,index),Math.max(0,index)+PRELOAD_WINDOW));
  const runtimeDetail=()=>{const required=requiredRuntimeModules();return{loaded:required.filter(src=>loadedModules.has(src)).length,total:required.length,failed:activeFailures(),screen:activeScreen(),role:runtimeRole()||'shared',studentPriority:studentPriorityStarted,complete:runtimeComplete()};};
  const emitRuntimeState=type=>{try{window.dispatchEvent(new CustomEvent(type,{detail:runtimeDetail()}));}catch(error){}};
  const markReady=()=>{
    if(activeFailures().length)return;
    // Ausência de falhas não significa que os módulos ainda não tentados estejam prontos.
    const required=requiredRuntimeModules();
    if(!required.every(src=>loadedModules.has(src)))return;
    deferredComplete=true;completedRole=runtimeRole()||'shared';document.documentElement.dataset.teamBullsRuntime='ready';
    if(!readyResolved){readyResolved=true;readyResolve?.(true);emitRuntimeState('team-bulls-runtime-ready');}else emitRuntimeState('team-bulls-runtime-state');
    if(hadFailures&&typeof showToast==='function')showToast('✓ Recursos do aplicativo sincronizados');
  };
  const loadScriptOnce=(src,timeoutMs=3200)=>{if(loadedModules.has(src))return Promise.resolve(true);return new Promise(resolve=>{const script=document.createElement('script');let settled=false;const finish=(ok,reason='')=>{if(settled)return;settled=true;clearTimeout(timer);script.onload=null;script.onerror=null;if(ok){loadedModules.add(src);failedModules.delete(src);script.dataset.tbModuleReady='1';}else{failedModules.add(src);hadFailures=true;if(script.isConnected)script.remove();}if(reason)console.warn('[Team Bulls] Extensão temporariamente indisponível:',src,reason);emitRuntimeState('team-bulls-runtime-state');resolve(ok);};script.src=src;script.async=false;script.onload=()=>finish(true);script.onerror=()=>finish(false,'erro de carregamento');const timer=setTimeout(()=>finish(false,'tempo limite'),Math.max(1200,Number(timeoutMs)||3200));document.head.appendChild(script);});};
  const moduleLoads=new Map();let healAttempts=0;
  const visible=()=>document.visibilityState!=='hidden';
  const loadScript=async(src,timeoutMs=3200,repair=false)=>{
    if(!roleAllowsModule(src))return true;
    if(loadedModules.has(src))return true;
    if(moduleLoads.has(src))return moduleLoads.get(src);
    if(failedModules.has(src)&&!repair)return false;
    const task=(async()=>{
      if(deferredPhase){const index=deferredEligible.indexOf(src);if(index>=0)preloadAhead(deferredEligible,index+1);}
      let ok=await loadScriptOnce(src,timeoutMs);
      if(!ok&&navigator.onLine&&visible()){await wait(250);if(navigator.onLine&&visible())ok=await loadScriptOnce(src,Math.max(6500,Number(timeoutMs)||3200));}
      if(!ok)console.warn('[Team Bulls] Módulo colocado na fila de autorreparo:',src);
      if(deferredPhase&&deferredEligible.includes(src)){deferredBatchCount++;if(deferredBatchCount%DEFERRED_YIELD_EVERY===0)await yieldUi();}
      return ok;
    })();
    moduleLoads.set(src,task);try{return await task;}finally{if(moduleLoads.get(src)===task)moduleLoads.delete(src);}
  };
  const scheduleHeal=(delay=1800)=>{
    if(healTimer!==null||healAttempts>=3||!activeFailures().length||!visible()||navigator.onLine===false)return;
    healTimer=setTimeout(()=>{healTimer=null;healFailedModules(false);},Math.max(400,delay)*2**healAttempts);
  };
  const healFailedModules=async(manual=true)=>{
    if(healing||!visible()||navigator.onLine===false)return false;
    const pending=activeFailures().filter(src=>sessionUiReady()||criticalModules.includes(src));
    if(!pending.length){markReady();return true;}
    if(manual){clearTimeout(healTimer);healTimer=null;healAttempts=0;}else if(healAttempts>=3)return false;
    if(!manual)healAttempts++;healing=true;preloadModules(pending.slice(0,PRELOAD_WINDOW));
    try{for(let index=0;index<pending.length;index++){if(!visible()||navigator.onLine===false)break;await loadScript(pending[index],9000,true);if((index+1)%STUDENT_YIELD_EVERY===0)await yieldUi();}}
    finally{healing=false;}
    if(activeFailures().length)scheduleHeal(5000);else{healAttempts=0;markReady();}
    return activeFailures().length===0;
  };
  const loadStudentPriority=()=>{
    if(studentPriorityPromise)return studentPriorityPromise;
    if(!studentHomeActive()||!visible())return Promise.resolve(false);
    studentPriorityStarted=true;document.documentElement.dataset.teamBullsStudentRuntime='loading';preloadModules(studentPriorityModules.slice(0,PRELOAD_WINDOW));
    studentPriorityPromise=(async()=>{
      for(let index=0;index<studentPriorityModules.length;index++){
        if(!visible()||!sessionUiReady()||runtimeRole()==='trainer')break;
        await loadScript(studentPriorityModules[index],6500);
        if((index+1)%STUDENT_YIELD_EVERY===0)await yieldUi();
      }
      try{window.TeamBullsStudentHomeLayout?.syncHotbar?.();}catch(error){}
      document.documentElement.dataset.teamBullsStudentRuntime=window.TeamBullsStudentHomeLayout?'ready':'partial';
      emitRuntimeState('team-bulls-student-runtime-ready');
      if(activeFailures().length)scheduleHeal(900);
      return !!window.TeamBullsStudentHomeLayout;
    })().finally(()=>{if(!studentPriorityModules.every(src=>loadedModules.has(src)))studentPriorityPromise=null;});
    return studentPriorityPromise;
  };
  const loadDeferred=async()=>{
    if(deferredStarted||!sessionUiReady()||!visible()||runtimeComplete())return;
    deferredStarted=true;document.documentElement.dataset.teamBullsRuntime='loading';
    try{
      if(studentHomeActive()||studentPriorityPromise)await (studentPriorityPromise||loadStudentPriority());
      if(!sessionUiReady()||!visible())return;
      deferredEligible=modules.filter(roleAllowsModule);deferredBatchCount=0;
      preloadAhead(deferredEligible,0);
      deferredPhase=true;
      try{for(const src of modules){if(!sessionUiReady()||!visible())break;await loadScript(src);}}finally{deferredPhase=false;deferredEligible=[];}
      await yieldUi();
    }finally{deferredStarted=false;}
    if(activeFailures().length){if(typeof showToast==='function')showToast('Conexão instável: alguns recursos continuam sendo finalizados automaticamente.',true);scheduleHeal(1200);}else{markReady();if(!runtimeComplete()&&visible()&&sessionUiReady())scheduleDeferred();}
  };
  const scheduleDeferred=()=>{
    if(deferredScheduled||deferredStarted||!sessionUiReady()||!visible()||runtimeComplete())return;
    deferredScheduled=true;
    const queue=()=>{deferredScheduled=false;if(!sessionUiReady()||!visible()||runtimeComplete())return;loadDeferred();};
    requestAnimationFrame(()=>setTimeout(queue,240));
  };
  const contextChanged=()=>{
    if(studentHomeActive())loadStudentPriority();
    if(sessionUiReady())scheduleDeferred();
  };
  const installSessionGate=()=>{
    if(screenObserver||typeof MutationObserver!=='function')return;
    screenObserver=new MutationObserver(contextChanged);
    [document.body,document.getElementById('screen-loading'),document.getElementById('screen-auth'),document.getElementById('screen-home'),document.getElementById('screen-trainer')].filter(Boolean).forEach(node=>screenObserver.observe(node,{attributes:true,attributeFilter:['class']}));
    window.addEventListener('pageshow',contextChanged,{passive:true});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')contextChanged();},{passive:true});
  };
  const load=async()=>{if(requested)return;requested=true;for(const src of criticalModules)await loadScript(src,6500);installSessionGate();contextChanged();scheduleHeal();};
  preloadModules(criticalModules);
  window.TeamBullsRuntimePerformance=Object.freeze({version:'10.10.61-startup13',context:'role-aware-low-contention'});
  window.TeamBullsRuntimeLoader=Object.freeze({version:'10.10.61-startup13',ready,state:runtimeDetail,retry:healFailedModules,student:loadStudentPriority});
  window.addEventListener('online',()=>{healAttempts=0;scheduleHeal(500);contextChanged();});document.addEventListener('visibilitychange',()=>{if(visible()){healAttempts=0;scheduleHeal(700);}else{clearTimeout(healTimer);healTimer=null;}});window.addEventListener('pageshow',()=>{healAttempts=0;scheduleHeal(900);});if(window.TeamBulls107)load();else window.addEventListener('team-bulls-v107-ready',load,{once:true});
})();
