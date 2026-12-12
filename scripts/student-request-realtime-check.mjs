import fs from 'node:fs';
import {spawnSync} from 'node:child_process';

const fail=[];
const assert=(ok,message)=>{if(!ok)fail.push(message);};
const read=file=>fs.readFileSync(file,'utf8');
const config=read('config_v10_7.js');
const realtime=read('modules/student-request-realtime-v10_10_32.js');
const submitPath='modules/student-report-submit-reconciliation-v10_10_57.js';
const submitState=read(submitPath);
const loader=read('modules/intelligence-suite-loader-v10_10_42.js');
const bootstrap=read('modules/usability-checkup-v10_10_9.js');
const weeklyIntegrity=read('modules/weekly-report-integrity-v10_10_58.js');
const rules=read('firebase/firestore_28_compacto.rules');

for(const modulePath of ['modules/student-request-realtime-v10_10_32.js',submitPath]){
  const syntax=spawnSync(process.execPath,['--check',modulePath],{encoding:'utf8'});
  assert(syntax.status===0,`Módulo possui JavaScript inválido (${modulePath}): ${String(syntax.stderr||'').trim()}`);
}

const moduleUrl='./modules/student-request-realtime-v10_10_32.js?v=10.10.32-studentrealtime7';
assert(config.includes(`'${moduleUrl}'`),'Loader prioritário do aluno não inclui a sincronização realtime atual.');
const priority=config.match(/const studentPriorityModules=\[([\s\S]*?)\n  \];/)?.[1]||'';
assert(priority.includes(moduleUrl),'Sincronização realtime precisa estar no runtime prioritário do aluno.');
assert(priority.indexOf('student-home-profile-v10_10_12.js')<priority.indexOf('student-request-realtime-v10_10_32.js'),'Central/perfil do aluno deve carregar antes do listener realtime.');

assert(realtime.includes("ACCESS_MODE==='cloud-active'"),'Listener não está limitado à sessão cloud ativa do aluno.');
assert(realtime.includes("CURRENT_USER?.status!=='inactive'"),'Aluno inativo não pode manter listeners realtime.');
assert(realtime.includes("db.collection('questionnaires').where('studentId','==',uid).where('answered','==',false)"),'Relatórios personalizados pendentes não possuem listener realtime.');
assert(realtime.includes("listen('weekly-schedule',uid,db.collection('checkinSchedules').doc(uid),"),'Programação/solicitação semanal não possui listener realtime.');
assert(realtime.includes("listen('weekly-checkins',uid,db.collection('weeklyCheckins').where('studentId','==',uid),"),'Histórico semanal não acompanha conclusões para recalcular a pendência.');
assert(realtime.includes("listen('protocol',uid,db.collection('protocolReviewSchedules').doc(uid),"),'Atualização completa de protocolo não possui listener realtime.');
assert(realtime.includes("db.collection('feedback').where('studentId','==',uid).where('read','==',false)"),'Feedback do treinador não possui listener realtime.');
assert(realtime.includes("listen('notifications',uid,db.collection('notifications').where('studentId','==',uid).limit(120),"),'Central de notificações não possui listener realtime.');
assert(realtime.includes("liveSchedule?.enabled===false?null"),'Relatório semanal desativado por plano pode reaparecer pela camada realtime.');
assert(realtime.includes('WEEKLY_CHECKIN_REQUEST=request'),'Estado semanal oficial não é sincronizado com o snapshot.');
assert(realtime.includes("V109_PROTOCOL_REVIEW_SCHEDULE=schedule"),'Estado oficial do ciclo de protocolo não é atualizado com o snapshot.');
assert(realtime.includes("document.getElementById('tb-home-notice-count')"),'Sino da Home não recebe as novas pendências em tempo real.');
assert(realtime.includes("screen-student-notifications"),'Central aberta não é renovada quando chega um evento novo.');
assert(realtime.includes('badgeObserver.observe(badge'),'Proteção do contador precisa observar somente o badge local da Home.');
assert(!realtime.includes('observer.observe(document.body'),'Módulo realtime não pode instalar observer global no body.');
assert(realtime.includes("const MAX_DUE_TIMER_MS=2000000000"),'Vencimentos futuros não possuem timer seguro para fronteira de data.');
assert(realtime.includes('localMidnightMs'),'Vencimentos não são ancorados na meia-noite local da data programada.');
assert(realtime.includes("weeklyFutureDue=request&&!request.pending"),'Relatório semanal futuro não agenda a própria virada para pendente.');
assert(realtime.includes("protocolFutureDue=state&&!state.pending"),'Atualização de protocolo futura não agenda a própria virada para pendente.');
assert(realtime.includes("recomputeDueStates('timer')"),'Passagem automática da data não recalcula relatório/protocolo sem write no Firestore.');
assert(realtime.includes("if(activeUid===uid&&unsubs.length){resumeFailed();recomputeDueStates('resume')"),'Retorno do background não recalcula vencimentos que passaram com o PWA suspenso.');
assert(realtime.includes('clearTimeout(dueTimer)'),'Timer de vencimento não é desmontado/reprogramado com segurança.');
assert(realtime.includes('TeamBullsStudentHomeFastProtocolDate?.sync?.()'),'Data rápida da Home não é atualizada quando o vencimento passa localmente.');
assert(realtime.includes('unsubs.splice(0).forEach'),'Listeners Firestore não são desmontados ao trocar/sair da conta.');
assert(realtime.includes('firebase.auth().onAuthStateChanged'),'Troca/encerramento da autenticação não encerra os listeners.');
assert(realtime.includes('confirmLogout.__tbStudentRealtimeStop'),'Logout explícito não possui proteção de desmontagem.');
assert(realtime.includes('if(activeUid===uid&&unsubs.length)'),'Runtime pode duplicar listeners para o mesmo aluno.');

