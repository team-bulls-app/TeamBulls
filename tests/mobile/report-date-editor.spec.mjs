import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const read=name=>fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const core=read('app_v10_10_9_core.js');
function source(from,to){
  const start=core.indexOf(from),end=core.indexOf(to,start+from.length);
  if(start<0||end<0)throw new Error('Report fixture source changed: '+from);
  return core.slice(start,end);
}
const app=[
  source('function capturePhotoSession(','function hydrateSecureImages('),
  source('function normalizedName(','\n'),
  source('const esc=','\n'),
  source('const today=','/*'),
  source('function parseCivilDate(','function checkinRequestKey('),
  source('function weeklyCheckinQuestionFieldsHtml(', 'function openWeeklyCheckinModal('),
  source('async function classifyTrainerRequests(', 'function v109ReportMode('),
  source('const V109_REPORT_MODES=', '\n'),
  source('function v109ReportMode(', 'function v109ReportTrainerId('),
  source('function safePhotoDataUrl(', '\n'),
  source('function safePhotoPath(', '\n'),
  source('let reportDayFormatter;','function renderQuestList(')
].join('\n');
const setup=String.raw`
let CURRENT_USER={uid:'coach-a',role:'trainer'},MODE='cloud',AUTH_STATE_REVISION=1;
const auth={currentUser:{uid:'coach-a'}},VIEW_STUDENT={uid:'student-a'};
let NAVIGATION_SEQ=1;
const firebase={},photos={},metaReads=[];
const cloudGet=async ref=>photos[ref.id],hydrateSecureImages=()=>{},withTimeout=promise=>promise;
const ensureStorageService=async()=>({ref:path=>({
  getMetadata:async()=>{metaReads.push(path);if(path.includes('missing'))throw Error('unavailable');return {size:1100,contentType:'image/jpeg',fullPath:path};}
})});
function fixturePhoto(id,fields,metadata={}){
  photos[id]={id,exists:true,metadata:{fromCache:false,hasPendingWrites:false,...metadata},
    data:()=>({userId:'student-a',...fields})};
}
const template={studentId:'student-a',answered:true,createdAt:'2026-12-12T01:00:00Z',
  answeredAt:'2026-12-12T01:00:00Z',dueDate:'2026-12-10',weight:74.5,
  questions:['Data do relatório','Como foi?'],answers:['10/12/2026','Resposta original de teste']};
const remote={weeklyCheckins:{...template,id:'weekly-a'},questionnaires:{...template,id:'extra-a'}};
const db={
  collection:table=>({doc:id=>({table,id})}),
  runTransaction:async task=>{
    let staged;
    await task({
      get:async ({table,id})=>({exists:remote[table]?.id===id,data:()=>structuredClone(remote[table])}),
      update:(ref,data)=>{staged={ref,data};}
    });
    if(staged)Object.assign(remote[staged.ref.table],staged.data);
  }
};
const cloudWrite=promise=>promise,cloudWriteError=error=>error.message;
let WEEKLY_CHECKINS=[],TS_QUEST_CACHE=[],MY_QUEST_CACHE=[];
function openModal(id){
  for(const modal of document.querySelectorAll('.modal-backdrop'))modal.classList.toggle('open',modal.id===id);
}
function viewWeeklyCheckin(){}
function viewQuestionnaire(){}
function openStoredReport(kind){
  if(kind==='weekly'){
    WEEKLY_CHECKINS=[structuredClone(remote.weeklyCheckins)];
    return viewWeeklyCheckin('weekly-a');
  }
  TS_QUEST_CACHE=[structuredClone(remote.questionnaires)];
  return viewQuestionnaire('extra-a',true);
}
`;
test('domingo sem rede conta no prazo e a entrega de segunda inicia as 72 horas corridas',async({page})=>{
  await page.evaluate(()=>{
    Object.assign(remote.weeklyCheckins,{dueDate:'2026-12-13',firstAttemptAtMs:Date.parse('2026-12-14T02:59:00Z'),createdAt:'2026-12-14T03:04:30Z'});
    openStoredReport('weekly');
  });
  const receipt=page.locator('#weekly-checkin-view-body .tb-delivery-receipt');
  await expect(receipt).toContainText('13/12/2026 às 23:59:00');
  await expect(receipt).toContainText('No prazo pela primeira tentativa');
  await expect(receipt).toContainText('17/12/2026 às 00:04:30');
  expect(await page.evaluate(()=>reportDeliveryDate(remote.weeklyCheckins,'weekly'))).toBe('2026-12-14');
  const ignored=await page.evaluate(()=>[undefined,-1,Date.parse('2027-01-01T01:00:00Z')].map(firstAttemptAtMs=>
    reportTiming({...remote.weeklyCheckins,firstAttemptAtMs},'weekly').punctual));
  expect(ignored).toEqual([false,false,false]);
});

