import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const read=name=>fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const app=read('app_v10_10_9_core.js');
const times=app.slice(app.indexOf('let reportDayFormatter;'),app.indexOf('function reportDateFromTimestamp('));
const modules=['workflow-storage-v10_10_71','student-report-outbox-v10_10_76','student-report-submit-reconciliation-v10_10_57'];
const setup=String.raw`
${times}
window.confirmedDrafts=[];
window.TeamBullsWorkflowDrafts={confirmedReport:(...args)=>window.confirmedDrafts.push(args)};
let CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'},MODE='cloud';
const auth={currentUser:{uid:'student-a',getIdToken:async()=> 'fixture-token'}};
const CFG={firebase:{projectId:'report-fixture'}};
const db={collection(){return {where(){return this;},get:async()=>({docs:[]})};}};
const currentDay='2026-12-12',today=()=>currentDay;
const request={studentId:'student-a',pending:true,kind:'scheduled',requestKey:'scheduled:2026-12-12',dueDate:currentDay};
const weeklyCheckinDocId=(uid,key)=>uid+'-'+key;
const weeklyId=weeklyCheckinDocId(request.studentId,request.requestKey);
const buildWeeklyCheckinQuestions=()=>({questions:['Como foi?','Peso atual em jejum, ao acordar:'],sectionAt:{1:'4. Peso'}});
const assertFixtureWeek=async value=>{
  if(value.studentId!==CURRENT_USER.uid||value.requestKey!==request.requestKey)throw new Error('Período alterado');
};
window.TeamBullsWeeklyReportIntegrity={openedRequest:()=>request,assertSubmissionCurrent:assertFixtureWeek,assertQueuedSubmission:assertFixtureWeek};
let WEEKLY_CHECKIN_FILES=[],QUESTIONNAIRE_REPORT_FILES=[];
let CUR_ANSWER_QUEST_ID='written-report',CURRENT_ANSWER_REPORT={id:CUR_ANSWER_QUEST_ID,studentId:'student-a',trainerId:'trainer-a',requestMode:'written',questions:['Como foi?']};
const CHECKIN_POSES=['a','b','c','d','e','f'];
const compressImageFile=async file=>'data:image/jpeg;base64,'+btoa(await file.text());
const showToast=()=>{},loadWeeklyCheckinState=async()=>{},renderCalendar=()=>{};
function submitWeeklyCheckin(){throw new Error('Envio semanal legado');}
function submitQuestionnaireAnswers(){throw new Error('Envio de questionário legado');}
let fakeOnline=sessionStorage.getItem('online')==='yes',advance=0;
const now=Date.now.bind(Date);Date.now=()=>now()+advance;
Object.defineProperty(navigator,'onLine',{get:()=>fakeOnline});
window.setReportOnline=value=>{fakeOnline=value;sessionStorage.setItem('online',value?'yes':'no');window.dispatchEvent(new Event(value?'online':'offline'));};
window.advanceReportTime=()=>{advance+=61000;};
window.setReportUser=uid=>{CURRENT_USER={uid,role:'student',trainerId:'trainer-a'};auth.currentUser={uid,getIdToken:async()=> 'fixture-token'};};
window.seedPhotos=()=>{WEEKLY_CHECKIN_FILES=CHECKIN_POSES.map((photo,index)=>new File(['photo-'+photo],index+'.jpg',{type:'image/jpeg'}));};
window.fetch=async (url,options)=>{
  const result=await window.reportFixtureFetch(url,options?.method||'GET',options?.body||'',auth.currentUser.uid);
  return {status:result.status,ok:result.status<400,json:async()=>{
    if(result.interrupted)throw new SyntaxError('Unexpected end of JSON input');
    return result.data;
  }};
};
`;

