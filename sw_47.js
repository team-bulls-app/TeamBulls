/* Team Bulls v10.10.9 — Service Worker estável e atualização sem reinstalação. */
'use strict';

const APP_VERSION='10.10.9';
const BUILD_REVISION=2027010204;
const CACHE_REVISION='studentaccess2';
const CACHE_HOTFIX='heic-recovery1-photo-memory1';
const CACHE_TAG=`${APP_VERSION.replace(/\./g,'-')}-${CACHE_REVISION}-${CACHE_HOTFIX}-${BUILD_REVISION}`;
const SHELL_CACHE=`team-bulls-shell-${CACHE_TAG}`;
const RUNTIME_CACHE=`team-bulls-runtime-${CACHE_TAG}`;
const AUDIO_CACHE_NAME='team-bulls-v9-5-security-audio';
const CACHE_PREFIX='team-bulls-';
const NETWORK_TIMEOUT_MS=4500;
const FIREBASE_SDK_NETWORK_TIMEOUT_MS=8500;
const MUTABLE_NETWORK_TIMEOUT_MS=3500;
const NAVIGATION_REFRESH_TIMEOUT_MS=4500;
const AUDIO_NETWORK_TIMEOUT_MS=2500;
const SHELL_ITEM_TIMEOUT_MS=3000;
const SHELL_FETCH_CONCURRENCY=4;
const OPTIONAL_FETCH_CONCURRENCY=2;
const AUDIO_NAME_PATTERN=/^team-bulls-music-[a-z0-9-]+\.mp3$/i;

/*
 * Mantém o catálogo offline canônico do app. Ele continua disponível para
 * reaquecimento explícito, mas não é baixado inteiro durante a ativação.
 */