const pageMarkup=`<!doctype html><meta charset="utf-8"><style>.modal-backdrop:not(.open){display:none}</style>
<button onclick="openStoredReport('weekly')">Abrir semanal</button>
<button onclick="openStoredReport('questionnaire')">Abrir extra</button>
<section class="modal-backdrop" id="modal-weekly-checkin-view"><div id="weekly-checkin-view-body"></div></section>
<section class="modal-backdrop" id="modal-view-quest"><div id="quest-view-body"></div></section>
<script src="/report-date-editor/setup.js"></script><script src="/report-date-editor/photos.js"></script>`;

test.beforeEach(async({page})=>{
  const resources={
    '/report-date-editor/':['text/html',pageMarkup],
    '/report-date-editor/setup.js':['text/javascript',setup+'\n'+app],
    '/report-date-editor/photos.js':['text/javascript',read('modules/report-photo-ux-v10_10_10.js')]
  };
  await page.route('**/report-date-editor/**',route=>{
    const [contentType,body]=resources[new URL(route.request().url()).pathname];
    return route.fulfill({contentType,body});
  });
  await page.goto('/report-date-editor/');
});

test('trainer edits the written date of owned reports without changing original answers or delivery',async({page})=>{
  for(const [button,table] of [['Abrir semanal','weeklyCheckins'],['Abrir extra','questionnaires']]){
    const before=await page.evaluate(key=>structuredClone(remote[key]),table);
    await page.getByRole('button',{name:button}).click();
    const modal=page.locator('.modal-backdrop.open');
    await expect(modal).toContainText('Entregue em 11/12/2026');
    await expect(modal).toContainText(table==='weeklyCheckins'?'Programado para 10/12/2026':'Solicitado em 11/12/2026');
    await modal.getByText('Editar data informada',{exact:true}).click();
    const field=modal.getByLabel('Data informada no relatório');
    await expect(field).toHaveValue('2026-12-10');
    await field.fill('2026-12-09');
    await modal.getByRole('button',{name:'Salvar data'}).click();
    await expect(modal.getByRole('status')).toHaveText('Data informada salva.');
    expect(await page.evaluate(key=>structuredClone(remote[key]),table))
      .toEqual({...before,writtenReportDate:'2026-12-09'});
    await page.getByRole('button',{name:button}).click();
    await expect(modal.locator('[data-written-report-answer]')).toHaveText('09/12/2026');
    await expect(modal).toContainText('Resposta original de teste');
    await expect(modal).toContainText('Entregue em 11/12/2026');
  }

  await page.evaluate(()=>{
    CURRENT_USER.uid=auth.currentUser.uid='coach-b';
    VIEW_STUDENT.uid='student-b';
    AUTH_STATE_REVISION++;
  });
  await page.getByRole('button',{name:'Abrir semanal'}).click();
  await expect(page.locator('#modal-weekly-checkin-view.open')).toBeVisible();
  await expect(page.locator('#modal-weekly-checkin-view').getByText('Editar data informada',{exact:true})).toHaveCount(0);
  await page.evaluate(()=>{CURRENT_USER.role='student';CURRENT_USER.uid=auth.currentUser.uid=VIEW_STUDENT.uid='student-a';});
  await page.getByRole('button',{name:'Abrir extra'}).click();
  await expect(page.locator('#modal-view-quest.open')).toBeVisible();
  await expect(page.locator('#modal-view-quest').getByText('Editar data informada',{exact:true})).toHaveCount(0);
});