async function fixture(page,{alreadyReceived=false,interruptedReads=[],legacyWeekly=false,existing,afterCommit}={}){
  const remote=new Map(),commits=[];
  const path='projects/report-fixture/databases/(default)/documents/';
  const question=path+'questionnaires/written-report';
  remote.set(question,{name:question,updateTime:'2026-12-12T12:00:00Z',fields:{
    studentId:{stringValue:'student-a'},trainerId:{stringValue:'trainer-a'},requestMode:{stringValue:'written'},questions:{arrayValue:{values:[{stringValue:'Como foi?'}]}},answered:{booleanValue:false}
  }});
  existing?.(remote,path,question);
  if(legacyWeekly){
    const schedule=path+'checkinSchedules/student-a';
    remote.set(schedule,{name:schedule,fields:{studentId:{stringValue:'student-a'},nextDueDate:{stringValue:'2026-12-16'},intervalDays:{integerValue:'7'},enabled:{booleanValue:true}}});
  }
  await page.exposeFunction('reportFixtureFetch',(url,method,body,uid)=>{
    expect(uid).toBe('student-a');
    if(url.endsWith(':runQuery')){
      const query=JSON.parse(body).structuredQuery;
      if(legacyWeekly)expect(query.from[0].collectionId).toBe('weeklyCheckins');
      expect(query.where.fieldFilter.value.stringValue).toBe(uid);
      return {status:200,data:[...remote.values()].filter(row=>row.name.startsWith(path+'weeklyCheckins/')).map(document=>({document})).concat({readTime:'2026-12-12T12:00:00Z'})};
    }
    if(url.endsWith(':commit')){
      const writes=JSON.parse(body).writes;
      commits.push(writes);
      if(commits.length>1||alreadyReceived||legacyWeekly){
        for(const write of writes){
          const {name,fields}=write.update;
          const previous=remote.get(name);
          const at=name===question?'answeredAt':'createdAt';
          remote.set(name,{name,fields:{...previous?.fields,...fields,[at]:{timestampValue:'2026-12-12T12:01:00Z'}},updateTime:'2026-12-12T12:01:00Z'});
        }
      }
      afterCommit?.(remote,path,question);
      if(commits.length===1&&!legacyWeekly)return alreadyReceived?{status:200,interrupted:true}:{status:503,data:{}};
      return {status:200,data:{writeResults:writes.map(()=>({})),commitTime:'2026-12-12T12:01:00Z'}};
    }
    expect(method).toBe('GET');
    if(legacyWeekly)expect(url).not.toContain('/protocolReviewSchedules/');
    const row=remote.get(decodeURIComponent(new URL(url).pathname.slice(4)));
    if(row?.name===question&&interruptedReads.length){interruptedReads.pop();return {status:200,interrupted:true};}
    return row?{status:200,data:row}:{status:404,data:{}};
  });
  const html='<!doctype html><meta charset="utf-8"><section id="student-report-outbox" hidden><p></p></section>'+
    '<div class="modal-backdrop open" id="modal-weekly-checkin"><textarea data-weekly-question="0">Resposta semanal</textarea><input type="number" id="weekly-checkin-weight" data-weekly-question="1" value="73.4"><div id="weekly-checkin-send-status" hidden><p data-report-send-message></p><button data-report-copy-diagnostic></button></div></div>'+
    '<div class="modal-backdrop open" id="modal-answer-quest"><div id="quest-answer-form"><textarea>Resposta escrita</textarea></div><div id="questionnaire-send-status" hidden><p data-report-send-message></p><button data-report-copy-diagnostic></button></div></div>'+
    '<script src="/report-outbox/setup.js"></script>'+[...modules,...(legacyWeekly?['weekly-report-integrity-v10_10_58']:[])].map(name=>`<script src="/report-outbox/${name}.js"></script>`).join('');
  await page.route('**/report-outbox/**',route=>{
    const file=new URL(route.request().url()).pathname.split('/').at(-1);
    if(!file)return route.fulfill({contentType:'text/html',body:html});
    return route.fulfill({contentType:'text/javascript',body:file==='setup.js'?setup:read('modules/'+file)});
  });
  await page.goto('/report-outbox/');
  return commits;
}

async function pendingCopy(page){
  return page.evaluate(async()=>{
    const [row]=await TeamBullsReportOutbox.list();
    if(!row)return null;
    const entry=await TeamBullsWorkflowStorage.get(row);
    if(!entry)return null; // O envio foi confirmado entre a listagem e a leitura.
    return {status:entry.status,reason:entry.reason,answers:entry.payload.answers,
      photos:await Promise.all(entry.files.map(file=>file.blob.text()))};
  });
}

async function enableAppCheck(page){
  await page.evaluate(()=>{
    CFG.appCheckSiteKey='fixture';
    window.TeamBulls107={state:{}};
    window.loadSdkOnce=async()=>true;
    window.withTimeout=promise=>promise;
    window.verifications=0;
    window.firebase={appCheck:Object.assign(()=>({
      activate(){},
      async getToken(){
        if(++window.verifications===1)throw Object.assign(new Error('erro privado do teste'),{
          code:'appCheck/initial-throttle',customData:{httpStatus:403}
        });
        return {token:'private-fixture-token'};
      }
    }),{ReCaptchaEnterpriseProvider:class{}})};
  });
  await page.addScriptTag({content:app.slice(app.indexOf('async function initOptionalAppCheck('),app.indexOf('function initFirebase(){'))});
  await page.addScriptTag({content:read('modules/support-diagnostics-v10_10_9.js')});
}

test('a recusa do provedor no aparelho mantém o relatório até a próxima verificação válida',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  await enableAppCheck(page);
  await page.evaluate(async()=>{seedPhotos();await submitWeeklyCheckin();setReportOnline(true);});
  await expect(page.locator('#student-report-outbox')).toContainText('verificação de segurança foi recusada');
  await page.evaluate(()=>TeamBullsReportOutbox.drain());
  expect(await page.evaluate(()=>verifications)).toBe(1);
  const summary=await page.evaluate(()=>TeamBullsSupportDiagnostics.createSummary());
  expect(summary).toContain('validação recusada');
  expect(summary).not.toMatch(/erro privado|fixture-token|Resposta semanal|photo-a/);
  expect(commits).toHaveLength(0);
  expect((await pendingCopy(page)).photos).toHaveLength(6);
  await page.evaluate(()=>{advanceReportTime();setReportOnline(true);});
  await expect.poll(()=>pendingCopy(page)).toBeNull();
  expect(commits).toHaveLength(1);
  expect(await page.evaluate(()=>TeamBullsSupportDiagnostics.createSummary())).toContain('validação confirmada');
  await expect(page.locator('#weekly-checkin-send-status')).toContainText('6 fotos gravadas');
});