const REQUIRED_SHELL=[
  './assets/fonts/team-bulls.css?v=1',
  './modules/session-review-v10_10_80.js?v=10.10.80-sessionreview1','./modules/intake-v10_10_80.js?v=10.10.80-intake1','./modules/intake-form-v10_10_80.js?v=10.10.80-intake1','./modules/student-food-choices-v10_10_64.js?v=10.10.64-foodchoices20','./modules/student-training-calendar-v10_10_70.js?v=10.10.70-guided-calendar16','./modules/foreground-write-resilience-v10_10_50.js?v=10.10.50-foregroundwrite5',
  './modules/workflow-model-v10_10_71.js?v=10.10.72-workflowmodel3',
  './modules/workflow-storage-v10_10_71.js?v=10.10.71-workflowstorage6',
  './modules/workflow-sync-v10_10_71.js?v=10.10.72-workflowsync12',
  './modules/workflow-drafts-v10_10_71.js?v=10.10.71-workflowdrafts9',
  './modules/cloud-drafts-v10_10_77.js?v=10.10.77-cloud4',
  './modules/sync-health-v10_10_77.js?v=10.10.77-health4',
  './modules/session-monitor-v10_10_78.js?v=10.10.78-monitor1',
  './modules/templates-economy-v10_10_78.js?v=10.10.78-tools1',
  './modules/plan-history-v10_10_78.js?v=10.10.78-history1',
  './modules/trainer-calendar-v10_10_77.js?v=10.10.77-calendar4',
  './modules/prescription-workflow-v10_10_71.js?v=10.10.72-prescriptionworkflow2',
  './modules/isometry-series-timer-v10_10_71.js?v=10.10.71-isometrytimer2',
  './modules/feedback-video-tools-v10_10_72.js?v=10.10.72-videotools1',
  './modules/feedback-media-v10_10_71.js?v=10.10.72-feedbackmedia2',
  './modules/trainer-food-choice-review-v10_10_74.js?v=10.10.74-trainerfood3','./modules/trainer-evolution-v10_10_75.js?v=10.10.75-evolution3','./modules/student-diet-calendar-v10_10_75.js?v=10.10.75-dietcalendar1',
  './index.html','./manifest.json','./version.json','./viewport_v10_10_9.js?v=10.10.9&device=local-access1&feedback=protocol1&authfill=2&studentresume=1','./boot_v10.js?v=10.10.9-themefirstpaint2&login=device-access2','./config_v10_7.js?v=10.10.9&device=local-access1&runtime=stable1&actions=audit1&deep=audit2&sessiondelete=durable1&protocol=activecycle1&studentadmin=roster1&recovery=bounded1&payments=consult1&workoutdates=cycle2&mixedfoods=1&trainingguidance=2&studentworkflow=1&trainercentral=1&dietcalc=save2&dietcopy=day2&workspace=independent1&reports=monthly-priority1&reportwindow=drag1&feedback=protocol1&stability=session1&dietbuilder=audit1&workflow=reliability1&cluster=1&studentflow=1&entryfix=1&dailytools=1&serieshelp=1&tabscroll=1&reportdelivery=1&upgrade=1&trainerfood=3&weeklyreceipt=1&reportoutbox=1&mobilelink=1&weeklyqueued=1&photomemory=2&screenrefresh=1&reportdates=12&receipt=2&dashboard=1&resume=7','./update_v10_10_9.js?v=10.10.9&b=2027010204','./app_v10_10_9_core.js?v=10.10.9-sessionhistory2&diet=foodchoicesfallback2&syncdiag=1&theme=light13&exercise=groupcatalog1&access=online-recheck1&studentlabel=fix1&syncstatus=1&firebase=13.1.0&daysave=transaction1&profile=listener1&draft=exercise-recovery1&resume=passive2&delete=student-context2&device=local-access1&contrast=light15&progression=trainer1&guidance=cycle1&cardio=delete1&actions=audit1&deep=audit1&sessiondelete=durable1&protocol=activecycle1&substitutions=search1&studentadmin=roster1&recovery=bounded1&sessionvariant=choice1&workoutedit=metadata1&sessionlayout=reflow1&workoutdates=cycle2&trainingguidance=2&studentworkflow=1&trainercentral=1&photoReturn=1&muscles=groups2&panes=independent1&reports=monthly-priority1&feedback=protocol1&stability=session1&workflow=reliability1&cluster=1&studentflow=1&entryfix=1&dailytools=1&serieshelp=1&tabscroll=1&reportdelivery=1&upgrade=1&cycleweeks=1&photomemory=2&screenrefresh=1&reportdates=12&freemeal=2&studentresume=1','./modules/student-feedback-device-notices-v10_10_62.js?v=10.10.62-device-notices3','./modules/student-offline-health-v10_10_73.js?v=10.10.73-offline2','./modules/support-diagnostics-v10_10_9.js?v=10.10.9-diagnostics7','./modules/trainer-student-administration-v10_10_71.js?v=10.10.71-studentadmin3','./modules/v107-core.js?v=10.10.9-snapshot1&firestore=recovery6','./modules/v107-invites.js?v=10.10.9&registered=name2','./modules/v107-operations.js?v=10.10.9&diet=foodchoicesfallback2&syncdiag=1&stability=sync2&return=3','./modules/session-save-performance-v10_10_9.js?v=10.10.63-sessionperf13','./modules/pending-session-mutations-v10_10_34.js?v=10.10.63-pendingsession5','./modules/session-integrity-v10_10_39.js?v=10.10.63-sessionintegrity2','./modules/session-restore-recovery-ux-v10_10_31.js?v=10.10.31-sessionrestore1','./modules/student-home-fast-protocol-date-v10_10_31.js?v=10.10.31-fastdates2','./modules/stability_v10_10_9.js?v=10.10.9&reportdate=2','./modules/destructive-actions-supply-fix-v10_10_29.js?v=10.10.29-destructive-supply3','./modules/app-update-v10_10_9.js?v=10.10.9&device=local-access2&dietscroll=3','./modules/diet-scroll-fix-v10_10_9.js?v=10.10.9&scroll=stable2','./modules/modal-form-guard-v10_10_9.js?v=10.10.9&independent=2','./modules/trainer-workspace-v10_10_9.js?v=10.10.9-workspace10','./modules/cardio-timer-fix-v10_10_9.js?v=10.10.9-cardio1','./modules/global-performance-v10_10_9.js?v=10.10.9-perf2','./modules/workout-ux-fix-v10_10_9.js?v=10.10.9-workout3','./modules/desktop-performance-v10_10_9.js?v=10.10.9-desktop1','./modules/ger-bulk-v10_10_9.js?v=10.10.9-ger2','./modules/prescription-actions-layout-v10_10_9.js?v=10.10.9-actions2','./modules/prescription-propagation-v10_10_9.js?v=10.10.9-propagation2','./modules/diet-delete-fix-v10_10_9.js?v=10.10.9-dietdelete1','./modules/student-guidance-v10_10_9-v2.js?v=10.10.9-guidance6','./modules/remove-stretch-planilha-v10_10_9.js?v=10.10.9-stretchremove2','./modules/security-hardening-v10_10_9.js?v=10.10.10-security10','./modules/legacy-student-link-repair-v10_10_10.js?v=10.10.10-legacy-links6','./modules/registration-integrity-v10_10_9.js?v=10.10.9-registration2','./modules/photo-quality-download-v10_10_9.js?v=10.10.9-photoquality5','./modules/heic-report-conversion-v10_10_12.js?v=10.10.12-heic4','./modules/heic-libheif-worker-v10_10_12.js?v=10.10.12-heicworker4','./modules/workflow-controls-v10_10_10.js?v=10.10.10-workflow6','./modules/report-photo-ux-v10_10_10.js?v=10.10.10-reportphotos7','./modules/usability-audit-v10_10_10.js?v=10.10.10-audit2','./modules/usability-checkup-v10_10_9.js?v=10.10.21-usability41','./modules/student-week-workout-layout-v10_10_40.js?v=10.10.40-weeklayout5','./modules/modal-stack-stability-v10_10_9.js?v=10.10.9-modal2&fix=freeze1&layers=independent2','./modules/release-coherence-v10_10_10.js?v=10.10.12-release6','./modules/technique-composition-integrity-v10_10_12.js?v=10.10.12-techcombo1','./modules/student-home-profile-v10_10_12.js?v=10.10.45-studenthome12','./modules/student-home-layout-v10_10_15.js?v=10.10.21-home7','./modules/student-diet-compact-live-v10_10_23.js?v=10.10.23-dietcompact4','./modules/student-home-layout-runtime-v10_10_16.js?v=10.10.16-runtime1','./modules/custom-food-calorie-bridge-v10_10_12.js?v=10.10.13-customfood7','./interaction_v10_10_9.js?v=10.10.9&scroll=native2&modals=independent2&return=3&screenrefresh=2','./styles_v10_10_9.css?v=10.10.9&theme=light14&exercise=groupcontrols1&support=diagnostics1&login=sessionquickpick1&mobile=responsive2&catalog=picker2&desktop=login-minotaurs1&device=local-access1&glass=light1&contrast=light15&mobileart=stone1&progression=trainer1&guidance=cycle1&cardio=delete1&substitutions=search1&studentadmin=roster1&sessionlayout=reflow1&phoneproportions=fluid1&trainingguidance=2&studentworkflow=1&trainercentral=1&battle=1&workqueue=3&cluster=1&workflowui=2&studentflow=1&tabscroll=1&reportdelivery=1&typography=1','./recuperar.html','./recovery_v10.js?v=10.10.9&repair=installed2','./recovery_v10.css?v=1','./icon-192-v9-8.png','./icon-512-v9-8.png','./icon-maskable-192-v9-8.png','./icon-maskable-512-v9-8.png','./apple-touch-icon-v9-8.png'
];
const OPTIONAL_SHELL=[
  './assets/fonts/barlow-400.woff2','./assets/fonts/barlow-500.woff2','./assets/fonts/barlow-600.woff2',
  './assets/fonts/big-shoulders-stencil-900.woff2','./assets/fonts/dm-mono-400.woff2','./assets/fonts/dm-mono-500.woff2','./assets/fonts/rubik-dirt-400.woff2',
  './team-bulls-auth-bg-v9-8-2.webp','./team-bulls-desktop-menu-v10-5-6.webp','./modules/photo-guide-v10_10_9.js?v=10.10.9','./modules/diet-personalization-v10_10_11.js?v=10.10.11-dietpersonal2','./modules/diet-live-calories-v10_10_11.js?v=10.10.11-dietcalories3','./modules/diet-live-deficit-v10_10_13.js?v=10.10.13-deficit3','./modules/training-integrity-v10_10_11.js?v=10.10.11-training1','./modules/report-schedule-consistency-v10_10_11.js?v=10.10.11-reportschedule2','./modules/trainer-overdue-report-status-v10_10_33.js?v=10.10.33-overduestatus4','./modules/intelligence-suite-loader-v10_10_42.js?v=10.10.58-intelsuite45','./modules/student-report-outbox-v10_10_76.js?v=10.10.76-reportoutbox8','./modules/student-report-submit-reconciliation-v10_10_57.js?v=10.10.57-submitstate24','./modules/weekly-report-integrity-v10_10_58.js?v=10.10.58-weeklyintegrity17','./modules/diet-calculation-evolution-v10_10_9.js?v=10.10.10-dietcalc3','./modules/diet-copy-v10_10_28.js?v=10.10.28-dietcopy2','./modules/monthly-report-cycle-v10_10_59.js?v=10.10.59-monthly7','./modules/cardio-finish-alert-v10_10_11.js?v=10.10.11-cardioalert2','./modules/trainer-diet-workspace-v10_10_11.js?v=10.10.11-dietworkspace4','./modules/trainer-inbox-payments-v10_10_12.js?v=10.10.12-inboxpayments8','./modules/student-hotbar-payments-v10_10_22.js?v=10.10.22-studentpay2','./modules/trainer-billing-student-projection-v10_10_22.js?v=10.10.22-billingprojection2','./assets/photo-guide/page-1.png?v=10.10.9','./assets/photo-guide/page-2.png?v=10.10.9','./assets/photo-guide/page-3.png?v=10.10.9','./assets/photo-guide/page-4.png?v=10.10.9','./assets/photo-guide/page-5.png?v=10.10.9'
];