// O bootstrap, o URL mutável do loader, o módulo semanal e sua verificação de
// prontidão precisam apontar para as mesmas revisões publicadas.
const bootstrapStart=bootstrap.indexOf("const SRC='./modules/intelligence-suite-loader-v10_10_42.js?");
const bootstrapSection=bootstrapStart>=0?bootstrap.slice(bootstrapStart,bootstrap.indexOf('})();',bootstrapStart)):'';
const bootstrapSrc=bootstrapSection.match(/const SRC='([^']+)'/)?.[1]||'';
const bootstrapVersion=bootstrapSection.match(/const EXPECTED_VERSION='([^']+)'/)?.[1]||'';
const bootstrapUrlVersion=bootstrapSrc?new URL(bootstrapSrc,'https://team-bulls.test/').searchParams.get('v'):'';
const loaderVersion=loader.match(/const VERSION='([^']+)'/)?.[1]||'';
const weeklyVersion=weeklyIntegrity.match(/const VERSION='([^']+)'/)?.[1]||'';
assert(!!bootstrapVersion&&bootstrapVersion===bootstrapUrlVersion&&bootstrapVersion===loaderVersion,'Loader mutável perdeu compatibilidade com o bootstrap publicado.');
assert(loader.includes("student-report-submit-reconciliation-v10_10_57.js?v=10.10.57-submitstate14"),'Aluno não carrega a revisão corrigida Firestore-only do envio de relatórios.');
const studentWeeklySpec=[...loader.matchAll(/\[['"]\.\/modules\/weekly-report-integrity-v10_10_58\.js\?v=([^'"]+)['"],\s*\(\)=>window\.TeamBullsWeeklyReportIntegrity\?\.version===['"]([^'"]+)['"]\]/g)].at(-1);
assert(!!studentWeeklySpec&&studentWeeklySpec[1]===weeklyVersion&&studentWeeklySpec[2]===weeklyVersion,'Aluno não carrega e valida a guarda semanal atual depois do transporte REST.');
assert(loader.indexOf('student-trainer-activity-bridge-v10_10_47.js')<loader.indexOf('student-report-submit-reconciliation-v10_10_57.js'),'Ponte de atividade precisa existir antes da revisão de envio para ser reinstalada depois.');
assert(loader.indexOf('student-report-submit-reconciliation-v10_10_57.js')<loader.lastIndexOf('weekly-report-integrity-v10_10_58.js'),'Guarda semanal precisa envolver o submit REST canônico, não antecedê-lo.');
assert(submitState.includes("const VERSION='10.10.57-submitstate14'"),'Reconciliação pós-envio está na revisão corrigida Firestore-only errada.');
assert(submitState.includes('https://firestore.googleapis.com/v1/'),'Envio crítico não aponta para a API REST oficial do Firestore.');
assert(submitState.includes("'Authorization':'Bearer '+idToken"),'REST do Firestore não usa o ID token Firebase do próprio aluno.');
assert(submitState.includes("headers['X-Firebase-AppCheck']=tokenResult.token"),'REST crítico não preserva o token App Check.');
assert(submitState.includes('appCheck.getToken(false)'),'App Check do envio REST não usa o token oficial do provider ativo.');
assert(submitState.includes('/documents:commit'),'Envio crítico não usa commit atômico do Firestore REST.');
assert(submitState.includes("currentDocument:{exists:false}"),'Fotos/check-in não protegem contra sobrescrita acidental.');
assert(submitState.includes("currentDocument:{exists:true}"),'Atualização de questionário não exige documento canônico existente.');
assert(submitState.includes("setToServerValue:'REQUEST_TIME'"),'Timestamps canônicos deixaram de ser gerados pelo servidor.');
assert(submitState.includes('const FIRESTORE_DATA_URL_MAX=620000'),'Payload Firestore não limita cada foto a um tamanho móvel seguro.');
assert(submitState.includes('const MAX_COMMIT_BODY=7*1024*1024'),'Commit REST não possui limite preventivo abaixo do teto de request.');
assert(submitState.includes('const UNCERTAIN_RETRY_DELAY=60000'),'Envio incerto não possui janela explícita contra duplicação.');
assert(submitState.includes("attemptKey('q',reportId,uid)")&&submitState.includes("attemptKey('w',checkinId,uid)")&&submitState.includes('uncertain.set(attempt.key,attempt)'),'Confirmação incerta deve manter tipo, aluno e ID da entrega.');
assert(submitState.includes("button.textContent='VERIFICAR ENVIO'"),'A ação de verificação precisa ser visível no formulário.');
assert(submitState.includes("restGet('questionnaires',id,headers)")&&submitState.includes('currentDocument={updateTime:fresh.updateTime}'),'Questionário deve conferir o documento canônico e impedir sobrescrita concorrente.');
assert(submitState.includes('readOwnedWeeklyHistory(scope.uid,headers)')&&submitState.includes('documents.find(document=>document.name===name)'),'O semanal deve procurar o ID exato apenas no histórico do aluno autenticado.');
assert(submitState.includes('sameRestFields(write.update.fields,doc.fields)'),'A confirmação exata deve comparar as seis fotos.');
assert(submitState.includes('weeklyCheckinDocId(uid,request.documentKey||request.requestKey)'),'Semanal perdeu o ID determinístico por aluno e solicitação (incluindo recuperação).');
const verify=submitState.slice(submitState.indexOf('async function checkAttempt('),submitState.indexOf('async function reconcileWeeklyPending('));
assert(verify.includes("result==='absent'&&Date.now()>=attempt.until")&&!verify.includes('restCommit(')&&!verify.includes('deliver('),'Verificação deve ser somente leitura e liberar novo envio apenas após ausência confirmada.');
assert((submitState.match(/await restCommit\(attempt\.writes,/g)||[]).length===1&&submitState.includes("return await deliver({...attempt,writes})")&&submitState.includes("return await deliver({kind:'w'"),'Questionário e semanal devem compartilhar um único commit atômico por chamada.');
assert(!submitState.includes('db.batch('),'Relatórios críticos não podem voltar ao batch interno do Firestore Web SDK.');
assert(!submitState.includes('cloudWrite('),'Relatórios críticos não podem voltar à fila cloudWrite do SDK.');
assert(!submitState.includes('setInterval('),'Reconciliação pós-envio não pode usar polling.');
assert(!submitState.includes('MutationObserver'),'Reconciliação pós-envio não pode observar globalmente o DOM.');
assert(submitState.includes('TeamBullsStudentTrainerActivityBridge?.install?.()'),'Ponte secundária do treinador não é reinstalada após trocar o submit canônico.');
assert(submitState.includes("transport:'firestore-rest-commit'"),'Diagnóstico do runtime não informa o transporte canônico ativo.');
assert(submitState.includes("db.collection('questionnaires').where('studentId','==',uid)"),'Pendências do aluno não continuam reconciliadas pela coleção canônica.');
assert(submitState.includes('.filter(report=>report.answered!==true)'),'Banner ainda pode tratar relatório respondido como pendente.');
assert(submitState.includes('banner.dataset.pendingCount=String(rows.length)'),'Banner não distingue múltiplas solicitações pendentes.');

assert(!realtime.includes('setInterval('),'Sincronização de pedidos não pode usar polling por intervalo.');
assert(!realtime.includes('cloudWrite('),'Camada realtime deve ser somente leitura e não criar gravações automáticas.');
assert(!/\.set\s*\(/.test(realtime),'Camada realtime não pode criar documentos Firestore.');
assert(!/\.update\s*\(/.test(realtime),'Camada realtime não pode alterar documentos Firestore.');
assert(!/\.delete\s*\(/.test(realtime),'Camada realtime não pode excluir documentos Firestore.');

assert(rules.includes('match /questionnaires/{id}'),'Rules ativas não contêm questionários.');
assert(rules.includes('match /weeklyCheckins/{id}'),'Rules ativas não contêm relatórios semanais.');
assert(rules.includes('match /progressPhotos/{id}'),'Rules ativas não contêm metadados/fotos de progresso.');
assert(rules.includes('match /checkinSchedules/{uid}'),'Rules ativas não contêm programação semanal.');
assert(rules.includes('match /protocolReviewSchedules/{uid}'),'Rules ativas não contêm cronograma de atualização.');
assert(rules.includes('match /feedback/{id}'),'Rules ativas não contêm feedback.');
assert(rules.includes('match /notifications/{id}'),'Rules ativas não contêm central de notificações.');

if(fail.length){
  console.error('FALHA — entrega realtime / envio REST canônico de relatórios\n- '+fail.join('\n- '));
  process.exit(1);
}
console.log('APROVADO — relatórios com fotos usam commit REST atômico autenticado/App Check, payload reduzido Firestore-only e reconciliação sem retry cego.');
