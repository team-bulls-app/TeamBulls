import fs from 'node:fs';
import {spawnSync} from 'node:child_process';

const fail=[];
const read=path=>fs.readFileSync(path,'utf8');
const assert=(ok,message)=>{if(!ok)fail.push(message);};
const has=(text,needle,message)=>assert(text.includes(needle),message);
const lacks=(text,needle,message)=>assert(!text.includes(needle),message);

const modulePath='modules/workflow-controls-v10_10_10.js';
assert(fs.existsSync(modulePath),'Módulo workflow-controls ausente.');
if(fs.existsSync(modulePath)){
  const syntax=spawnSync(process.execPath,['--check',modulePath],{encoding:'utf8'});
  assert(syntax.status===0,'workflow-controls possui JavaScript inválido: '+String(syntax.stderr||'').trim());
}

const workflow=fs.existsSync(modulePath)?read(modulePath):'';
const config=read('config_v10_7.js');
const sw=read('sw.js');
const legacySw=read('sw_47.js');

has(workflow,"const LOCK_FIELD='weeklyEditLocks'",'Bloqueios não possuem campo persistente próprio.');
has(workflow,'function materializeWeeks(exercise,weeks)','Bloquear semana não materializa a prescrição herdada.');
has(workflow,'function toggleCurrentWeekLock()','Controle de trancar/destrancar semana ausente.');
has(workflow,'function toggleExerciseLock()','Controle de trancar/destrancar 8 semanas ausente.');
has(workflow,'TRANCAR SEMANA','Botão de bloqueio da semana ausente.');
has(workflow,'TRANCAR 8 SEMANAS','Botão de bloqueio do exercício ausente.');
has(workflow,'if(!weekLocked(target,week))','Cópia em lote não preserva semana protegida.');
has(workflow,"input:checked:not(:disabled)",'Cópia em lote pode incluir destino visualmente bloqueado.');
has(workflow,'filter(exercise=>!weekLocked(exercise,week))','Aplicação em massa de técnicas não exclui exercícios protegidos.');
has(workflow,'techniqueLockConflict','Super set pode alterar parceiro protegido sem validação.');

has(workflow,'function nextScheduledDueFromSubmission(schedule,checkins)','Cálculo do próximo relatório a partir do envio ausente.');
has(workflow,".filter(item=>String(item?.requestKind||'scheduled')!=='manual'",'Relatório extra pode reiniciar a agenda semanal.');
has(workflow,"date:reportDeliveryDate(item,'weekly')",'Agenda semanal deve ler a data de entrega do servidor.');
has(workflow,'return addDaysIso(last.date,interval);','Próxima entrega deve usar a data real de envio.');
has(workflow,'Próxima entrega: ${fmt(WEEKLY_CHECKIN_REQUEST.dueDate)}','Interface deve exibir o prazo calculado para a entrega.');
lacks(workflow,"db.collection('checkinSchedules').doc(studentUid).update",'Aluno ganhou gravação direta indevida na agenda semanal.');
lacks(workflow,"db.collection('checkinSchedules').doc(studentUid).set",'Módulo novo não deve ampliar escrita do aluno em checkinSchedules.');

has(workflow,'#modal-feedback.tb-feedback-float{pointer-events:none','Backdrop de feedback continua bloqueando a tela atrás.');
has(workflow,'.feedback-editor-sheet{pointer-events:auto','Editor de feedback deixou de receber interação.');
has(workflow,'function startFeedbackDrag(event)','Janela de feedback não pode ser movida.');
has(workflow,'setFeedbackMinimized','Janela de feedback não pode ser minimizada.');
has(workflow,'openFeedbackForWeeklyReport','Relatório semanal não possui ação de feedback contextual.');
has(workflow,'sourceType','Feedback contextual não registra a origem do relatório/atualização.');
has(workflow,"message.length>30000",'Limite de 30.000 caracteres do feedback extenso não foi preservado.');

has(config,'workflow-controls-v10_10_10.js?v=10.10.10-workflow5','Loader não entrega workflow-controls com cache-bust próprio.');
assert(config.indexOf('prescription-propagation-v10_10_9.js')<config.indexOf('workflow-controls-v10_10_10.js'),'Workflow controls precisa executar depois das camadas de propagação.');
assert(config.indexOf('workflow-controls-v10_10_10.js')<config.indexOf('modal-stack-stability-v10_10_9.js'),'Workflow controls precisa executar antes da estabilidade final de modais.');
for(const [name,text] of [['sw.js',sw],['sw_47.js',legacySw]]){
  has(text,'workflow-controls-v10_10_10.js?v=10.10.10-workflow5',`${name} não prepara workflow-controls offline.`);
  has(text,'security-hardening-v10_10_9.js?v=10.10.10-security10',`${name} não prepara o hardening security8.`);
  has(text,'legacy-student-link-repair-v10_10_10.js?v=10.10.10-legacy-links6',`${name} não prepara o reconciliador legacy-links6 offline.`);
  assert(/const CACHE_HOTFIX='[^']+'/.test(text),`${name} não possui uma revisão de cache explícita.`);
}

if(fail.length){
  console.error('FALHA — workflow controls check\n- '+fail.join('\n- '));
  process.exit(1);
}
console.log('APROVADO — bloqueios, agenda pós-envio, feedback flutuante e preparação offline verificados independentemente da revisão global do shell.');