/* Index, estilos e scripts executados no boot precisam existir antes da troca. */
const ACTIVATION_SHELL=[
  './index.html','./version.json','./modules/v107-invites.js?v=10.10.9&registered=name2','./modules/week-selection-fix-v10_10_9.js?v=10.10.9-weekselection2',
  ...REQUIRED_SHELL.filter(path=>/^(?:\.\/)(?:assets\/fonts\/team-bulls\.css|boot_|viewport_|config_|update_|app_v|styles_|interaction_|modules\/(?:v107-|student-training-calendar|student-feedback-device-notices|support-diagnostics|student-home-profile|student-home-layout-v|isometry-series-timer|student-food-choices|student-diet-compact-live|trainer-food-choice-review|trainer-evolution|student-diet-calendar|session-save-performance|pending-session-mutations|week-selection-fix|session-integrity))/.test(path))
];
const FIREBASE_BOOTSTRAP=new Set(['app','auth','firestore'].map(name=>
  'https://www.gstatic.com/firebasejs/13.1.0/firebase-'+name+'-compat.js'
));
const VERSIONED_PATH_PATTERN=/(?:v\d+(?:[._-]\d+)+|_v\d+(?:_\d+)+)\.(?:js|css|json|png|webp)$/i;

/* Arquivos cujo conteúdo pode mudar mantendo o mesmo nome físico. */
const MUTABLE_PATHS=new Set([
  '/modules/session-review-v10_10_80.js','/modules/intake-v10_10_80.js','/modules/intake-form-v10_10_80.js',
  '/modules/trainer-student-administration-v10_10_71.js',
  '/modules/monthly-report-cycle-v10_10_59.js',
  '/modules/report-schedule-consistency-v10_10_11.js',
  '/modules/student-food-choices-v10_10_64.js',
  '/modules/student-training-calendar-v10_10_70.js',
  '/index.html','/recuperar.html','/manifest.json','/version.json',
  '/viewport_v10_10_9.js','/boot_v10.js','/config_v10_7.js','/update_v10_10_9.js','/app_v10_10_9_core.js',
  '/interaction_v10_10_9.js','/styles_v10_10_9.css',
  '/recovery_v10.js','/recovery_v10.css',
  '/modules/v107-core.js','/modules/v107-invites.js','/modules/v107-operations.js','/modules/session-save-performance-v10_10_9.js',
  '/modules/usability-checkup-v10_10_9.js','/modules/student-home-profile-v10_10_12.js','/modules/student-home-layout-v10_10_15.js','/modules/student-home-layout-runtime-v10_10_16.js','/modules/diet-live-deficit-v10_10_13.js','/modules/diet-calculation-evolution-v10_10_9.js','/modules/diet-copy-v10_10_28.js','/modules/student-diet-compact-live-v10_10_23.js',
  '/modules/destructive-actions-supply-fix-v10_10_29.js','/modules/app-update-v10_10_9.js','/modules/weekly-report-access-v10_10_28.js',
  '/modules/heic-report-conversion-v10_10_12.js','/modules/heic-libheif-worker-v10_10_12.js','/modules/trainer-runtime-reliability-v10_10_46.js',
  '/modules/trainer-feedback-archive-v10_10_37.js','/modules/trainer-update-organizer-v10_10_41.js','/modules/intelligence-suite-loader-v10_10_42.js','/modules/student-report-submit-reconciliation-v10_10_57.js','/modules/foreground-write-resilience-v10_10_50.js','/modules/trainer-inbox-payments-v10_10_12.js','/modules/student-hotbar-payments-v10_10_22.js','/modules/trainer-billing-student-projection-v10_10_22.js','/modules/student-feedback-device-notices-v10_10_62.js','/modules/support-diagnostics-v10_10_9.js',
  '/modules/trainer-intelligence-data-v10_10_42.js','/modules/trainer-canonical-context-guard-v10_10_42.js','/modules/trainer-command-center-v10_10_42.js','/modules/trainer-student-insights-v10_10_42.js','/modules/student-progress-hub-v10_10_42.js'
]);