test('cadastro recusado não cria conta, não consome convite e mantém formulário',async({page})=>{
  await fixture(page);
  await enableAppCheck(page);
  await page.evaluate(()=>{
    document.body.innerHTML='<input id="reg-code" value="TB-ABCDE-FGHIJ-KLMNO"><input id="reg-name" value="Teste">'+
      '<input id="reg-email" value="teste@example.invalid"><input type="password" id="reg-pass" value="Teste-123">'+
      '<button id="btn-register"></button><div id="reg-error"></div>';
    Object.assign(window,{doRegister(){},clearAuthError(){},showAuthError:(id,msg)=>document.getElementById(id).textContent=msg,
      AUTH_HANDLED:false,ensureFirebaseReady:async()=>true,created:0,checked:0});
    auth.createUserWithEmailAndPassword=()=>{created++;throw Error('inesperado');};
    db.collection=()=>{checked++;throw Error('inesperado');};
    setReportOnline(true);
  });
  await page.addScriptTag({content:read('modules/v107-invites.js')});
  await page.evaluate(async()=>{await doRegister();await doRegister();});
  await expect(page.locator('#reg-error')).toContainText('REG-APP-DENIED');
  await expect(page.locator('#reg-code')).toHaveValue('TB-ABCDE-FGHIJ-KLMNO');
  await expect(page.locator('#btn-register')).toBeEnabled();
  expect(await page.evaluate(()=>[created,checked,verifications])).toEqual([0,0,1]);
});

test('verificação recusada antes do envio preserva seis fotos e retoma automaticamente na mesma conta',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  await page.evaluate(async()=>{
    CFG.appCheckSiteKey='fixture';
    window.codes=[];
    window.TeamBullsWorkflowSync={recordError:({code})=>codes.push(code)};
    window.TeamBullsAppCheck={getToken:async()=>{throw Object.assign(new Error('Mensagem privada'),{code:'team-bulls/app-check-denied'});}};
    seedPhotos();
    await submitWeeklyCheckin();
    setReportOnline(true);
  });
  await expect(page.locator('#weekly-checkin-send-status')).toContainText('verificação de segurança foi recusada');
  await expect(page.locator('#student-report-outbox')).toContainText('verificação de segurança foi recusada');
  await expect(page.locator('body')).not.toContainText('Mensagem privada');
  expect(await page.evaluate(()=>codes)).toContain('team-bulls/app-check-denied');
  expect(commits).toHaveLength(0);
  expect(await pendingCopy(page)).toMatchObject({status:'report-queued',answers:['Resposta semanal','73.4'],
    photos:['photo-a','photo-b','photo-c','photo-d','photo-e','photo-f']});
  const revision=await page.evaluate(async()=>{
    const revision=(await TeamBullsReportOutbox.list())[0].deliveryRevision;
    window.TeamBullsAppCheck.getToken=async()=>{throw Object.assign(new Error(),{code:'team-bulls/app-check-unavailable'});};
    await TeamBullsReportOutbox.drain();
    return revision;
  });
  await expect(page.locator('#student-report-outbox')).toContainText('verificação de segurança está indisponível');
  expect(await page.evaluate(async()=>(await TeamBullsReportOutbox.list())[0].deliveryRevision)).toBe(revision);
  await page.evaluate(async()=>{
    setReportOnline(false);
    setReportUser('student-b');
    TeamBullsReportOutbox.wake();
  });
  await expect(page.locator('#student-report-outbox')).toBeHidden();
  expect(await pendingCopy(page)).toBeNull();
  await page.reload();
  expect(await pendingCopy(page)).toMatchObject({status:'report-queued',answers:['Resposta semanal','73.4'],
    photos:['photo-a','photo-b','photo-c','photo-d','photo-e','photo-f']});
  await page.evaluate(()=>{
    CFG.appCheckSiteKey='fixture';
    window.TeamBullsAppCheck={getToken:async()=>({token:'fixture-app-check'})};
    setReportOnline(true);
  });
  await expect.poll(()=>pendingCopy(page)).toBeNull();
  expect(commits).toHaveLength(1);
  await expect(page.locator('#weekly-checkin-send-status')).toContainText('6 fotos gravadas');
});