test('the global trainer archive allows a correction only for a linked student, even without an open student page',async({page})=>{
  await page.evaluate(()=>{
    VIEW_STUDENT.uid='';
    document.body.insertAdjacentHTML('afterbegin','<div id="app"><section id="screen-trainer"><div class="content"></div></section></div>');
    window.showScreen=id=>document.getElementById(id).classList.add('active');
    remote.questionnaires.trainerId='coach-a';
    const rows={
      users:[{id:'student-a',name:'Aluno de teste',trainerId:'coach-a',role:'student'}],
      questionnaires:[remote.questionnaires,{...remote.questionnaires,id:'archived',studentId:'archived-student'}]
    };
    const base=db.collection;
    db.collection=key=>({
      ...base(key),where(){return this;},limit(){return this;},
      async get(){return {docs:rows[key].map(row=>({id:row.id,data:()=>structuredClone(row)}))};}
    });
  });
  await page.addScriptTag({content:read('modules/trainer-sent-reports-v10_10_52.js')});
  await page.evaluate(()=>window.TeamBullsTrainerSentReports.open());
  await page.locator('[data-tb-open-report="extra-a"]').click();
  const modal=page.locator('#modal-view-quest.open');
  await modal.getByText('Editar data informada',{exact:true}).click();
  await modal.getByLabel('Data informada no relatório').fill('2026-12-03');
  await modal.getByRole('button',{name:'Salvar data'}).click();
  await expect(modal.getByRole('status')).toHaveText('Data informada salva.');
  expect(await page.evaluate(()=>remote.questionnaires.writtenReportDate)).toBe('2026-12-03');
  await page.locator('[data-tb-open-report="archived"]').click();
  await expect(modal).toContainText('Resposta original de teste');
  await expect(modal.getByText('Editar data informada',{exact:true})).toHaveCount(0);
});

test('student and trainer see Brasília time, nonempty answers and six confirmed photos on the same weekly receipt',async({page})=>{
  await page.evaluate(async()=>{
    const photoIds=['a','b','c','d','e','f'];
    const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
    for(const id of photoIds)fixturePhoto(id,{checkinId:'weekly-a',dataUrl:canvas.toDataURL('image/jpeg')});
    Object.assign(remote.weeklyCheckins,{photoIds,createdAt:{seconds:Date.parse('2026-12-12T01:03:45Z')/1000},
      submittedDate:'2025-01-01',writtenReportDate:'2025-01-02',answers:['data','   ','excedente']});
    await openStoredReport('weekly');
  });
  const receipt=page.locator('.modal-backdrop.open .tb-delivery-receipt');
  await expect(receipt).toContainText('Comprovante de entrega');
  await expect(receipt).toContainText('Entregue em 11/12/2026 às 22:03:45 (Brasília)');
  await expect(receipt).toContainText('1 de 2 respostas preenchidas');
  await expect(receipt).toContainText('6 de 6 fotos vinculadas');
  await expect(receipt.locator('.tb-report-photo-proof')).toHaveText('6 de 6 arquivos confirmados');
  await page.evaluate(async()=>{
    CURRENT_USER={role:'student',uid:'student-a'};auth.currentUser.uid='student-a';
    await openStoredReport('weekly');
  });
  await expect(receipt.locator('.tb-report-photo-proof')).toHaveText('6 de 6 arquivos confirmados');
  await expect(receipt.locator('details')).toHaveCount(0);
  expect(await page.evaluate(()=>metaReads)).toEqual([]);
});

test('JPEG markers alone cannot confirm a damaged image alongside valid photos',async({page})=>{
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
    const jpeg=canvas.toDataURL('image/jpeg');
    const bytes=atob(jpeg.split(',')[1]);
    const damaged='data:image/jpeg;base64,'+btoa(bytes.slice(0,3)+'\x00'+bytes.slice(-2));
    const photoIds=['a','b','c','d','e','f'];
    for(const id of photoIds)fixturePhoto(id,{checkinId:'weekly-a',dataUrl:id==='c'?damaged:jpeg});
    remote.weeklyCheckins.photoIds=photoIds;
    await openStoredReport('weekly');
  });
  const receipt=page.locator('.tb-delivery-receipt');
  await expect(receipt).toContainText('6 de 6 fotos vinculadas');
  await expect(receipt.locator('.tb-report-photo-proof')).toHaveText('5 de 6 arquivos confirmados · Verificação incompleta');
});