const CSP="default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://www.gstatic.com https://www.google.com https://www.recaptcha.net; script-src-elem 'self' https://cdn.jsdelivr.net https://www.gstatic.com https://www.google.com https://www.recaptcha.net; script-src-attr 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https://firebasestorage.googleapis.com https://*.googleusercontent.com; media-src 'self' blob: https://firebasestorage.googleapis.com; connect-src 'self' https://www.gstatic.com https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://firebasestorage.googleapis.com https://firebaseappcheck.googleapis.com https://www.google.com https://www.recaptcha.net; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://www.google.com https://www.recaptcha.net; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";

function scopedUrl(path){return new URL(path,self.registration.scope).href;}
function pathWithinScope(url){const scopePath=new URL(self.registration.scope).pathname.replace(/\/$/,'');let path=url.pathname;if(scopePath&&path.startsWith(scopePath))path=path.slice(scopePath.length)||'/';return path;}
function secureResponse(response,{html=false}={}){
  if(!response)return response;
  const headers=new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  headers.set('Cross-Origin-Resource-Policy','same-origin');
  headers.set('X-Permitted-Cross-Domain-Policies','none');
  headers.set('Permissions-Policy','camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
  if(html){headers.set('Content-Security-Policy',CSP);headers.set('X-Frame-Options','DENY');headers.set('Cross-Origin-Opener-Policy','same-origin');headers.set('Cache-Control','no-cache, no-store, must-revalidate');}
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
function withDeadline(task,timeoutMs,onTimeout){
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{onTimeout?.();reject(new Error('Tempo limite da conexão.'));},timeoutMs);});
  return Promise.race([task,deadline]).finally(()=>clearTimeout(timer));
}
function fetchWithTimeout(request,timeoutMs=NETWORK_TIMEOUT_MS,init={},consume=response=>response){
  const controller=new AbortController();
  const task=fetch(request,{...init,signal:controller.signal}).then(consume);
  return withDeadline(task,timeoutMs,()=>controller.abort());
}
function indexMatchesBuild(html){
  const meta=html.match(/<meta\b[^>]*\bname\s*=\s*["']team-bulls-build["'][^>]*>/i)?.[0];
  return Number(meta?.match(/\bcontent\s*=\s*["'](\d+)["']/i)?.[1])===BUILD_REVISION;
}
async function cacheOne(cache,path,timeoutMs=SHELL_ITEM_TIMEOUT_MS){
  try{
    const url=scopedUrl(path);
    await fetchWithTimeout(new Request(url),timeoutMs,{cache:'reload'},async response=>{
      if(!response.ok||path==='./index.html'&&!indexMatchesBuild(await response.clone().text()))throw new Error('Resposta inválida para '+path);
      if((path.endsWith('.js')||path.includes('.js?'))&&!/(?:javascript|ecmascript)/i.test(response.headers.get('Content-Type')||''))throw new Error('Script inválido: '+path);
      await cache.put(url,response);
    });
    return true;
  }catch(error){console.warn('[Team Bulls] Não foi possível preparar',path,error);return false;}
}
async function cachePathsWithLimit(cache,paths,limit=4,timeoutMs=SHELL_ITEM_TIMEOUT_MS){
  let index=0,ready=true;
  const fetchNext=async()=>{
    while(index<paths.length){
      if(!(await cacheOne(cache,paths[index++],timeoutMs)))ready=false;
    }
  };
  await Promise.all(Array.from({length:Math.min(limit,paths.length)},fetchNext));
  return ready;
}
async function prepareActivationShell(){
  const cache=await caches.open(SHELL_CACHE);
  const [ready]=await Promise.all([
    cachePathsWithLimit(cache,ACTIVATION_SHELL,SHELL_FETCH_CONCURRENCY),
    cacheOne(cache,'./team-bulls-desktop-login-stone-v2.png',1400)
  ]);
  if(!ready)throw new Error('Shell de ativação incompleto.');
}
async function prepareShell(){
  const cache=await caches.open(SHELL_CACHE);
  await Promise.all([
    cachePathsWithLimit(cache,REQUIRED_SHELL.filter(path=>!ACTIVATION_SHELL.includes(path)),SHELL_FETCH_CONCURRENCY),
    cachePathsWithLimit(cache,OPTIONAL_SHELL,OPTIONAL_FETCH_CONCURRENCY)
  ]);
}
async function broadcast(message){const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});clients.forEach(client=>client.postMessage(message));}
async function forceRecoveredNavigation(){
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  await Promise.allSettled(clients.map(client=>{
    if(typeof client.navigate!=='function')return Promise.resolve();
    const current=new URL(client.url);
    const currentPath=current.pathname.replace(/\/+$/,'');
    const appRootPath=new URL('./',self.registration.scope).pathname.replace(/\/+$/,'');
    const appIndexPath=new URL('./index.html',self.registration.scope).pathname.replace(/\/+$/,'');
    const recoveryPath=new URL('./recuperar.html',self.registration.scope).pathname.replace(/\/+$/,'');
    if(current.searchParams.get('cache-rescue')===CACHE_HOTFIX||currentPath===appRootPath||currentPath===appIndexPath||currentPath===recoveryPath)return Promise.resolve();
    const target=new URL('./index.html',self.registration.scope);
    target.searchParams.set('cache-rescue',CACHE_HOTFIX);
    target.searchParams.set('build',String(BUILD_REVISION));
    target.searchParams.set('t',String(Date.now()));
    return client.navigate(target.href);
  }));
}

self.addEventListener('install',event=>{event.waitUntil((async()=>{await prepareActivationShell();await self.skipWaiting();})());});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{
  const keys=await caches.keys();
  const previous=keys.filter(key=>key.startsWith('team-bulls-shell-')&&key!==SHELL_CACHE).at(-1);
  const stale=keys.filter(key=>key.startsWith(CACHE_PREFIX)&&![SHELL_CACHE,RUNTIME_CACHE,AUDIO_CACHE_NAME,previous].includes(key));
  await Promise.all(stale.map(key=>caches.delete(key)));
  if(self.registration.navigationPreload)await self.registration.navigationPreload.enable().catch(()=>{});
  await self.clients.claim();
  await broadcast({type:'TEAM_BULLS_SW_ACTIVATED',version:APP_VERSION,build:BUILD_REVISION,hotfix:CACHE_HOTFIX});
  /* Clientes com o app aberto continuam na tela atual durante a migração. */
  if(stale.length)await forceRecoveredNavigation();
})());});