test('verificação recusada ao confirmar entrega interrompida não autoriza um segundo envio',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  await page.evaluate(async()=>{
    CFG.appCheckSiteKey='fixture';
    const original=window.fetch;
    let deny=false;
    window.TeamBullsAppCheck={getToken:async()=>{
      if(deny)throw Object.assign(new Error('Privado'),{code:'team-bulls/app-check-denied'});
      return {token:'fixture-app-check'};
    }};
    window.fetch=(url,options)=>{
      if(url.endsWith(':commit'))deny=true;
      return original(url,options);
    };
    await submitQuestionnaireAnswers();
    setReportOnline(true);
  });
  await expect(page.locator('#student-report-outbox')).toContainText('verificação de segurança foi recusada');
  expect(commits).toHaveLength(1);
  expect(await pendingCopy(page)).toMatchObject({status:'report-queued',answers:['Resposta escrita']});
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([]);
  await page.evaluate(async()=>{
    advanceReportTime();
    await TeamBullsReportOutbox.drain();
    setReportOnline(false);
  });
  expect(commits).toHaveLength(1);
  await page.reload();
  await page.evaluate(()=>{
    CFG.appCheckSiteKey='fixture';
    window.TeamBullsAppCheck={getToken:async()=>({token:'fixture-app-check'})};
    setReportOnline(true);
  });
  await expect.poll(()=>pendingCopy(page)).toBeNull();
  expect(commits).toHaveLength(1);
  await expect(page.locator('#questionnaire-send-status')).toContainText('1 resposta');
});

test('sessão trocada durante a verificação impede a consulta e uma permissão negada mantém a entrega bloqueada',async({page})=>{
  const commits=await fixture(page);
  const requests=await page.evaluate(async()=>{
    CFG.appCheckSiteKey='fixture';
    window.TeamBullsAppCheck={getToken:async()=>{
      setReportUser('student-b');
      return {token:'fixture-app-check'};
    }};
    let count=0;
    window.fetch=async()=>{count++;return {ok:false,status:403,json:async()=>({})};};
    await submitQuestionnaireAnswers();
    setReportOnline(true);
    await TeamBullsReportOutbox.drain();
    setReportOnline(false);
    return count;
  });
  expect(requests).toBe(0);
  expect(await pendingCopy(page)).toBeNull();
  await page.evaluate(()=>{
    setReportUser('student-a');
    window.TeamBullsAppCheck.getToken=async()=>({token:'fixture-app-check'});
    setReportOnline(true);
  });
  await expect.poll(()=>pendingCopy(page)).toMatchObject({status:'report-blocked',reason:'permission',answers:['Resposta escrita']});
  await expect(page.locator('#student-report-outbox')).toContainText('O servidor recusou o envio');
  await expect(page.locator('#student-report-outbox')).not.toContainText('verificação de segurança');
  expect(commits).toHaveLength(0);
});

test('uma entrega escrita diferente na nuvem mantém a cópia local após reabrir, sem sobrescrever nenhuma delas',async({page})=>{
  const commits=await fixture(page,{existing:(remote,path,question)=>{
    const fields=remote.get(question).fields;
    fields.answered={booleanValue:true};
    fields.answers={arrayValue:{values:[{stringValue:'Outra resposta'}]}};
    fields.photoIds={arrayValue:{}};
  }});
  await page.evaluate(()=>submitQuestionnaireAnswers());
  await page.reload();
  await page.evaluate(()=>setReportOnline(true));
  await expect.poll(()=>pendingCopy(page)).toEqual({status:'report-blocked',reason:'duplicate',answers:['Resposta escrita'],photos:[]});
  await expect(page.locator('#student-report-outbox')).toContainText('entrega diferente');
  expect(commits).toHaveLength(0);
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([]);
});

test('sem confirmação de rede, uma foto divergente não valida as outras cinco nem apaga a fila semanal',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true,afterCommit:remote=>{
    const photo=[...remote.values()].find(row=>row.name.endsWith('-p4'));
    photo.fields.dataUrl={stringValue:'data:image/jpeg;base64,b3V0cmE='};
  }});
  await page.evaluate(async()=>{seedPhotos();await submitWeeklyCheckin();setReportOnline(true);});
  await expect.poll(()=>pendingCopy(page),{timeout:14000}).toEqual({
    status:'report-blocked',reason:'duplicate',answers:['Resposta semanal','73.4'],
    photos:['photo-a','photo-b','photo-c','photo-d','photo-e','photo-f']
  });
  expect(commits).toHaveLength(1);
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([]);
  await expect(page.locator('#weekly-checkin-send-status')).not.toContainText('confirmado');
});

test('uma entrega escrita igual já recebida é reconhecida sem reenviar',async({page})=>{
  const commits=await fixture(page,{existing:(remote,path,question)=>{
    const fields=remote.get(question).fields;
    fields.answered={booleanValue:true};
    fields.answeredAt={timestampValue:'2026-12-12T12:01:00Z'};
    fields.answers={arrayValue:{values:[{stringValue:'Resposta escrita'}]}};
    fields.photoIds={arrayValue:{}};
  }});
  await page.evaluate(async()=>{await submitQuestionnaireAnswers();setReportOnline(true);});
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
  expect(commits).toHaveLength(0);
  await expect(page.locator('#questionnaire-send-status')).toContainText('09:01:00 (Brasília) · 1 resposta');
});

