import fs from 'node:fs';
import {spawnSync} from 'node:child_process';

const fail=[];
const read=file=>fs.readFileSync(file,'utf8');
const assert=(ok,message)=>{if(!ok)fail.push(message);};

const version=JSON.parse(read('version.json'));
const config=read('config_v10_7.js');
const updater=read('update_v10_10_9.js');
const sw=read('sw.js');
const sw47=read('sw_47.js');
const viewport=read('viewport_v10_10_9.js');
const usability=read('modules/usability-checkup-v10_10_9.js');
const intelligence=read('modules/intelligence-suite-loader-v10_10_42.js');
const trainerRuntime=read('modules/trainer-runtime-reliability-v10_10_46.js');
const heic=read('modules/heic-report-conversion-v10_10_12.js');
const messaging=read('modules/student-feedback-device-notices-v10_10_62.js');
const v107Core=read('modules/v107-core.js');
const messagingWorker=read('feedback-push-sw.js');
const core=read('app_v10_10_9_core.js');
const index=read('index.html');

for(const file of ['config_v10_7.js','update_v10_10_9.js','sw.js','sw_47.js','viewport_v10_10_9.js','modules/usability-checkup-v10_10_9.js','modules/intelligence-suite-loader-v10_10_42.js','modules/trainer-runtime-reliability-v10_10_46.js','modules/heic-report-conversion-v10_10_12.js','modules/student-feedback-device-notices-v10_10_62.js','modules/v107-core.js','feedback-push-sw.js','app_v10_10_9_core.js']){
  const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  assert(syntax.status===0,`${file} possui JavaScript inválido: ${String(syntax.stderr||'').trim()}`);
}

const build=Number(version.build);
assert(Number.isInteger(build)&&build>=2026091701,'Build publicado não representa a rodada atual de hotfixes.');
assert(updater.includes(`const CURRENT_BUILD=${build};`),'Atualizador divergiu do build publicado.');
assert(sw.includes(`const BUILD_REVISION=${build};`)&&sw47.includes(`const BUILD_REVISION=${build};`),'Service Workers divergem do build publicado.');
assert(sw===sw47,'sw.js e sw_47.js divergiram.');
const indexConfigRefs=[...index.matchAll(/(?:src|href)="(config_v10_7\.js\?[^"]+)"/g)].map(match=>match[1]);
assert(indexConfigRefs.length>0&&new Set(indexConfigRefs).size===1,'HTML usa revisões diferentes para o loader.');
assert(sw.includes(`'./${indexConfigRefs[0]}'`)&&updater.includes(`'./${indexConfigRefs[0]}'`),'Loader precisa ter a mesma URL no HTML, atualizador e cache.');


const styleRefs=[...index.matchAll(/href="(styles_v10_10_9\.css\?[^"]+)"/g)].map(match=>match[1]);
assert(styleRefs.length>=2&&new Set(styleRefs).size===1&&styleRefs[0].endsWith('&sessionlayout=reflow1&phoneproportions=fluid1&trainingguidance=2&studentworkflow=1&trainercentral=1&battle=1&workqueue=3&cluster=1&workflowui=2&studentflow=1&tabscroll=1&reportdelivery=1&typography=1'),'Pré-carregamento e folha de estilo precisam usar a revisão móvel.');
assert(updater.includes('./'+styleRefs[0])&&sw.includes('./'+styleRefs[0]),'CSS móvel precisa chegar pela atualização e pelo cache offline.');
const fontRef='assets/fonts/team-bulls.css?v=1';
const fonts=read(fontRef.split('?')[0]);
assert(index.includes('href="'+fontRef+'"')&&!index.includes('href="https://fonts.')&&
  [sw,updater].every(file=>file.includes("'./"+fontRef+"'")), 'A folha de fontes deve chegar com o app sem depender da rede externa.');
for(const family of ['Barlow','DM Mono','Big Shoulders Stencil','Rubik Dirt']){
  assert(fonts.includes("font-family: '"+family+"'"),'Fonte local ausente: '+family);
}
const fontFiles=[...fonts.matchAll(/url\('\.\/([a-z0-9-]+\.woff2)'\)/g)].map(m=>'assets/fonts/'+m[1]);
assert(fontFiles.length===7&&fontFiles.every(file=>sw.includes("'./"+file+"'")&&
  fs.readFileSync(file).subarray(0,4).toString()==='wOF2'), 'Verifique os arquivos de fonte e suas rotas offline.');