test('student and trainer histories count the same distinct photo links as the receipt',async({page})=>{
  await page.addScriptTag({content:[
    'function openFeedbackModal(){}',
    source('const jsArg=','\n'),
    source('function renderWeeklyCheckinHistory(','const V102_OPEN_TS_QUEST='),
    source('function renderQuestList(','async function openTsQuestionnaires('),
    source('renderQuestList=function(cache,listId,emptyId,fromTrainer){','function cancelQuestionnaireRequest(')
  ].join('\n')});
  await page.addScriptTag({content:read('modules/workflow-controls-v10_10_10.js')});
  await page.addScriptTag({content:read('modules/trainer-student-report-history-v10_10_55.js')});
  await page.evaluate(async()=>{
    document.body.insertAdjacentHTML('beforeend','<div id="ts-weekly-checkin-list"></div><div id="my-weekly-checkin-list"></div><div id="my-quest-list"></div><div id="my-quest-empty"></div>');
    const monthly={...remote.questionnaires,reportType:'monthly',photoIds:['a',' a ','','b','bad/path','b']};
    window.fetchWeeklyCheckins=async()=>[remote.weeklyCheckins];
    db.collection=()=>({where(){return this;},limit(){return this;},get:async()=>({docs:[{id:monthly.id,data:()=>monthly}]})});
    await TeamBullsTrainerStudentReportHistory.refresh();
    CURRENT_USER={role:'student',uid:'student-a'};auth.currentUser.uid='student-a';
    renderWeeklyCheckinHistory(WEEKLY_CHECKINS,'my-weekly-checkin-list');
    MY_QUEST_CACHE=[monthly];
    renderQuestList(MY_QUEST_CACHE,'my-quest-list','my-quest-empty',false);
  });
  const cards=page.locator('#ts-weekly-checkin-list .tb-update-history-card');
  await expect(cards.filter({hasText:'RELATÓRIO SEMANAL'})).toContainText('0 fotos');
  await expect(cards.filter({hasText:'ATUALIZAÇÃO MENSAL'})).toContainText('2 fotos');
  await expect(page.locator('#my-weekly-checkin-list')).toContainText('0 fotos');
  await expect(page.locator('#my-quest-list')).toContainText('2 fotos');
  await page.locator('#my-quest-list .quest-card').click();
  await expect(page.locator('.tb-delivery-receipt')).toContainText('2 de 6 fotos vinculadas');
});

test('photo proof rejects duplicate, cached, pending, missing and unrelated files while keeping the receipt readable',async({page})=>{
  await page.evaluate(async()=>{
    const ids=['ok','missing','wrong-student','wrong-parent','cached','pending'];
    for(const id of ids)fixturePhoto(id,{
      reportId:'extra-a',questionnaireId:id==='wrong-parent'?'other':'extra-a',
      userId:id==='wrong-student'?'student-b':'student-a',photoPath:'progressPhotos/student-a/'+id+'.jpg'
    },{fromCache:id==='cached',hasPendingWrites:id==='pending'});
    Object.assign(remote.questionnaires,{reportType:'monthly',requestMode:'full',photoIds:['ok','','  ','ok',...ids]});
    await openStoredReport('questionnaire');
  });
  const receipt=page.locator('.modal-backdrop.open .tb-delivery-receipt');
  await expect(receipt).toContainText('6 de 6 fotos vinculadas');
  await expect(receipt).toContainText('1 de 6 arquivos confirmados · Verificação incompleta');
  expect(await page.evaluate(()=>metaReads.sort())).toEqual(['progressPhotos/student-a/missing.jpg','progressPhotos/student-a/ok.jpg']);
  await page.evaluate(async()=>{
    Object.assign(remote.questionnaires,{requestMode:'photos',questions:[],photoIds:['ok','ok','  ']});
    CURRENT_USER={role:'student',uid:'student-a'};auth.currentUser.uid='student-a';
    MY_QUEST_CACHE=[remote.questionnaires];await viewQuestionnaire('extra-a',false);
  });
  await expect(receipt).toContainText('Sem perguntas');
  await expect(receipt).toContainText('1 de 6 fotos vinculadas');
  await expect(receipt).toContainText('1 de 6 arquivos confirmados');
});