test('a formerly blocked weekly report ships on reopening with its original period, answers and six photos',async({page})=>{
  const commits=await fixture(page,{legacyWeekly:true});
  await page.evaluate(async()=>{
    seedPhotos();
    const dueDate='2026-11-25',requestKey='scheduled:'+dueDate,id=weeklyCheckinDocId('student-a',requestKey);
    const oldRequest={studentId:'student-a',kind:'scheduled',requestKey,dueDate,pending:true};
    const result=await TeamBullsWorkflowStorage.put({owner:'student-a',subject:'student-a',kind:'delivery',id:'w:'+id},{
      source:'report-outbox',status:'report-blocked',reportKind:'w',reportId:id,
      payload:{request:oldRequest,weight:76.4,answers:['Resposta guardada antes da atualização'],questions:['Como foi?'],sectionAt:{}},
      files:WEEKLY_CHECKIN_FILES.map((blob,index)=>({id:String(index),name:blob.name,blob}))
    });
    if(!result.media)throw new Error('O teste precisa de uma cópia local completa');
    sessionStorage.setItem('online','yes');
  });
  expect(commits).toHaveLength(0);
  await page.reload();
  await expect.poll(()=>commits.length).toBe(1);
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
  const writes=commits[0],report=writes.at(-1).update;
  expect(writes).toHaveLength(7);
  expect(report.name).toMatch(/scheduled:2026-11-25$/);
  expect(report.fields.dueDate.stringValue).toBe('2026-11-25');
  expect(report.fields.weight.doubleValue).toBe(76.4);
  expect(report.fields.answers.arrayValue.values).toEqual([{stringValue:'Resposta guardada antes da atualização'}]);
  expect(writes.slice(0,6).map(write=>Buffer.from(write.update.fields.dataUrl.stringValue.split(',')[1],'base64').toString())).toEqual(['photo-a','photo-b','photo-c','photo-d','photo-e','photo-f']);
});

test('weekly report survives a reload with six photos and sends when the same student reconnects',async({page})=>{
  const commits=await fixture(page);
  await page.evaluate(async()=>{seedPhotos();await submitWeeklyCheckin();});
  const first=await page.evaluate(async()=>(await TeamBullsReportOutbox.list())[0].payload.firstAttemptAtMs);
  expect(first).toBeGreaterThan(0);
  await expect(page.locator('#student-report-outbox')).toContainText('1 relatório salvo');
  expect(commits).toHaveLength(0);
  await page.reload();
  await page.evaluate(()=>{setReportUser('student-b');setReportOnline(true);});
  expect(await page.evaluate(()=>TeamBullsReportOutbox.list())).toHaveLength(0);
  expect(commits).toHaveLength(0);
  await page.evaluate(()=>{
    setReportUser('student-a');
    Object.defineProperty(document,'hidden',{get:()=>true});
    document.dispatchEvent(new Event('visibilitychange'));
    setReportOnline(true);
  });
  await expect.poll(()=>commits.length).toBe(1);
  expect(commits[0]).toHaveLength(7);
  const fields=commits[0].at(-1).update.fields;
  expect(Number(fields.firstAttemptAtMs.integerValue)).toBe(first);
  expect(fields.answers.arrayValue.values).toEqual([{stringValue:'Resposta semanal'},{stringValue:'73.4'}]);
  expect(fields.weight).toEqual({doubleValue:73.4});
  expect(commits[0].slice(0,6).every(write=>write.update.fields.weight.doubleValue===73.4)).toBe(true);
  const encoded=commits[0].slice(0,6).map(write=>write.update.fields.dataUrl.stringValue.split(',')[1]);
  expect(encoded.map(photo=>Buffer.from(photo,'base64').toString())).toEqual(['photo-a','photo-b','photo-c','photo-d','photo-e','photo-f']);
  await expect.poll(()=>page.evaluate(()=>TeamBullsStudentReportSubmitReconciliation.state().uncertain)).toBe(1);
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([]);
  await expect(page.locator('#weekly-checkin-send-status')).not.toContainText('fotos gravadas');
  await page.evaluate(()=>{advanceReportTime();setReportOnline(true);});
  await expect.poll(()=>commits.length).toBe(2);
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
  expect(commits[1].at(-1).update.name).toBe(commits[0].at(-1).update.name);
  expect(commits[1].at(-1).update.fields.firstAttemptAtMs).toEqual(fields.firstAttemptAtMs);
  await expect(page.locator('#weekly-checkin-send-status')).toContainText('09:01:00 (Brasília) · 2 respostas · 6 fotos gravadas');
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([['w','scheduled:2026-12-12','student-a',expect.any(Number)]]);
});