self.addEventListener('sync',event=>{
  if(event.tag==='team-bulls-report-outbox')event.waitUntil(broadcast({type:'TEAM_BULLS_REPORT_OUTBOX_WAKE'}));
});

self.addEventListener('message',event=>{
  const type=event.data?.type;
  if(type==='WARM_PUBLIC_SDK'){
    // No primeiro acesso o navegador pode ter desenhado a página antes de
    // o worker assumir. Reaproveite o cache HTTP sem atrasar a ativação.
    const fonts=OPTIONAL_SHELL.filter(path=>path.endsWith('.woff2'));
    event.waitUntil(Promise.allSettled([
      ...[...FIREBASE_BOOTSTRAP].map(url=>firebaseLibraryResponse(new Request(url))),
      ...fonts.map(path=>cacheFirst(new Request(scopedUrl(path),{cache:'force-cache'})))
    ]));
    return;
  }
  if(type==='SKIP_WAITING'){event.waitUntil(self.skipWaiting());return;}
  if(type==='GET_VERSION'){event.source?.postMessage?.({type:'TEAM_BULLS_VERSION',version:APP_VERSION,build:BUILD_REVISION,hotfix:CACHE_HOTFIX});return;}
  if(type==='REFRESH_APP_SHELL'){event.waitUntil((async()=>{const ok=await prepareActivationShell().then(()=>true).catch(()=>false);event.source?.postMessage?.({type:'TEAM_BULLS_REFRESHED',ok,version:APP_VERSION,build:BUILD_REVISION,hotfix:CACHE_HOTFIX});if(ok)await prepareShell();})());return;}
  if(type==='CLEAR_APP_CACHES'){event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==AUDIO_CACHE_NAME).map(key=>caches.delete(key)));await prepareActivationShell().catch(()=>false);event.source?.postMessage?.({type:'TEAM_BULLS_CACHES_CLEARED',version:APP_VERSION,build:BUILD_REVISION,hotfix:CACHE_HOTFIX});})());return;}
  if(type!=='CACHE_AUDIO')return;
  const raw=String(event.data?.url||'');let url;
  try{url=new URL(raw,self.location.href);}catch(error){return;}
  const name=url.pathname.split('/').pop()||'';
  if(url.origin!==self.location.origin||!AUDIO_NAME_PATTERN.test(name))return;
  const asset=scopedUrl('./'+name);
  event.waitUntil((async()=>{const cache=await caches.open(AUDIO_CACHE_NAME);if(await cache.match(asset))return;try{const response=await fetch(asset,{cache:'no-cache'});if(response.ok)await cache.put(asset,response.clone());}catch(error){}})());
});