test('written-only receipts never infer delivery time from the requested or written date',async({page})=>{
  await page.evaluate(async()=>{
    Object.assign(remote.questionnaires,{requestMode:'written',answeredAt:null,submittedDate:'2026-12-12',photoIds:[]});
    await openStoredReport('questionnaire');
  });
  const receipt=page.locator('.modal-backdrop.open .tb-delivery-receipt');
  await expect(receipt).toContainText('Horário de entrega sem confirmação');
  await expect(receipt).not.toContainText('Brasília');
  await expect(receipt).toContainText('2 de 2 respostas preenchidas');
  await expect(receipt).toContainText('Fotos não solicitadas');
  await expect(receipt.locator('.tb-report-photo-proof')).toHaveCount(0);
});

test('trainer archive counts only released requests, keeping the history when one schedule is unavailable',async({page})=>{
  const result=await page.evaluate(async()=>{
    const reads=[];
    window.ensureReportCycleRuntime=async()=>{};
    window.TeamBullsMonthlyReports={
      async loadSchedule(uid){reads.push(uid);if(uid==='offline')throw Error('offline');return {trainerId:'coach-a',uid};},
      cycle:schedule=>({id:schedule.uid,pending:schedule.uid!=='later'})
    };
    const monthly={reportType:'monthly',trainerId:'coach-a',studentId:'now'};
    const rows=[{...monthly,id:'now'},{...monthly,id:'older'},{...monthly,id:'later',studentId:'later'},
      {...monthly,id:'cancelled',cancelledAt:1},{...monthly,id:'answered',answered:true},
      {...monthly,id:'offline',studentId:'offline'},{id:'manual',reportType:'standard-extra'}];
    return {states:Object.fromEntries(await classifyTrainerRequests(rows)),reads};
  });
  expect(result.states).toEqual({now:'pending',older:'superseded',later:'scheduled',cancelled:'cancelled',
    answered:'answered',offline:'unknown',manual:'pending'});
  expect(result.reads.sort()).toEqual(['later','now','offline']);
});

test('student date is automatic in both forms and stays at the same index when submitting after midnight',async({page})=>{
  await page.evaluate(()=>{
    Date.now=()=>Date.parse('2026-12-13T00:10:00Z');
    CURRENT_USER={role:'student',uid:'student-a'};
    auth.currentUser.uid='student-a';
    const questions=['Nome completo:', 'Data do envio do relatório:', 'Peso atual em jejum:', 'Data da próxima competição?'];
    document.body.innerHTML='<div id="weekly">'+weeklyCheckinQuestionFieldsHtml(questions,{})+
      '</div><div id="quest-answer-form">'+questionnaireFieldsHtml({questions})+'</div>';
  });
  for(const selector of ['#weekly','#quest-answer-form']){
    const form=page.locator(selector);
    const day=form.getByLabel('Data de envio automática');
    await expect(day).toHaveValue('12/12/2026');
    await expect(day).not.toBeEditable();
    await expect(form.locator('textarea,input')).toHaveCount(4);
    await form.getByLabel('Nome completo:').fill('Teste');
    await form.locator('[data-weekly-question="2"],[data-qi="2"]').fill('70');
    await form.getByLabel('Data da próxima competição?').fill('20/12');
  }
  await page.evaluate(()=>{Date.now=()=>Date.parse('2026-12-13T03:01:00Z');});
  for(const selector of ['#weekly','#quest-answer-form']){
    const answers=await page.locator(selector+' :is(textarea,input)').evaluateAll(areas=>areas.map(studentReportAnswer));
    expect(answers).toEqual(['Teste','13/12/2026','70','20/12']);
  }
});