test('written report with a lost acknowledgement is confirmed without a second upload',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  await page.evaluate(()=>submitQuestionnaireAnswers());
  const first=await page.evaluate(async()=>(await TeamBullsReportOutbox.list())[0].payload.firstAttemptAtMs);
  expect(first).toBeGreaterThan(0);
  await expect(page.locator('#questionnaire-send-status')).toContainText('Relatório salvo no aparelho');
  await page.reload();
  await page.evaluate(()=>setReportOnline(true));
  await expect.poll(()=>commits.length).toBe(1);
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
  expect(commits[0]).toHaveLength(1);
  expect(commits[0][0].update.fields.answers.arrayValue.values).toEqual([{stringValue:'Resposta escrita'}]);
  expect(Number(commits[0][0].update.fields.firstAttemptAtMs.integerValue)).toBe(first);
  await expect(page.locator('#questionnaire-send-status')).toContainText('09:01:00 (Brasília) · 1 resposta');
  await expect(page.locator('#questionnaire-send-status')).not.toContainText('fotos gravadas');
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([['q','written-report','student-a',expect.any(Number)]]);
});

test('uma entrega travada em outra conta não ocupa a fila atual nem apaga respostas',async({page})=>{
  await fixture(page);
  await page.evaluate(async()=>{
    const queue=TeamBullsReportOutbox;
    window.reportCalls=[];
    window.releaseReport={};
    queue.connect({active:()=>true,send:async job=>{
      reportCalls.push([job.owner,job.payload.answers[0]]);
      return new Promise(resolve=>{releaseReport[job.owner]=()=>resolve('confirmed');});
    }});
    for(const uid of ['student-b','student-a']){
      setReportUser(uid);
      const result=await queue.enqueue(uid,'q','same-id',{answers:['resposta-'+uid]},[]);
      if(result!=='queued')throw Error('Não foi possível preparar a fila');
    }
    setReportOnline(true);
    window.firstDelivery=queue.drain();
  });
  await expect.poll(()=>page.evaluate(()=>reportCalls)).toEqual([['student-a','resposta-student-a']]);
  await page.evaluate(()=>{
    setReportUser('student-b');
    window.dispatchEvent(new Event('team-bulls-runtime-state'));
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('pageshow'));
  });
  const both=[['student-a','resposta-student-a'],['student-b','resposta-student-b']];
  await expect.poll(()=>page.evaluate(()=>reportCalls)).toEqual(both);
  await page.evaluate(async()=>{
    releaseReport['student-a']();
    await firstDelivery;
    const queue=TeamBullsReportOutbox;
    const active=queue.drain();
    releaseReport['student-b']();
    await active;
  });
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
  const state=await page.evaluate(async()=>{
    setReportOnline(false);
    setReportUser('student-a');
    const [row]=await TeamBullsReportOutbox.list();
    const saved=await TeamBullsWorkflowStorage.get(row);
    return {answers:saved.payload.answers,calls:reportCalls};
  });
  expect(state).toEqual({answers:['resposta-student-a'],calls:both});
});

test('retomada simultânea reaproveita o resumo e limpa o aviso antes de trocar de conta',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  const notice=page.locator('#student-report-outbox');
  await page.evaluate(async()=>{seedPhotos();await submitWeeklyCheckin();});
  await expect(notice).toContainText('1 relatório salvo');
  const state=await page.evaluate(async()=>{
    const storage=window.TeamBullsWorkflowStorage;
    window.deliveryReads=0;
    window.TeamBullsWorkflowStorage={...storage,listWithStatus:async kind=>{
      if(kind==='delivery')window.deliveryReads++;
      return storage.listWithStatus(kind);
    }};
    setReportUser('student-b');
    TeamBullsReportOutbox.wake();
    const host=document.getElementById('student-report-outbox');
    const cleared=host.hidden&&!host.querySelector('p').textContent;
    setReportUser('student-a');
    setReportOnline(true);
    for(const name of ['pageshow','team-bulls-runtime-state','team-bulls-intelligence-ready','team-bulls-student-runtime-ready']){
      window.dispatchEvent(new Event(name));
    }
    document.dispatchEvent(new Event('visibilitychange'));
    await TeamBullsReportOutbox.drain();
    return {cleared};
  });
  expect(state.cleared).toBe(true);
  await expect(notice).toBeHidden();
  await expect(page.locator('#weekly-checkin-send-status')).toContainText('6 fotos gravadas');
  expect(commits).toHaveLength(1);
  expect(await page.evaluate(()=>deliveryReads)).toBeLessThanOrEqual(3);
  expect(await pendingCopy(page)).toBeNull();
});

test('banco fechado na suspensão reabre sem perder a fila e leitura indisponível não vira fila vazia',async({page})=>{
  const commits=await fixture(page);
  await page.evaluate(async()=>{
    seedPhotos();await submitWeeklyCheckin();
    (await TeamBullsWorkflowStorage.ready()).close();
  });
  const copy=await pendingCopy(page);
  expect(copy.photos).toHaveLength(6);
  await page.evaluate(()=>{
    const store=window.TeamBullsWorkflowStorage;
    window.TeamBullsWorkflowStorage={...store,listWithStatus:async()=>({available:false,rows:[]})};
    TeamBullsReportOutbox.wake();
  });
  await expect(page.locator('#student-report-outbox')).toContainText('não foi possível conferir toda a fila');
  await page.reload();
  expect(await pendingCopy(page)).toEqual(copy);
  expect(commits).toHaveLength(0);
});