async function cacheHtml(response,cache,cacheKey,recovery){
  if(!response?.ok||!response.headers.get('Content-Type')?.includes('text/html'))return response;
  const html=await response.clone().text();
  if(!recovery&&!indexMatchesBuild(html))return response;
  await cache.put(cacheKey,response.clone()).catch(()=>{});
  return response;
}
async function navigationNetworkFirst(request,event){
  const url=new URL(request.url),recovery=/\/recuperar\.html$/.test(url.pathname),fallback=scopedUrl(recovery?'./recuperar.html':'./index.html');
  const cache=await caches.open(SHELL_CACHE),cached=await cache.match(fallback);
  if(cached&&self.navigator?.onLine===false)return secureResponse(cached,{html:true});
  try{
    const timeout=cached?1400:NAVIGATION_REFRESH_TIMEOUT_MS;
    const preload=await withDeadline(Promise.resolve(event.preloadResponse),350).catch(()=>null);
    const prepare=response=>cacheHtml(response,cache,fallback,recovery);
    const response=preload?.ok?await withDeadline(prepare(preload),timeout):await fetchWithTimeout(request,timeout,{cache:'no-store'},prepare);
    if(response?.ok)return secureResponse(response,{html:true});
  }catch(error){}
  if(cached)return secureResponse(cached,{html:true});
  return secureResponse(new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Team Bulls</title><body style="background:#0c0c0c;color:#eee;font-family:system-ui;padding:24px"><h1>Team Bulls</h1><p>Sem conexão e sem uma cópia offline disponível. Conecte-se e tente novamente.</p><button onclick="location.reload()">Tentar novamente</button></body>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}}),{html:true});
}
async function previousShellMatch(request){
  const keys=(await caches.keys()).filter(key=>key.startsWith('team-bulls-shell-')&&key!==SHELL_CACHE).reverse();
  for(const key of keys){
    const cached=await (await caches.open(key)).match(request,{ignoreSearch:false});
    if(cached)return cached;
  }
  return null;
}
async function networkFirst(request,{cacheName=RUNTIME_CACHE,timeout=NETWORK_TIMEOUT_MS}={}){
  const cache=await caches.open(cacheName);
  let response;
  try{
    response=await fetchWithTimeout(request,timeout,{cache:'no-cache'});
    if(response.ok){await cache.put(request,response.clone()).catch(()=>{});return secureResponse(response);}
  }catch(error){}
  const cached=await cache.match(request)||await (await caches.open(SHELL_CACHE)).match(request)||await previousShellMatch(request);
  return secureResponse(cached||response||new Response('',{status:504}));
}
async function cacheFirst(request,{cacheName=SHELL_CACHE}={}){
  const cache=await caches.open(cacheName),cached=await cache.match(request)||await previousShellMatch(request);
  if(cached)return secureResponse(cached);
  try{
    const response=await fetchWithTimeout(request);
    if(response.ok)await cache.put(request,response.clone()).catch(()=>{});
    return secureResponse(response);
  }catch(error){return new Response('',{status:504});}
}
async function firebaseLibraryResponse(request){
  const cache=await caches.open(SHELL_CACHE),cached=await cache.match(request.url);
  if(cached)return cached;
  const previous=await previousShellMatch(request.url);
  if(previous){await cache.put(request.url,previous.clone()).catch(()=>{});return previous;}
  try{
    const response=await fetchWithTimeout(request.url,FIREBASE_SDK_NETWORK_TIMEOUT_MS,{mode:'cors',credentials:'omit'});
    if(response.ok)await cache.put(request.url,response.clone()).catch(()=>{});
    return response;
  }catch(error){return new Response('',{status:504});}
}
async function audioResponse(request,url){const cache=await caches.open(AUDIO_CACHE_NAME),cached=await cache.match(url.href);if(cached&&!request.headers.has('range'))return secureResponse(cached);try{const response=await fetchWithTimeout(request,AUDIO_NETWORK_TIMEOUT_MS);if(response?.ok&&!request.headers.has('range'))await cache.put(url.href,response.clone());return secureResponse(response);}catch(error){return cached?secureResponse(cached):new Response('',{status:504});}}