const recoveredCoreRef='app_v10_10_9_core.js?v=10.10.9-sessionhistory2&diet=foodchoicesfallback2&syncdiag=1&theme=light13&exercise=groupcatalog1&access=online-recheck1&studentlabel=fix1&syncstatus=1&firebase=13.1.0&daysave=transaction1&profile=listener1&draft=exercise-recovery1&resume=passive2&delete=student-context2&device=local-access1&contrast=light15&progression=trainer1&guidance=cycle1&cardio=delete1&actions=audit1&deep=audit1&sessiondelete=durable1&protocol=activecycle1&substitutions=search1&studentadmin=roster1&recovery=bounded1&sessionvariant=choice1&workoutedit=metadata1&sessionlayout=reflow1&workoutdates=cycle2&trainingguidance=2&studentworkflow=1&trainercentral=1&photoReturn=1&muscles=groups2&panes=independent1&reports=monthly-priority1&feedback=protocol1&stability=session1&workflow=reliability1&cluster=1&studentflow=1&entryfix=1&dailytools=1&serieshelp=1&tabscroll=1&reportdelivery=1&upgrade=1&cycleweeks=1&photomemory=2&screenrefresh=1&reportdates=12&freemeal=2&studentresume=1';
const dayCopyRef='./modules/diet-copy-v10_10_28.js?v=10.10.28-dietcopy2';
assert(config.includes(dayCopyRef)&&sw.includes(dayCopyRef)&&updater.includes(dayCopyRef),'A copia de refeicoes entre dias deve chegar pelo loader, cache e atualizador.');
const workspaceRef='./modules/trainer-workspace-v10_10_9.js?v=10.10.9-workspace10';
assert(config.includes(workspaceRef)&&sw.includes(workspaceRef)&&updater.includes(workspaceRef),'As janelas de referencia devem chegar pela revisao atual do workspace.');
const privateDietRef='./modules/diet-calculation-evolution-v10_10_9.js?v=10.10.10-dietcalc3';
assert(config.includes(privateDietRef)&&sw.includes(privateDietRef)&&updater.includes(privateDietRef),'O salvamento privado deve chegar pelo loader, cache e atualizador.');
const recoveredModalRef='modules/v107-core.js?v=10.10.9-snapshot1&firestore=recovery6';
const foregroundRecoveryRef='modules/foreground-write-resilience-v10_10_50.js?v=10.10.50-foregroundwrite5';
assert((index.match(new RegExp(recoveredCoreRef.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g'))||[]).length>=2,'HTML precisa pré-carregar e executar a revisão nova do runtime Firestore.');
assert(updater.includes(`'./${recoveredCoreRef}'`)&&sw.includes(`'./${recoveredCoreRef}'`),'Runtime do listener e recuperação de rascunho precisam ser aquecidos pelo atualizador e pelo cache offline.');
assert(index.includes(`modules/v107-core.js?v=10.10.9-snapshot1&firestore=recovery6`)&&updater.includes(`'./${recoveredModalRef}'`)&&sw.includes(`'./${recoveredModalRef}'`),'Recuperação de rascunho precisa usar a mesma revisão no HTML, atualizador e Service Worker.');
assert(updater.includes(`'./${foregroundRecoveryRef}'`)&&sw.includes(`'./${foregroundRecoveryRef}'`)&&intelligence.includes(foregroundRecoveryRef),'Retomada passiva precisa chegar pelo atualizador, loader do app e Service Worker.');
assert(version.revision==='student-resume-1','A revisão deve identificar a retomada da sessão do aluno.');
const configRef=index.match(/src="(config_v10_7\.js\?[^"]+)"/)?.[1];
assert(configRef?.endsWith('&resume=7')&&[sw,sw47,updater].every(s=>s.includes(configRef)),'A configuração da fila por conta precisa da mesma revisão no HTML e nos caches.');
const viewportRef=index.match(/src="(viewport_v10_10_9\.js\?[^"]+)"/)?.[1];
assert(viewportRef?.endsWith('&studentresume=1')&&[sw,sw47,updater].every(s=>s.includes(viewportRef)),'A retomada da conexão precisa da mesma revisão na entrada, nos caches e no atualizador.');
const gestureRef='interaction_v10_10_9.js?v=10.10.9&scroll=native2&modals=independent2&return=3&screenrefresh=2';
assert([index,sw,sw47,updater].every(s=>s.includes(gestureRef)),'O gesto de atualização precisa da mesma revisão no HTML e nos caches.');
for(const [loader,asset] of [
  [index,'v107-invites.js?v=10.10.9&registered=name2'],
  [intelligence,'workflow-sync-v10_10_71.js?v=10.10.72-workflowsync12'],
  [intelligence,'workflow-storage-v10_10_71.js?v=10.10.71-workflowstorage6'],
  [intelligence,'workflow-drafts-v10_10_71.js?v=10.10.71-workflowdrafts9'],
  [intelligence,'sync-health-v10_10_77.js?v=10.10.77-health4'],
  [intelligence,'cloud-drafts-v10_10_77.js?v=10.10.77-cloud4'],
  [config,'session-save-performance-v10_10_9.js?v=10.10.63-sessionperf13'],
  [intelligence,'workflow-model-v10_10_71.js?v=10.10.72-workflowmodel3'],
  [index,'student-offline-health-v10_10_73.js?v=10.10.73-offline2'],
  [index,'support-diagnostics-v10_10_9.js?v=10.10.9-diagnostics7'],
  [config,'student-food-choices-v10_10_64.js?v=10.10.64-foodchoices20'],
  [intelligence,'trainer-calendar-v10_10_77.js?v=10.10.77-calendar4']
]){
  assert([loader,sw,sw47,updater].every(source=>source.includes('modules/'+asset)),'Revisão divergente em '+asset);
}
const evolutionRef='trainer-evolution-v10_10_75.js?v=10.10.75-evolution3';
const dietCalendarRef='student-diet-calendar-v10_10_75.js?v=10.10.75-dietcalendar1';
assert(config.includes("MODULE_ROOT+'"+evolutionRef+"'")&&sw.includes(evolutionRef)&&updater.includes(evolutionRef),'Evolução precisa chegar pelo loader de treinador e pela atualização.');
assert(index.includes(dietCalendarRef)&&sw.includes(dietCalendarRef)&&updater.includes(dietCalendarRef),'Calendário da dieta precisa chegar pelo HTML e pelo cache de atualização.');
const weekLayoutRef='./modules/student-week-workout-layout-v10_10_40.js?v=10.10.40-weeklayout5';
assert(usability.includes(weekLayoutRef)&&updater.includes(weekLayoutRef)&&sw.includes(weekLayoutRef),'Layout semanal deve usar a mesma revisão no loader, atualizador e cache.');
const guidedCalendarRef='./modules/student-training-calendar-v10_10_70.js?v=10.10.70-guided-calendar16';
assert(index.includes(guidedCalendarRef.slice(2))&&sw.includes(guidedCalendarRef)&&updater.includes(guidedCalendarRef),'Treino guiado precisa chegar no HTML, no cache e na atualização.');
const cycleUsabilityRef='./modules/usability-checkup-v10_10_9.js?v=10.10.21-usability41';
assert(config.includes(cycleUsabilityRef)&&sw.includes(cycleUsabilityRef)&&updater.includes(cycleUsabilityRef)&&usability.includes("const VERSION='10.10.21-usability41'"),'A ponte do ciclo precisa ser entregue na mesma revisão pelo loader, atualizador e cache.');
assert(usability.includes('trainer-update-organizer-v10_10_41.js?v=10.10.41-updateorganizer6')&&usability.includes("const EXPECTED_VERSION='10.10.41-updateorganizer6'"),'A agenda precisa exigir a revisão que protege a conclusão de protocolos antigos.');

assert(config.includes('heic-report-conversion-v10_10_12.js?v=10.10.12-heic4'),'Loader ainda pede conversor HEIC antigo.');
assert(updater.includes('heic-report-conversion-v10_10_12.js?v=10.10.12-heic4')&&updater.includes('heic-libheif-worker-v10_10_12.js?v=10.10.12-heicworker4'),'Atualizador ainda aquece revisão HEIC antiga.');
assert(sw.includes('heic-report-conversion-v10_10_12.js?v=10.10.12-heic4')&&sw.includes('heic-libheif-worker-v10_10_12.js?v=10.10.12-heicworker4'),'Shell ainda prepara revisão HEIC antiga.');
assert(heic.includes("const VERSION='10.10.12-heic4'")&&heic.includes('heicworker4'),'Conversor HEIC canônico não corresponde às referências publicadas.');
assert(sw.includes("'/modules/heic-report-conversion-v10_10_12.js'")&&sw.includes("'/modules/heic-libheif-worker-v10_10_12.js'"),'HEIC precisa permanecer network-first.');

assert(usability.includes('intelligence-suite-loader-v10_10_42.js?v=10.10.58-intelsuite45')&&usability.includes("const EXPECTED_VERSION='10.10.58-intelsuite45'"),'Bootstrap ainda espera suíte de inteligência antiga.');
assert(intelligence.includes("const VERSION='10.10.58-intelsuite45'"),'Suíte de inteligência canônica não está na revisão esperada.');
const scheduleRef='./modules/report-schedule-consistency-v10_10_11.js?v=10.10.11-reportschedule2';
const monthlyRef='./modules/monthly-report-cycle-v10_10_59.js?v=10.10.59-monthly7';
assert(config.includes(scheduleRef)&&sw.includes(scheduleRef)&&updater.includes(scheduleRef),'A camada de calendário deve usar a mesma revisão no loader, cache e atualização.');
assert(intelligence.includes(monthlyRef)&&sw.includes(monthlyRef)&&updater.includes(monthlyRef),'O relatório mensal deve chegar com o mesmo cálculo do ciclo no app instalado.');
const reportReconciliationRef='./modules/student-report-submit-reconciliation-v10_10_57.js?v=10.10.57-submitstate24';
assert(intelligence.includes(reportReconciliationRef)&&sw.includes(reportReconciliationRef)&&updater.includes(reportReconciliationRef),'A recuperação de relatórios deve chegar pelo loader, atualizador e cache.');
const reportOutboxRef='./modules/student-report-outbox-v10_10_76.js?v=10.10.76-reportoutbox8';
assert(intelligence.includes(reportOutboxRef)&&sw.includes(reportOutboxRef)&&updater.includes(reportOutboxRef),'A fila offline precisa chegar pelo loader, atualizador e cache.');
const trainerSpec=intelligence.slice(intelligence.indexOf('trainer:['),intelligence.indexOf('],\n    student:['));
// Módulos do treinador chegam sob demanda. Não fazem parte do download inicial do aluno.
for(const [file,revision] of [['trainer-student-insights-v10_10_42.js','10.10.66-studentinsights6'],['trainer-command-center-v10_10_42.js','10.10.66-command5'],['trainer-intelligence-data-v10_10_42.js','10.10.66-inteldata10']]){
  const route='/modules/'+file;
  assert(trainerSpec.includes(route+'?v='+revision)&&trainerSpec.includes("version==='"+revision+"'")&&read('modules/'+file).includes("const VERSION='"+revision+"'"),
    'Versão do radar divergente em '+file);
  assert([sw,sw47].every(worker=>worker.includes("'"+route+"'")&&worker.includes('MUTABLE_PATHS.has(relativePath)')),'Rota de atualização ausente em '+file);
}
assert(trainerSpec.includes('foreground-write-resilience-v10_10_50.js?v=10.10.50-foregroundwrite5'),'A retomada segura do Firestore precisa ser carregada também no fluxo do treinador.');
assert(core.includes('firebasejs/13.1.0/firebase-firestore-compat.js')&&!core.includes('firebasejs/10.7.1/'),'O runtime ainda usa uma versão antiga/inconsistente do Firebase.');
assert(config.includes('firebasejs/13.1.0/firebase-app-check-compat.js')&&!config.includes('firebasejs/10.7.1/'),'App Check ainda usa uma versão antiga do Firebase.');
for(const [name,source] of [['avisos do aluno',messaging],['App Check legado',v107Core],['service worker de push',messagingWorker]]){
  assert(source.includes('firebasejs/13.1.0/')&&!source.includes('firebasejs/10.7.1/'),`${name} ainda pode carregar Firebase 10.7.1 junto com o runtime 13.1.0.`);
}
assert(core.includes('db.runTransaction')&&core.includes('function daySaveRetryable'),'A gravação do dia deve usar transação e retry limitado.');
assert(index.includes('firebase=13.1.0&daysave=transaction1'),'O cache do navegador ainda pode servir o runtime antigo da gravação.');
const daySaveStart=core.indexOf('async function saveDayFolder()');
const alreadySavedStart=core.indexOf('if(oldName&&alreadySaved){',daySaveStart);
const missingDayStart=core.indexOf('if(oldName&&!selected){',daySaveStart);
assert(daySaveStart>=0&&alreadySavedStart>daySaveStart&&missingDayStart>alreadySavedStart,'Reconciliação de rename confirmado deve reconhecer o ID estável antes de rejeitar o dia como ausente.');

assert(viewport.includes('trainer-runtime-reliability-v10_10_46.js?v=10.10.53-trainer6'),'Cold start ainda pede runtime antigo do treinador.');
assert(viewport.includes("TeamBullsTrainerRuntimeReliability?.version==='10.10.53-trainer6'"),'Cold start ainda valida revisão antiga do treinador.');
assert(trainerRuntime.includes("const VERSION='10.10.53-trainer6'"),'Runtime canônico do treinador divergiu.');
assert(sw.includes("'/modules/trainer-runtime-reliability-v10_10_46.js'"),'Runtime do treinador precisa ser network-first.');

if(fail.length){
  console.error('FALHA — coerência de entrega/runtime\n- '+fail.join('\n- '));
  process.exit(1);
}
console.log(`APROVADO — build ${build}, HEIC, suíte de relatórios/inteligência e runtime do treinador usam revisões coerentes e network-first onde necessário.`);