test('sem espaço para fotos a primeira gravação protege o texto e a retomada aceita as seis fotos',async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  const saved=await page.evaluate(async()=>{
    const original=IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction=function(names,mode,...other){
      if(this.name==='team-bulls-workflow-v1'&&mode==='readwrite')throw new DOMException('Sem espaço','QuotaExceededError');
      return original.call(this,names,mode,...other);
    };
    try{
      seedPhotos();
      await submitWeeklyCheckin();
      const name=Object.keys(localStorage).find(key=>key.startsWith('team_bulls_workflow_v1_'));
      const row=JSON.parse(localStorage.getItem(name));
      return {status:row.status,media:row.mediaRequired,photos:row.files.length,answers:row.payload.answers,first:row.payload.firstAttemptAtMs};
    }finally{IDBDatabase.prototype.transaction=original;}
  });
  expect(saved).toEqual({status:'report-incomplete',media:true,photos:0,answers:['Resposta semanal','73.4'],first:expect.any(Number)});
  await expect(page.locator('#weekly-checkin-send-status')).toContainText('Não foi possível guardar todo o relatório');
  await page.reload();
  await expect(page.locator('#student-report-outbox')).toContainText('cópia completa das fotos');
  expect(await pendingCopy(page)).toMatchObject({status:'report-incomplete',answers:saved.answers,photos:[]});
  await page.evaluate(async()=>{
    setReportOnline(true);
    await TeamBullsReportOutbox.drain();
    setReportOnline(false);
    advanceReportTime();
    seedPhotos();
    await submitWeeklyCheckin();
  });
  expect(commits).toHaveLength(0);
  expect(await pendingCopy(page)).toMatchObject({status:'report-queued',answers:saved.answers,photos:['photo-a','photo-b','photo-c','photo-d','photo-e','photo-f']});
  await page.evaluate(()=>setReportOnline(true));
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
  expect(commits).toHaveLength(1);
  expect(commits[0]).toHaveLength(7);
  expect(Number(commits[0].at(-1).update.fields.firstAttemptAtMs.integerValue)).toBe(saved.first);
});

test('cópias textuais de versões anteriores voltam como incompletas e não bloqueiam o envio com fotos',async({page})=>{
  const commits=await fixture(page);
  const first=await page.evaluate(()=>{
    const startedAt=Date.now()-120000;
    for(const status of ['report-queued','report-blocked']){
      const id='w:'+status,key=JSON.stringify(['student-a','delivery','student-a',id]);
      const row={key,id,owner:'student-a',subject:'student-a',kind:'delivery',source:'report-outbox',reportKind:'w',
        reportId:status,status,reason:status==='report-blocked'?'files':'',updatedAt:startedAt,
        payload:{answers:['Resposta anterior'],startedAt},files:[],mediaRequired:true};
      localStorage.setItem('team_bulls_workflow_v1_'+encodeURIComponent(key),JSON.stringify(row));
    }
    return startedAt;
  });
  await page.reload();
  const restored=await page.evaluate(async()=>{
    const rows=await TeamBullsReportOutbox.list();
    seedPhotos();
    const results=[];
    for(const row of rows){
      const copy=await TeamBullsWorkflowStorage.get(row);
      const status=await TeamBullsReportOutbox.enqueue('student-a','w',row.reportId,{answers:copy.payload.answers,firstAttemptAtMs:Date.now()},WEEKLY_CHECKIN_FILES);
      const full=await TeamBullsWorkflowStorage.get(row);
      results.push([row.status,copy.status,status,full.payload.firstAttemptAtMs,full.files.length,full.payload.answers]);
    }
    return results;
  });
  expect(restored).toEqual(Array(2).fill(['report-incomplete','report-incomplete','queued',first,6,['Resposta anterior']]));
  expect(commits).toHaveLength(0);
});

test('uma falha de remoção mantém a entrega completa até o banco confirmar a limpeza',async({page})=>{
  await fixture(page);
  const removed=await page.evaluate(async()=>{
    seedPhotos();
    await submitWeeklyCheckin();
    const [row]=await TeamBullsReportOutbox.list();
    const original=IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction=function(names,mode,...other){
      if(this.name==='team-bulls-workflow-v1'&&mode==='readwrite')throw new DOMException('Banco suspenso','AbortError');
      return original.call(this,names,mode,...other);
    };
    try{return await TeamBullsWorkflowStorage.remove(row);}
    finally{IDBDatabase.prototype.transaction=original;}
  });
  expect(removed).toBe(false);
  await page.reload();
  expect((await pendingCopy(page)).photos).toHaveLength(6);
  expect(await page.evaluate(async()=>TeamBullsWorkflowStorage.remove((await TeamBullsReportOutbox.list())[0]))).toBe(true);
  expect(await pendingCopy(page)).toBeNull();
});