self.addEventListener('fetch',event=>{
  const request=event.request;if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(request.destination==='script'&&FIREBASE_BOOTSTRAP.has(url.href)){event.respondWith(firebaseLibraryResponse(request));return;}
  if(url.origin!==self.location.origin)return;
  const relativePath=pathWithinScope(url),fileName=url.pathname.split('/').pop()||'';
  if(relativePath.startsWith('/assets/fonts/')&&fileName.endsWith('.woff2')){event.respondWith(cacheFirst(request));return;}
  if(AUDIO_NAME_PATTERN.test(fileName)){event.respondWith(audioResponse(request,url));return;}
  if(request.mode==='navigate'){event.respondWith(navigationNetworkFirst(request,event));return;}
  if(relativePath==='/version.json'){event.respondWith(networkFirst(request,{cacheName:SHELL_CACHE,timeout:MUTABLE_NETWORK_TIMEOUT_MS}));return;}
  /* Assets com revisão explícita podem ser reutilizados sem depender da rede. */
  if(MUTABLE_PATHS.has(relativePath)&&url.searchParams.has('v')&&!url.searchParams.has('recover')){event.respondWith(cacheFirst(request,{cacheName:SHELL_CACHE}));return;}
  if(MUTABLE_PATHS.has(relativePath)){event.respondWith(networkFirst(request,{cacheName:SHELL_CACHE,timeout:MUTABLE_NETWORK_TIMEOUT_MS}));return;}
  if(VERSIONED_PATH_PATTERN.test(fileName)||url.searchParams.has('v')){event.respondWith(cacheFirst(request,{cacheName:SHELL_CACHE}));return;}
  event.respondWith(networkFirst(request,{cacheName:RUNTIME_CACHE}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('./index.html',self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{
    const existing=clients.find(client=>client.url.startsWith(self.registration.scope));
    return existing?existing.focus():self.clients.openWindow(target);
  }));
});