test('confirmação ou bloqueio atrasado preserva a nova versão das seis fotos do mesmo pedido',async({page})=>{
  const commits=await fixture(page);
  for(const outcome of ['confirmed','blocked']){
    const result=await page.evaluate(async outcome=>{
      const storage=TeamBullsWorkflowStorage,queue=TeamBullsReportOutbox;
      seedPhotos();
      await submitWeeklyCheckin();
      const [record]=await queue.list();
      const previous=await storage.get(record);
      let calls=0;
      queue.connect({active:()=>true,send:async job=>{
        calls++;
        // Simula uma regravação em outra aba com a mesma hora e respostas.
        const clock=Date.now;
        Date.now=()=>previous.updatedAt;
        try{
          const files=job.files.slice();
          files[4]={...files[4],blob:new Blob(['corrigida-'+outcome],{type:'image/jpeg'})};
          const saved=await storage.put(record,{...job,files});
          if(!saved.ok||!saved.media)throw new Error('Não salvou a nova versão');
        }finally{Date.now=clock;}
        return outcome==='confirmed'?'confirmed':{state:'blocked',reason:'duplicate'};
      }});
      setReportOnline(true);
      const delivered=await queue.drain();
      setReportOnline(false);
      return {calls,delivered};
    },outcome);
    expect(result).toEqual({calls:1,delivered:false});
    await page.reload();
    expect(await pendingCopy(page)).toMatchObject({status:'report-queued',answers:['Resposta semanal','73.4'],
      photos:['photo-a','photo-b','photo-c','photo-d','corrigida-'+outcome,'photo-f']});
    await page.evaluate(async()=>TeamBullsWorkflowStorage.remove((await TeamBullsReportOutbox.list())[0]));
  }
  expect(commits).toHaveLength(0);
});

for(const kind of ['w','q'])test('comprovante antigo não apaga a revisão mais recente ao reabrir '+(kind==='w'?'a semana com seis fotos':'um relatório escrito'),async({page})=>{
  const commits=await fixture(page,{alreadyReceived:true});
  const pending=await page.evaluate(async kind=>{
    const storage=TeamBullsWorkflowStorage,queue=TeamBullsReportOutbox;
    if(kind==='w'){seedPhotos();await submitWeeklyCheckin();}
    else await submitQuestionnaireAnswers();
    // A nuvem aceitou a primeira cópia, mas a conexão caiu antes da confirmação.
    const original=window.fetch;
    window.fetch=async(url,options)=>{
      const response=await original(url,options);
      if(url.endsWith(':commit'))setReportOnline(false);
      return response;
    };
    setReportOnline(true);
    await queue.drain();
    const [row]=await queue.list(),job=await storage.get(row);
    const [receipt]=await storage.list('receipt');
    // Outra aba corrigiu o mesmo pedido, conservando a hora da tentativa.
    if(kind==='w')job.files[4].blob=new Blob(['foto-corrigida'],{type:'image/jpeg'});
    else{
      job.payload.answers=['Resposta corrigida'];
      // Também deve funcionar com comprovantes de versões antigas, sem revisão.
      const previous=await storage.get(receipt);
      delete previous.deliveryRevision;
      await storage.put(receipt,previous);
    }
    const saved=await storage.put(row,job);
    return {pending:receipt.status,saved:saved.ok&&saved.media};
  },kind);
  expect(pending).toEqual({pending:'pending',saved:true});
  await page.reload();
  await page.evaluate(async()=>{setReportOnline(true);await TeamBullsReportOutbox.drain();});
  expect(await pendingCopy(page)).toEqual({
    status:'report-blocked',reason:'duplicate',
    answers:kind==='w'?['Resposta semanal','73.4']:['Resposta corrigida'],
    photos:kind==='w'?['photo-a','photo-b','photo-c','photo-d','foto-corrigida','photo-f']:[]
  });
  expect(commits).toHaveLength(1);
  expect(await page.evaluate(()=>confirmedDrafts)).toEqual([]);
  await expect(page.locator(kind==='w'?'#weekly-checkin-send-status':'#questionnaire-send-status')).not.toContainText('confirmado');
});

test('transient local and incomplete network reads do not block the queued report',async({page})=>{
  const interruptedReads=[true,true];
  const commits=await fixture(page,{alreadyReceived:true,interruptedReads});
  await page.evaluate(()=>submitQuestionnaireAnswers());
  await page.evaluate(()=>{
    const storage=TeamBullsWorkflowStorage;
    let miss=true;
    window.TeamBullsWorkflowStorage={...storage,get:scope=>{
      if(miss&&scope.kind==='delivery'){miss=false;return Promise.resolve(null);}
      return storage.get(scope);
    }};
    setReportOnline(true);
  });
  await expect.poll(()=>interruptedReads.length,{timeout:8000}).toBe(0);
  expect(commits).toHaveLength(0);
  expect(await page.evaluate(async()=>TeamBullsReportOutbox.list().then(rows=>rows.map(row=>row.status)))).toEqual(['report-queued']);
  await expect.poll(()=>commits.length,{timeout:15000}).toBe(1);
  await expect.poll(()=>page.evaluate(async()=>(await TeamBullsReportOutbox.list()).length)).toBe(0);
});
