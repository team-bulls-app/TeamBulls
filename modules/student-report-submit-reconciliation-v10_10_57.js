/* Team Bulls v10.10.57 — envio canônico resiliente de relatórios sem depender da fila interna do Firestore Web SDK. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_STUDENT_REPORT_SUBMIT_RECONCILIATION_1010579__)return;
  window.__TEAM_BULLS_STUDENT_REPORT_SUBMIT_RECONCILIATION_1010579__=true;

  const VERSION='10.10.57-submitstate24';
  const READ_TIMEOUT=9000;
  const REST_GET_TIMEOUT=12000;
  const REST_COMMIT_TIMEOUT=35000;
  const REST_COMMIT_MAX_TIMEOUT=180000;
  const REST_UPLOAD_BYTES_PER_SECOND=24000;
  const UNCERTAIN_RETRY_DELAY=60000;
  const FIRESTORE_DATA_URL_MAX=620000;
  const MAX_COMMIT_BODY=7*1024*1024;
  const uncertain=new Map();
  let recoveredUser=null,recoveryFlight=null;
  let weeklyReceipt=null;
  let installedQuestionnaire=false;
  let installedWeekly=false;
  let installedPending=false;

  const student=()=>{try{return CURRENT_USER?.role==='student'&&MODE==='cloud'&&!!db&&!!auth?.currentUser;}catch(error){return false;}};
  const studentUid=()=>student()?String(CURRENT_USER?.uid||auth?.currentUser?.uid||''):'';
  const outbox=()=>window.TeamBullsReportOutbox;
  const captureUid=()=>{
    if(CURRENT_USER?.role!=='student'||(MODE!=='cloud'&&!(typeof ACCESS_MODE!=='undefined'&&ACCESS_MODE==='offline-registered')))return '';
    const uid=String(CURRENT_USER.uid||''),authUid=auth?.currentUser?.uid;
    return !authUid||authUid===uid?uid:'';
  };
  const stampMs=value=>{try{if(value?.toMillis)return value.toMillis();if(value?.toDate)return value.toDate().getTime();if(value?.seconds)return Number(value.seconds)*1000;return 0;}catch(error){return 0;}};
  const timeout=(task,ms,label,code='team-bulls/timeout')=>new Promise((resolve,reject)=>{
    let settled=false;
    const timer=setTimeout(()=>{if(settled)return;settled=true;const error=new Error('Tempo esgotado: '+label);error.code=code;reject(error);},Math.max(250,Number(ms)||8000));
    Promise.resolve(task).then(value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value);},error=>{if(settled)return;settled=true;clearTimeout(timer);reject(error);});
  });
  const notify=(message,isError=false)=>{try{if(typeof showToast==='function')showToast(message,!!isError);else console[isError?'warn':'info']('[Team Bulls]',message);}catch(error){}};
  function recordReportError(error,stage,kind){
    const code=({401:'unauthenticated',403:'permission-denied',409:'conflict',429:'unavailable',503:'unavailable'})[error.status];
    const action=kind==='w'?'submitWeeklyCheckin':kind==='q'?'submitQuestionnaireAnswers':undefined;
    window.TeamBullsWorkflowSync?.recordError?.(code?{code}:error,stage,false,action);
  }
  function reportStatus(kind,message,stage='',error=null){
    const panel=document.getElementById(kind==='q'?'questionnaire-send-status':'weekly-checkin-send-status');
    const line=panel?.querySelector?.('[data-report-send-message]');
    if(line&&!panel.closest('.modal-backdrop')?.classList.contains('open'))return;
    if(error)recordReportError(error,stage,kind);
    if(!line){if(message)notify(message,!!error);return;}
    panel.hidden=!message;
    panel.classList.toggle('has-error',!!error);
    line.textContent=message;
    const copy=panel.querySelector('[data-report-copy-diagnostic]');
    const diagnostic=window.TeamBullsWorkflowSync?.copyDiagnostic;
    copy.hidden=!error||!diagnostic;
    copy.onclick=diagnostic?()=>void diagnostic():null;
  }

  const safeId=value=>{const raw=String(value||'');if(!raw||raw.length>190||raw.includes('/'))throw Object.assign(new Error('Identificador de relatório inválido.'),{code:'team-bulls/invalid-report-id'});return raw;};
  const projectId=()=>{try{return String(CFG?.firebase?.projectId||'').trim();}catch(error){return'';}};
  const documentName=(collection,id)=>`projects/${projectId()}/databases/(default)/documents/${collection}/${safeId(id)}`;
  const documentUrl=(collection,id)=>`https://firestore.googleapis.com/v1/${documentName(collection,id).split('/').map((part,index)=>index<5?part:encodeURIComponent(part)).join('/')}`;
  const commitUrl=()=>`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId())}/databases/(default)/documents:commit`;

  function restValue(value){
    if(value===null)return{nullValue:null};
    // A consulta semanal pelo SDK devolve Timestamp em vez do timestampValue REST.
    if(typeof value?.toDate==='function')return{timestampValue:value.toDate().toISOString()};
    if(Array.isArray(value))return{arrayValue:{values:value.map(restValue)}};
    if(typeof value==='string')return{stringValue:value};
    if(typeof value==='boolean')return{booleanValue:value};
    if(typeof value==='number'){
      if(!Number.isFinite(value))throw Object.assign(new Error('Valor numérico inválido no relatório.'),{code:'team-bulls/invalid-number'});
      return Number.isInteger(value)?{integerValue:String(value)}:{doubleValue:value};
    }
    if(value&&typeof value==='object'){
      const fields={};for(const [key,item] of Object.entries(value)){if(item!==undefined)fields[key]=restValue(item);}return{mapValue:{fields}};
    }
    throw Object.assign(new Error('Tipo de dado não suportado no relatório.'),{code:'team-bulls/invalid-field'});
  }
  function restFields(data){const fields={};for(const [key,value] of Object.entries(data||{})){if(value!==undefined)fields[key]=restValue(value);}return fields;}
  // Horário informado pelo aparelho no toque em Enviar. O servidor continua
  // sendo a única origem de createdAt/answeredAt e do início do próximo ciclo.
  function attemptFields(value){
    return Number.isSafeInteger(value)&&value>=Date.UTC(2020,0,1)&&value<Date.UTC(2100,0,1)&&value<=Date.now()
      ?{firstAttemptAtMs:value}:{};
  }
  const serverTime=fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'});
  const createWrite=(collection,id,data,timestampField='createdAt')=>({
    update:{name:documentName(collection,id),fields:restFields(data)},
    currentDocument:{exists:false},
    updateTransforms:timestampField?[serverTime(timestampField)]:[]
  });
  const patchWrite=(collection,id,data,mask,timestampField='')=>({
    update:{name:documentName(collection,id),fields:restFields(data)},
    updateMask:{fieldPaths:Array.from(mask||Object.keys(data||{}))},
    currentDocument:{exists:true},
    updateTransforms:timestampField?[serverTime(timestampField)]:[]
  });

  const verificationReason=error=>error?.code==='team-bulls/app-check-denied'?'app-check-denied':
    error?.code==='team-bulls/app-check-unavailable'?'app-check-unavailable':'';
  const verificationNotice=error=>verificationReason(error)==='app-check-denied'
    ?'A verificação de segurança foi recusada. Se o problema continuar, copie o diagnóstico para o suporte.'
    :'A verificação de segurança está indisponível. Aguarde alguns instantes e tente novamente.';

  async function authHeaders(){
    const user=auth?.currentUser;if(!user)throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'),{code:'team-bulls/no-user'});
    const scope=reportScope();
    assertReportScope(scope);
    const idToken=await timeout(user.getIdToken(),8000,'validar sessão','team-bulls/auth-token-timeout');
    assertReportScope(scope);
    const headers={'Content-Type':'application/json','Authorization':'Bearer '+idToken};
    let appCheckRequired=false;try{appCheckRequired=!!String(CFG?.appCheckSiteKey||'').trim();}catch(error){}
    if(appCheckRequired){
      try{
        const appCheck=window.TeamBullsAppCheck||
          (typeof firebase!=='undefined'&&typeof firebase.appCheck==='function'?firebase.appCheck():null);
        if(!appCheck?.getToken)throw new Error('App Check ainda não está pronto.');
        const tokenResult=await timeout(appCheck.getToken(false),7000,'validar App Check','team-bulls/app-check-timeout');
        if(typeof tokenResult?.token!=='string'||!tokenResult.token.trim())throw new Error('Token App Check ausente.');
        headers['X-Firebase-AppCheck']=tokenResult.token;
      }catch(error){
        assertReportScope(scope);
        // O diagnóstico recebe somente o tipo da falha, sem o conteúdo da resposta do provedor.
        const reason=verificationReason(error)||'app-check-unavailable';
        throw Object.assign(new Error(verificationNotice(error)),{code:'team-bulls/'+reason});
      }
      assertReportScope(scope);
    }
    return headers;
  }

  async function fetchJson(url,options={},timeoutMs=REST_GET_TIMEOUT,label='comunicação com Firestore'){
    const method=String(options.method||'GET').toUpperCase(),readOnly=method==='GET'||method==='POST'&&String(url).endsWith(':runQuery');
    const user=typeof auth==='undefined'?null:auth?.currentUser,started=Date.now();
    try{return await fetchJsonOnce(url,options,timeoutMs,label);}
    catch(error){
      const transient=[408,500,502,503,504].includes(error?.status)||['team-bulls/rest-network','team-bulls/rest-timeout','team-bulls/rest-response-unavailable'].includes(error?.code);
      // Retry one failed-fast read, never a commit, permission denial or a long timeout.
      if(!readOnly||!transient||Date.now()-started>1500||navigator.onLine===false||!user||auth?.currentUser!==user)throw error;
      return fetchJsonOnce(url,options,timeoutMs,label);
    }
  }
  const incompleteResponse=message=>Object.assign(new Error(message),{code:'team-bulls/rest-response-unavailable',definite:false});

  async function fetchJsonOnce(url,options={},timeoutMs=REST_GET_TIMEOUT,label='comunicação com Firestore'){
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      const response=await fetch(url,{...options,signal:controller.signal,cache:'no-store'});
      let body=null;
      try{body=await response.json();}catch(error){if(response.ok)throw error;}
      if(!response.ok){
        const message=String(body?.error?.message||`HTTP ${response.status}`);
        const failure=new Error(message);failure.code='firestore-rest/'+response.status;failure.status=response.status;failure.definite=true;failure.payload=body;throw failure;
      }
      if(!body||typeof body!=='object')throw incompleteResponse('Resposta incompleta: '+label);
      return body;
    }catch(error){
      if(error?.status||error?.code==='team-bulls/rest-response-unavailable')throw error;
      const wrapped=new Error(error?.name==='AbortError'?'Tempo esgotado durante '+label:String(error?.message||error||label));
      wrapped.code=error?.name==='AbortError'?'team-bulls/rest-timeout':'team-bulls/rest-network';wrapped.status=0;wrapped.definite=false;wrapped.cause=error;throw wrapped;
    }finally{clearTimeout(timer);}
  }

  async function restGet(collection,id,headers=null){
    headers??=await authHeaders();
    try{
      const document=await fetchJson(documentUrl(collection,id),{method:'GET',headers},REST_GET_TIMEOUT,'consulta do relatório');
      if(!document.fields||typeof document.fields!=='object'||Array.isArray(document.fields))throw incompleteResponse('A consulta do relatório retornou dados incompletos.');
      return document;
    }
    catch(error){if(error?.status===404)return null;throw error;}
  }
  function decodeRestReportFields(fields){
    const decode=value=>{
      if(!value||'nullValue' in value)return null;
      if('integerValue' in value)return Number(value.integerValue);
      if('doubleValue' in value)return Number(value.doubleValue);
      if('timestampValue' in value){
        const millis=Date.parse(value.timestampValue);
        return {toMillis:()=>millis,toDate:()=>new Date(millis)};
      }
      if('arrayValue' in value)return (value.arrayValue.values||[]).map(decode);
      if('mapValue' in value)return decodeRestReportFields(value.mapValue.fields);
      return value.stringValue??value.booleanValue??null;
    };
    return Object.fromEntries(Object.entries(fields||{}).map(([key,value])=>[key,decode(value)]));
  }

  const queryUrl=()=>`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId())}/databases/(default)/documents:runQuery`;
  function reportQueryDocuments(rows,message){
    if(!Array.isArray(rows))throw incompleteResponse(message);
    const status=String(rows.find(row=>row?.error)?.error?.status||'');
    if(status==='PERMISSION_DENIED'||status==='UNAUTHENTICATED'){
      const unauthorized=status==='UNAUTHENTICATED';
      throw Object.assign(new Error(message),{status:unauthorized?401:403,code:unauthorized?'unauthenticated':'permission-denied'});
    }
    if(rows.some(row=>row?.error)||!rows.some(row=>row?.readTime||row?.document))throw incompleteResponse(message);
    return rows.filter(row=>row?.document).map(row=>row.document);
  }
  async function readOwnedWeeklyHistory(uid,headers){
    const body=JSON.stringify({structuredQuery:{
      from:[{collectionId:'weeklyCheckins'}],
      where:{fieldFilter:{field:{fieldPath:'studentId'},op:'EQUAL',value:{stringValue:uid}}}
    }});
    const rows=await fetchJson(queryUrl(),{method:'POST',headers,body},REST_GET_TIMEOUT,'confirmar histórico semanal');
    return reportQueryDocuments(rows,'O histórico semanal não foi confirmado pelo servidor.');
  }

  async function readWeeklyPeriod(uid,{weeklyOnly=false}={}){
    const user=auth?.currentUser;
    const assertOwner=()=>{
      if(!uid||studentUid()!==uid||user?.uid!==uid||auth?.currentUser!==user)
        throw new Error('A sessão do aluno mudou durante a confirmação.');
    };
    assertOwner();
    const headers=await authHeaders();
    assertOwner();
    const schedule=await restGet('checkinSchedules',uid,headers);
    assertOwner();
    if(!schedule)return{schedule:null,history:[]};
    const decodedSchedule=decodeRestReportFields(schedule.fields);
    const decodeRows=documents=>documents.map(document=>({
      ...decodeRestReportFields(document.fields),id:document.name.split('/').at(-1)
    }));
    if(weeklyOnly){
      const documents=await readOwnedWeeklyHistory(uid,headers);
      assertOwner();
      return {schedule:decodedSchedule,history:decodeRows(documents)};
    }
    const monthlyBody=JSON.stringify({structuredQuery:{from:[{collectionId:'questionnaires'}],
      where:{compositeFilter:{op:'AND',filters:[
        {fieldFilter:{field:{fieldPath:'studentId'},op:'EQUAL',value:{stringValue:uid}}},
        {fieldFilter:{field:{fieldPath:'reportType'},op:'EQUAL',value:{stringValue:'monthly'}}}
      ]}}}});
    const [rows,protocol,monthlyRows]=await Promise.all([
      readOwnedWeeklyHistory(uid,headers),
      restGet('protocolReviewSchedules',uid,headers),
      fetchJson(queryUrl(),{method:'POST',headers,body:monthlyBody},REST_GET_TIMEOUT,'confirmar histórico mensal')
    ]);
    assertOwner();
    return {schedule:decodedSchedule,history:decodeRows(rows),
      protocolSchedule:protocol?{...decodeRestReportFields(protocol.fields),studentId:uid}:null,
      monthlyReports:decodeRows(reportQueryDocuments(monthlyRows,'O histórico mensal não foi confirmado pelo servidor.'))};
  }

  async function restCommit(writes,label,scope){
    let headers;
    try{headers=await authHeaders();assertReportScope(scope);}
    catch(error){error.definite=true;throw error;}
    const payload=JSON.stringify({writes});
    if(payload.length>MAX_COMMIT_BODY)throw Object.assign(new Error('As fotos ainda estão grandes demais para um envio seguro. Selecione-as novamente para nova otimização.'),{code:'team-bulls/report-payload-too-large',definite:true});
    // A conexão móvel pode continuar saudável durante um upload longo de fotos.
    const transferMs=Math.ceil(payload.length*1000/REST_UPLOAD_BYTES_PER_SECOND);
    const timeoutMs=Math.min(REST_COMMIT_MAX_TIMEOUT,Math.max(REST_COMMIT_TIMEOUT,transferMs+12000));
    try{
      const result=await fetchJson(commitUrl(),{method:'POST',headers,body:payload},timeoutMs,label);
      if(result.writeResults?.length!==writes.length||!result.commitTime)throw Object.assign(new Error('Resposta de entrega incompleta.'),{definite:false});
      return result.writeResults.at(-1)?.transformResults?.[0]?.timestampValue||result.commitTime;
    }catch(error){
      if(error.status>=500||error.status===408||error.status===429)error.definite=false;
      throw error;
    }
  }
  const restAnswered=document=>document?.fields?.answered?.booleanValue===true;
  const reportMode=report=>typeof v109ReportMode==='function'?v109ReportMode(report):String(report.requestMode||'full');

  async function serverGet(reference,label){
    try{return await timeout(reference.get({source:'server'}),READ_TIMEOUT,label);}
    catch(error){return timeout(reference.get(),READ_TIMEOUT,label);}
  }

  async function pendingQuestionnaires(uid){
    if(!uid)return[];
    const snap=await serverGet(db.collection('questionnaires').where('studentId','==',uid),'confirmar pendências');
    let rows=(snap.docs||[]).map(doc=>({...doc.data(),id:doc.id}));
    if(rows.some(report=>report.reportType==='monthly')){await ensureReportCycleRuntime();rows=await window.TeamBullsMonthlyReports.pending(rows,uid);}
    return rows.filter(report=>report.answered!==true).sort((a,b)=>(stampMs(a.createdAt)-stampMs(b.createdAt))||String(a.id).localeCompare(String(b.id)));
  }
  function pendingLabel(count){return count===1?'1 atualização pendente':`${count} atualizações pendentes`;}
  function renderPendingBanner(pending){
    const banner=document.getElementById('quest-banner');if(!banner)return pending.length;
    const rows=Array.isArray(pending)?pending:[];
    if(!rows.length){banner.style.display='none';banner.dataset.qid='';banner.dataset.pendingCount='0';banner.querySelector('[data-tb-report-pending-count]')?.remove();return 0;}
    banner.dataset.qid=String(rows[0].id||'');banner.dataset.pendingCount=String(rows.length);banner.style.display='block';
    let note=banner.querySelector('[data-tb-report-pending-count]');if(!note){note=document.createElement('div');note.dataset.tbReportPendingCount='1';note.style.cssText='margin-top:6px;font-size:11px;opacity:.72;letter-spacing:.04em';banner.appendChild(note);}note.textContent=pendingLabel(rows.length);return rows.length;
  }

  async function reconcileQuestionnaires({submittedId='',announce=false,knownDelivered=false}={}){
    const scope=reportScope(),uid=scope.uid;if(!scope.current())return{confirmed:false,pending:[]};
    let confirmed=knownDelivered;
    if(submittedId&&!knownDelivered){
      try{confirmed=restAnswered(await restGet('questionnaires',submittedId));}
      catch(error){console.warn('[Team Bulls] confirmação REST do relatório ainda indisponível',error?.code||error?.message||error);}
    }
    let pending=[];try{pending=await pendingQuestionnaires(uid);if(!scope.current())return{confirmed:false,pending:[]};if(confirmed)pending=pending.filter(row=>row.id!==submittedId);renderPendingBanner(pending);}catch(error){console.warn('[Team Bulls] reconciliação de pendências indisponível',error?.code||error?.message||error);}
    if(announce&&submittedId){
      if(confirmed)notify(pending.length?`✓ Relatório confirmado. Ainda há ${pendingLabel(pending.length)} diferente(s).`:'✓ Relatório confirmado. Nenhuma atualização pendente.');
      else notify('O envio ainda não foi confirmado pelo servidor. O app não fará reenvio automático.',true);
    }
    return{confirmed,pending};
  }

  async function preparePhoto(file,{userId,extra}){
    const data={userId,date:typeof reportToday==='function'?reportToday():typeof today==='function'?today():new Date().toISOString().slice(0,10),pose:extra.pose,...extra};
    data.dataUrl=await compressImageFile(file,1280,.78,FIRESTORE_DATA_URL_MAX);
    return{data};
  }

  async function prepareReportPhoto(file,options,index){
    try{return await timeout(preparePhoto(file,options),25000,'preparar foto','team-bulls/report-photo-timeout');}
    catch(error){
      throw Object.assign(new Error('Não foi possível preparar a foto '+(index+1)+'. Troque apenas essa foto e tente enviar novamente.'),{
        code:error?.code||'team-bulls/report-photo',cause:error
      });
    }
  }

  async function yieldPhotoPreparation(background){
    if(!background)window.TeamBullsPhotoQuality?.releaseReportPreviews?.();
    await new Promise(resolve=>setTimeout(resolve,0));
  }

  function friendly(error){
    const code=String(error?.code||'');
    if(verificationReason(error))return verificationNotice(error);
    if(code==='team-bulls/offline')return 'Sem internet. As fotos e respostas continuam no formulário. Tente enviar quando a conexão voltar.';
    if(code==='team-bulls/auth-token-timeout'||code==='team-bulls/no-user')return 'Não foi possível validar sua sessão. Confira a conexão e tente novamente.';
    if(code==='team-bulls/rest-timeout'||code==='team-bulls/rest-network')return 'A conexão falhou antes do envio. As fotos e respostas continuam no formulário. Tente novamente.';
    if(error?.status===403)return 'O servidor recusou o envio deste relatório. Suas fotos e respostas continuam no formulário. Envie o diagnóstico ao suporte.';
    if(error?.status===401)return'Sua sessão expirou. Entre novamente antes de enviar o relatório.';
    if(code==='team-bulls/report-payload-too-large')return error.message;
    return String(error?.message||'Não foi possível enviar o relatório.').slice(0,260);
  }
  function hideSubmittedBanner(reportId){try{const banner=document.getElementById('quest-banner');if(banner&&String(banner.dataset.qid||'')===String(reportId)){banner.style.display='none';banner.dataset.qid='';}}catch(error){}}

  function sameRestValue(a,b){
    if(!a||!b)return false;
    if('integerValue' in a||'doubleValue' in a)return Number(a.integerValue??a.doubleValue)===Number(b.integerValue??b.doubleValue);
    if(a.arrayValue)return !!b.arrayValue&&(a.arrayValue.values||[]).length===(b.arrayValue.values||[]).length&&(a.arrayValue.values||[]).every((v,i)=>sameRestValue(v,b.arrayValue.values?.[i]));
    if(a.mapValue)return sameRestFields(a.mapValue.fields,b.mapValue?.fields);
    return JSON.stringify(a)===JSON.stringify(b);
  }
  function sameRestFields(expected,actual){
    return !!actual&&Object.entries(expected||{}).every(([key,value])=>sameRestValue(value,actual[key]));
  }
  function reportScope(uid=studentUid()){
    const user=auth?.currentUser,revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    return {uid,current:()=>!!uid&&studentUid()===uid&&auth?.currentUser===user&&user?.uid===uid&&(revision===null||revision===AUTH_STATE_REVISION)};
  }
  function assertReportScope(scope){
    if(!scope.current())throw Object.assign(new Error('A sessão do aluno mudou.'),{definite:true});
  }
  async function readWeeklyReceipt(id,scope,headers){
    const name=documentName('weeklyCheckins',id);
    assertReportScope(scope);
    try{
      // A consulta da agenda já lê o histórico pelo aluno. Busque o ID nesse
      // resultado, inclusive quando o documento da tentativa ainda não existe.
      const documents=await readOwnedWeeklyHistory(scope.uid,headers);
      assertReportScope(scope);
      return documents.find(document=>document.name===name)||null;
    }catch(error){
      if(![401,403].includes(error?.status))throw error;
      assertReportScope(scope);
      const query=db.collection('weeklyCheckins').where('studentId','==',scope.uid);
      const snapshot=await timeout(query.get({source:'server'}),READ_TIMEOUT,'consultar envio semanal');
      assertReportScope(scope);
      if(snapshot?.metadata?.fromCache!==false||snapshot.metadata.hasPendingWrites||!Array.isArray(snapshot.docs))throw error;
      const row=snapshot.docs.find(doc=>doc.id===id);
      return row?{name,fields:restFields(row.data())}:null;
    }
  }
  const sameQueuedRevision=(attempt,job)=>!!attempt.deliveryRevision&&attempt.deliveryRevision===job.deliveryRevision;
  async function confirmReportAttempt(attempt,queued){
    const {kind,id,writes,scope}=attempt;
    assertReportScope(scope);
    const headers=await authHeaders();
    assertReportScope(scope);
    const parent=kind==='q'?await restGet('questionnaires',id,headers):await readWeeklyReceipt(id,scope,headers);
    assertReportScope(scope);
    if(!parent)return 'absent';
    const expected=writes?.at(-1)?.update;
    const expectedName=expected?.name||documentName(kind==='q'?'questionnaires':'weeklyCheckins',id);
    if(parent.name!==expectedName||parent.fields?.studentId?.stringValue!==scope.uid)throw new Error('A entrega não pertence ao aluno atual.');
    if(kind==='q'&&!restAnswered(parent))return 'absent';
    // Um comprovante pendente pode ter sobrevivido à troca das respostas ou
    // de uma foto. A versão atual precisa passar pela comparação completa
    // de confirmExisting, inclusive quando o comprovante antigo não tem revisão.
    if(!queued&&outbox()?.list){
      const rows=await outbox().list(scope.uid);
      assertReportScope(scope);
      queued=rows.find(row=>row.id===kind+':'+id);
    }
    if(queued&&!sameQueuedRevision(attempt,queued))return 'compare-queued';
    if(!expected||!sameRestFields(expected.fields,parent.fields))return 'registered';
    attempt.confirmedAt=parent.fields?.[kind==='q'?'answeredAt':'createdAt']?.timestampValue;
    // Uma falha de leitura não confirma nem invalida o envio. A fila tenta de novo.
    for(const write of writes.slice(0,-1)){
      const photoId=write.update.name.split('/').at(-1);
      const doc=await restGet('progressPhotos',photoId,headers);
      assertReportScope(scope);
      if(doc?.name!==write.update.name||!sameRestFields(write.update.fields,doc.fields))return 'registered';
    }
    return 'confirmed';
  }
  function receiptScope(attempt){return{owner:attempt.scope.uid,kind:'receipt',subject:attempt.scope.uid,id:'report:'+attempt.kind+':'+attempt.id};}
  async function rememberAttempt(attempt,status='pending'){
    const detail=status==='pending'?{writes:attempt.writes,startedAt:attempt.startedAt,draftId:attempt.draftId,deliveryRevision:attempt.deliveryRevision}:{};
    try{return await window.TeamBullsWorkflowStorage?.put?.(receiptScope(attempt),{source:'report',reportKind:attempt.kind,recordId:attempt.id,status,until:attempt.until||Date.now()+UNCERTAIN_RETRY_DELAY,...detail});}catch{return null;}
  }
  async function recoverAttempts(){
    const scope=reportScope();if(!scope.current())return[];
    const records=await window.TeamBullsWorkflowStorage?.list?.('receipt')||[];
    if(!scope.current())return[];
    for(const metadata of records){
      if(metadata.source!=='report'||metadata.status!=='pending')continue;
      const record=await window.TeamBullsWorkflowStorage.get(metadata);if(!scope.current())return[];if(!record)continue;
      if(record.source!=='report'||record.status!=='pending'||record.owner!==scope.uid||!['w','q'].includes(record.reportKind)||!record.recordId)continue;
      const key=attemptKey(record.reportKind,record.recordId,scope.uid);
      if(!uncertain.has(key)){
        // Ao retomar uma entrega da fila, compare a revisão do rascunho.
        // A tela aberta agora pode conter respostas editadas depois do envio.
        const background=!!record.draftId&&Number.isFinite(record.startedAt);
        uncertain.set(key,{kind:record.reportKind,id:record.recordId,key,scope,background,deliveryRevision:record.deliveryRevision,
          writes:record.writes,startedAt:record.startedAt,draftId:record.draftId,until:record.until||Date.now()+UNCERTAIN_RETRY_DELAY,viewCurrent:()=>{const request=window.TeamBullsWeeklyReportIntegrity?.openedRequest?.();return request?.studentId===scope.uid&&weeklyCheckinDocId(scope.uid,request.documentKey||request.requestKey)===record.recordId;}});
      }
    }return records.filter(record=>record.source==='report').map(record=>({id:record.reportKind+':'+record.recordId,type:'report',label:record.reportKind==='w'?'Relatório semanal':'Relatório solicitado',status:record.status,date:new Date(record.updatedAt).toISOString().slice(0,10)}));
  }
  async function restorePendingReceipts(){
    const user=auth?.currentUser;
    const revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    if(!user||(recoveredUser?.user===user&&recoveredUser.revision===revision))return;
    if(recoveryFlight?.user===user&&recoveryFlight.revision===revision)return recoveryFlight.promise;
    const flight={user,revision,promise:null};
    flight.promise=recoverAttempts().then(()=>{if(auth?.currentUser===user)recoveredUser=flight;}).catch(()=>{}).finally(()=>{if(recoveryFlight===flight)recoveryFlight=null;});
    recoveryFlight=flight;
    return flight.promise;
  }
  async function retryReceipt(id){
    await recoverAttempts();const scope=reportScope();if(!scope.current())return false;
    const attempt=uncertain.get(attemptKey(String(id).split(':')[0],String(id).slice(2),scope.uid));
    return attempt?checkAttempt(attempt):false;
  }

  const attemptKey=(kind,id,uid)=>kind+':'+uid+':'+id;
  const questionnaireOpen=id=>typeof CUR_ANSWER_QUEST_ID!=='undefined'&&CUR_ANSWER_QUEST_ID===id;
  function attemptButton(attempt){
    if(!attempt.scope.current()||(attempt.kind==='q'?!questionnaireOpen(attempt.id):!attempt.viewCurrent?.()))return null;
    return document.getElementById(attempt.kind==='q'?'questionnaire-submit-button':'weekly-checkin-submit-button');
  }
  function showVerification(attempt){
    const button=attemptButton(attempt);
    if(button){
      if(!attempt.sendLabel&&button.textContent!=='VERIFICAR ENVIO')attempt.sendLabel=button.textContent;
      button.textContent='VERIFICAR ENVIO';
    }
  }
  function refreshWeeklyAfterDelivery(){
    return Promise.resolve().then(()=>loadWeeklyCheckinState(true)).then(()=>renderCalendar()).catch(()=>{});
  }
  function deliveryNotice(attempt,previous){
    const fields=attempt.writes?.at(-1)?.update?.fields;
    const answers=(fields?.answers?.arrayValue?.values||[]).filter(value=>value.stringValue?.trim()).length;
    const photos=new Set((fields?.photoIds?.arrayValue?.values||[]).map(value=>value.stringValue).filter(Boolean)).size;
    const time=typeof reportDeliveryTime==='function'?reportDeliveryTime(attempt.confirmedAt):'';
    const pieces=[previous?'✓ Envio anterior confirmado':'✓ Relatório confirmado',time];
    if(answers)pieces.push(answers===1?'1 resposta':answers+' respostas');
    if(photos)pieces.push(photos+' fotos gravadas');
    const first=Number(fields?.firstAttemptAtMs?.integerValue);
    const label=first<=Date.parse(attempt.confirmedAt)?outbox()?.attemptLabel?.(first):'';
    if(label)pieces.push(label);
    return pieces.filter(Boolean).join(' · ');
  }
  async function settleDelivery(attempt,outcome,{previous=false}={}){
    const {kind,id,scope}=attempt;
    if(!scope.current())return false;
    await rememberAttempt(attempt,'confirmed');
    if(!scope.current())return false;
    const activeForm=!attempt.background&&(kind==='q'?questionnaireOpen(id):attempt.viewCurrent?.());
    if(activeForm){
      if(outcome==='confirmed')await window.TeamBullsWorkflowDrafts?.confirmed?.(kind==='q'?'modal-answer-quest':'modal-weekly-checkin');
      if(!scope.current())return false;
      reportStatus(kind,'');
    }else if(outcome==='confirmed'&&attempt.draftId&&Number.isFinite(attempt.startedAt)&&
      (kind==='q'?id===attempt.draftId:weeklyCheckinDocId(scope.uid,attempt.draftId)===id)){
      // Um envio antigo não deve remover um rascunho editado depois de entrar na fila.
      try{await window.TeamBullsWorkflowDrafts?.confirmedReport?.(kind,attempt.draftId,scope.uid,attempt.startedAt);}
      catch{console.warn('[Team Bulls] O rascunho foi mantido após a entrega.');}
      if(!scope.current())return false;
    }
    const button=attemptButton(attempt);
    if(button&&attempt.sendLabel)button.textContent=attempt.sendLabel;
    if(kind==='q'){
      if(activeForm&&questionnaireOpen(id)){
        if(typeof resetQuestionnaireReportPhotos==='function')resetQuestionnaireReportPhotos();
        CURRENT_ANSWER_REPORT=null;CUR_ANSWER_QUEST_ID=null;
        if(typeof closeModal==='function')closeModal('modal-answer-quest');
      }
      hideSubmittedBanner(id);
      void reconcileQuestionnaires({submittedId:id,knownDelivered:true});
    }else{
      if(outcome==='confirmed')weeklyReceipt=Object.freeze({studentId:scope.uid,sourceId:id});
      if(activeForm&&attempt.viewCurrent?.()){
        if(typeof clearWeeklyCheckinPreviews==='function')clearWeeklyCheckinPreviews();
        WEEKLY_CHECKIN_FILES=Array(6).fill(null);
        if(typeof closeModal==='function')closeModal('modal-weekly-checkin');
      }
      void refreshWeeklyAfterDelivery();
    }
    const notice=deliveryNotice(attempt,previous);
    scope.deliveryNotice={id,kind,notice};
    notify(notice);
    return outcome==='confirmed';
  }
  function verificationMessage(result,error){
    if(result==='absent')return 'Aguarde a confirmação e toque em Verificar envio.';
    if(verificationReason(error))return verificationNotice(error);
    if(navigator.onLine===false)return 'Sem internet. Toque em Verificar envio quando a conexão voltar.';
    const code=String(error?.code||'');
    if(error?.status===401||code.includes('unauthenticated')||code==='team-bulls/no-user')
      return 'Sua sessão precisa ser validada. Entre novamente com a mesma conta e verifique o envio.';
    if(error?.status===403||code.includes('permission-denied'))
      return 'O servidor recusou a consulta deste envio. Copie o diagnóstico para o suporte.';
    return 'Não foi possível consultar a entrega agora. Tente verificar o envio novamente.';
  }
  async function checkAttempt(attempt,{quiet=false,openingForm=false,queued}={}){
    if(!attempt.scope.current())return false;
    if(attempt.flight)return attempt.flight;
    const task=(async()=>{
      let result='wait',verificationError=null;
      try{if(navigator.onLine!==false)result=await confirmReportAttempt(attempt,queued);}catch(error){verificationError=error;}
      attempt.lookupError=verificationError;
      if(!attempt.scope.current())return false;
      if(result==='compare-queued'){
        uncertain.delete(attempt.key);
        attempt.compareQueued=true;
        return false;
      }
      if(result==='registered'){
        // O ID também pode ter sido usado em outro aparelho. Não limpe o formulário
        // nem registre um comprovante para conteúdo que não foi conferido.
        uncertain.delete(attempt.key);
        attempt.conflict=true;
        await rememberAttempt(attempt,'report-blocked');
        if(!attempt.scope.current())return false;
        const button=attemptButton(attempt);
        if(button&&attempt.sendLabel)button.textContent=attempt.sendLabel;
        if(!quiet)reportStatus(attempt.kind,conflictMessage());
        return false;
      }
      if(result==='confirmed'){
        uncertain.delete(attempt.key);
        return settleDelivery(attempt,result,{previous:true});
      }
      if(result==='absent'&&Date.now()>=attempt.until){
        attempt.retryAvailable=true;
        uncertain.delete(attempt.key);
        await rememberAttempt(attempt,'retry-available');
        const button=attemptButton(attempt);
        if(button&&attempt.sendLabel)button.textContent=attempt.sendLabel;
        if(button)reportStatus(attempt.kind,'O relatório continua pendente. Toque em Enviar para tentar novamente.');
        else if(!quiet&&!openingForm)notify('O relatório continua pendente. Abra o formulário para tentar novamente.');
        return false;
      }
      showVerification(attempt);
      const message=verificationMessage(result,verificationError);
      if(attemptButton(attempt))reportStatus(attempt.kind,message,'report-confirmation',verificationError);
      else if(!quiet){
        if(verificationError)recordReportError(verificationError,'report-confirmation',attempt.kind);
        notify(message,true);
      }
      return false;
    })().finally(()=>{attempt.flight=null;});
    attempt.flight=task;
    return task;
  }
  async function reconcileWeeklyPending({openingForm=false,id=''}={}){
    const scope=reportScope();
    if(!scope.current())return false;
    await restorePendingReceipts();
    if(!scope.current())return false;
    for(const attempt of uncertain.values()){
      if(attempt.kind==='w'&&(!id||attempt.id===id)&&attempt.scope.uid===scope.uid&&attempt.scope.current()){
        const result=await checkAttempt(attempt,{openingForm});
        if(openingForm&&attempt.retryAvailable&&attempt.scope.current())continue;
        return result;
      }
    }
    return null;
  }
  async function deliver(attempt){
    attempt.deliveryRevision=attempt.scope.deliveryRevision;
    const saved=await rememberAttempt(attempt);
    if(attempt.background&&!saved?.ok)throw Object.assign(new Error('O aparelho não conseguiu guardar a confirmação local.'),{code:'team-bulls/receipt-unavailable'});
    try{
      attempt.confirmedAt=await restCommit(attempt.writes,attempt.kind==='q'?'enviar relatório':'enviar relatório semanal',attempt.scope);
    }catch(error){
      if(error?.definite!==false){await rememberAttempt(attempt,'retry-available');throw error;}
      if(!attempt.scope.current())throw error;
      attempt.until=Date.now()+UNCERTAIN_RETRY_DELAY;
      uncertain.set(attempt.key,attempt);
      showVerification(attempt);
      const confirmed=await checkAttempt(attempt,{quiet:attempt.background});
      if(attempt.conflict&&attempt.background)throw deliveryConflict();
      if(attempt.background&&verificationReason(attempt.lookupError))throw attempt.lookupError;
      return confirmed;
    }
    return settleDelivery(attempt,'confirmed');
  }
  async function saveToOutbox(kind,id,payload,files){
    const uid=captureUid();
    if(!uid||!outbox())return false;
    reportStatus(kind,'Guardando o relatório neste aparelho…');
    let status;
    try{status=await outbox().enqueue(uid,kind,id,{...payload,startedAt:Date.now()},files);}catch{}
    if(captureUid()!==uid)return false;
    if(status==='blocked'){
      reportStatus(kind,'A tentativa anterior continua salva. Veja o motivo do envio pendente na Central de sincronização.');
      return 'queued';
    }
    if(status!=='queued'&&status!=='already-queued'){
      reportStatus(kind,'Não foi possível guardar todo o relatório. Mantenha o formulário aberto e tente novamente.','report-local-save',{code:'team-bulls/report-local-save'});
      return false;
    }
    const message=status==='already-queued'?'Relatório salvo no aparelho. A tentativa anterior continua na fila de envio.':
      'Relatório salvo no aparelho. O envio será retomado automaticamente quando for possível.';
    reportStatus(kind,message);
    return 'queued';
  }

  async function robustQuestionnaireSubmit(){
    const firstAttemptAtMs=Date.now();
    const reportId=String(typeof CUR_ANSWER_QUEST_ID!=='undefined'?CUR_ANSWER_QUEST_ID||'':'');
    const report=typeof CURRENT_ANSWER_REPORT!=='undefined'?CURRENT_ANSWER_REPORT:null;
    const scope=reportScope(),uid=captureUid();if(!reportId||!report||!uid)return;
    if(scope.current())await restorePendingReceipts();
    if(captureUid()!==uid||!questionnaireOpen(reportId))return false;
    const key=attemptKey('q',reportId,uid),pending=uncertain.get(key);
    if(pending&&scope.current())return checkAttempt(pending);
    const mode=reportMode(report);
    const requiresAnswers=typeof v109ModeRequiresAnswers==='function'?v109ModeRequiresAnswers(mode):mode!=='photos';
    const requiresPhotos=typeof v109ModeRequiresPhotos==='function'?v109ModeRequiresPhotos(mode):mode!=='written';
    const areas=[...document.querySelectorAll('#quest-answer-form textarea')];
    const answers=requiresAnswers?areas.map(typeof studentReportAnswer==='function'?studentReportAnswer:area=>area.value.normalize('NFKC').trim()):[];
    if(requiresAnswers){const missing=answers.findIndex(answer=>!answer);if(missing>=0){alert('Responda todas as perguntas antes de enviar o relatório.');areas[missing]?.focus();return;}if(answers.length!==(report.questions||[]).length){alert('O relatório foi alterado. Feche e abra novamente antes de responder.');return;}}
    if(requiresPhotos&&(QUESTIONNAIRE_REPORT_FILES.length!==6||QUESTIONNAIRE_REPORT_FILES.some(file=>!(file instanceof File)))){alert('Envie obrigatoriamente as seis fotos: frente, costas, lado direito, lado esquerdo, frente contraída e costas contraída.');return;}

    const files=requiresPhotos?QUESTIONNAIRE_REPORT_FILES.slice():[];
    if(outbox()){
      if(report.studentId!==uid)return false;
      const {id,studentId,trainerId,questions,reportType,monthlyCycleKey,dueDate,requestMode,requiresPhotos:legacyPhotos}=report;
      const request={id:id||reportId,studentId,trainerId,questions,reportType,monthlyCycleKey,dueDate,requestMode,requiresPhotos:legacyPhotos};
      return saveToOutbox('q',reportId,{report:request,answers,requiresPhotos,firstAttemptAtMs},files);
    }
    return sendQuestionnaire({reportId,report,answers,requiresPhotos,files,firstAttemptAtMs},scope,false);
  }

  async function sendQuestionnaire({reportId,report,answers,requiresPhotos,files,startedAt,firstAttemptAtMs=startedAt},scope,background){
    const uid=scope.uid,key=attemptKey('q',reportId,uid);
    if(!scope.current()||(!background&&!beginAction('answer-questionnaire','modal-answer-quest')))return false;
    const current=()=>scope.current()&&(background||questionnaireOpen(reportId)&&files.every((file,index)=>QUESTIONNAIRE_REPORT_FILES[index]===file));
    const status=(message,stage,error)=>{if(!background&&current())reportStatus('q',message,stage,error);};
    let stage='report-request';
    status('Confirmando o relatório…');
    try{
      if(navigator.onLine===false)throw Object.assign(new Error('Sem conexão com a internet.'),{code:'team-bulls/offline',definite:true});
      const fresh=await restGet('questionnaires',reportId);
      assertReportScope(scope);
      if(!current())return false;
      if(!fresh)throw Object.assign(new Error('Este relatório não está mais disponível.'),{definite:true});
      const attempt={kind:'q',id:reportId,key,scope,background,startedAt,draftId:reportId,sendLabel:document.getElementById('questionnaire-submit-button')?.textContent};
      if(fresh.fields?.studentId?.stringValue===uid&&restAnswered(fresh))
        return await confirmExisting(attempt,fresh,{report,answers,requiresPhotos},files,current);
      if(!fresh.updateTime||!sameRestFields(restFields({studentId:uid,trainerId:report.trainerId,questions:report.questions}),fresh.fields))throw new Error('O relatório mudou. Feche e abra novamente antes de enviar.');
      if(background){
        const data=decodeRestReportFields(fresh.fields);
        if(reportMode(data)!==reportMode(report)||(data.reportType||'')!==(report.reportType||''))throw new Error('O tipo do relatório mudou.');
      }
      if(report.reportType==='monthly'){await ensureReportCycleRuntime();await window.TeamBullsMonthlyReports.assertAvailable(report);}

      const photoIds=[],writes=[];
      if(requiresPhotos){
        for(let index=0;index<6;index++){
          if(!current())throw new Error('As fotos ou o relatório mudaram durante o preparo. Toque em Enviar novamente.');
          stage='report-photo-'+(index+1);
          status('Preparando foto '+(index+1)+' de 6…');
          await yieldPhotoPreparation(background);
          const photoId=(reportId+'-r'+(index+1)).slice(0,190);photoIds.push(photoId);
          const prepared=await prepareReportPhoto(files[index],{userId:uid,extra:{reportId,questionnaireId:reportId,pose:CHECKIN_POSES[index]}},index);writes.push(createWrite('progressPhotos',photoId,prepared.data));
        }
      }
      if(!current())throw new Error('As fotos ou o relatório mudaram durante o preparo. Toque em Enviar novamente.');
      stage='report-period';
      status('Confirmando período do relatório…');
      if(report.reportType==='monthly')await window.TeamBullsMonthlyReports.assertAvailable(report);
      const response={answers,answered:true,photoIds,...attemptFields(firstAttemptAtMs)};
      writes.push(patchWrite('questionnaires',reportId,response,Object.keys(response),'answeredAt'));
      writes[writes.length-1].currentDocument={updateTime:fresh.updateTime};
      if(!current())throw new Error('As fotos ou o relatório mudaram. Toque em Enviar novamente.');
      stage='report-delivery';
      status('Enviando e aguardando confirmação…');
      return await deliver({...attempt,writes});
    }catch(error){
      if(background)throw error;
      console.warn('[Team Bulls] envio canônico do questionário falhou',error?.code||error?.message||error);
      if(scope.current()&&questionnaireOpen(reportId))reportStatus('q',friendly(error),stage,error);
      return false;
    }finally{if(!background)endAction('answer-questionnaire','modal-answer-quest');}
  }
  robustQuestionnaireSubmit.__tbRestCanonical101057=true;
  robustQuestionnaireSubmit.__tbQuestionnaireAttempt7=true;

  async function robustWeeklySubmit(){
    const firstAttemptAtMs=Date.now();
    const scope=reportScope(),uid=captureUid();
    if(!uid)return false;
    const integrity=window.TeamBullsWeeklyReportIntegrity;
    const request=outbox()?integrity?.openedRequest?.():integrity?.submissionRequest?.();
    if(scope.current()&&(!outbox()||request?.studentId===uid)){
      const id=request?.studentId===uid?weeklyCheckinDocId(uid,request.documentKey||request.requestKey):'';
      const pending=await reconcileWeeklyPending({id});if(pending!==null)return pending;
    }
    if(captureUid()!==uid)return false;
    if(!request||request.studentId!==uid||!request.pending){reportStatus('w','Abra o relatório atualizado antes de enviar.','report-period',new Error('Período indisponível'));return false;}
    const weight=Number(String(document.getElementById('weekly-checkin-weight')?.value||'').replace(',','.'));if(!Number.isFinite(weight)||weight<20||weight>500){alert('Informe um peso válido entre 20 e 500 kg.');return;}
    const areas=[...document.querySelectorAll('[data-weekly-question]')],answers=areas.map(typeof studentReportAnswer==='function'?studentReportAnswer:area=>area.value.normalize('NFKC').trim());if(answers.some(answer=>!answer)){alert('Responda todas as perguntas do relatório semanal.');return;}
    const selectedFiles=WEEKLY_CHECKIN_FILES,files=selectedFiles.slice();
    if(files.length!==6||files.some(file=>!(file instanceof File))){alert('Envie obrigatoriamente as seis fotos: frente, costas, lado direito, lado esquerdo, frente contraída e costas contraída.');return;}
    const checkinId=weeklyCheckinDocId(uid,request.documentKey||request.requestKey);
    const {questions,sectionAt}=buildWeeklyCheckinQuestions();
    if(answers.length!==questions.length){alert('As perguntas mudaram. Abra o relatório novamente.');return false;}
    if(outbox())return saveToOutbox('w',checkinId,{request,weight,answers,questions,sectionAt,firstAttemptAtMs},files);
    return sendWeekly({request,weight,answers,questions,sectionAt,files,selectedFiles,checkinId,firstAttemptAtMs},scope,false);
  }

  async function sendWeekly({request,weight,answers,questions,sectionAt,files,selectedFiles,checkinId,startedAt,firstAttemptAtMs=startedAt},scope,background){
    const uid=scope.uid;
    if(!scope.current()||(!background&&!beginAction('weekly-checkin-submit','modal-weekly-checkin')))return false;
    const current=()=>scope.current()&&(background||WEEKLY_CHECKIN_FILES===selectedFiles&&files.every((file,index)=>selectedFiles[index]===file));
    const status=(message,stage,error)=>{if(!background&&current())reportStatus('w',message,stage,error);};
    let stage='report-request';
    try{
      if(navigator.onLine===false)throw Object.assign(new Error('Sem conexão com a internet.'),{code:'team-bulls/offline',definite:true});
      /* Não faça GET de weeklyCheckins/{checkinId} antes do create. Quando o documento
         ainda não existe, as Rules de leitura não têm resource.data.studentId para
         provar a propriedade e o Firestore responde permission-denied. A precondição
         currentDocument.exists:false do commit já impede duplicação sem abrir regra. */
      const integrity=window.TeamBullsWeeklyReportIntegrity;
      if(background)await integrity.assertQueuedSubmission(request);
      const photoIds=[],writes=[];
      for(let index=0;index<6;index++){
        if(!current())throw new Error('As fotos ou o relatório mudaram durante o preparo. Toque em Enviar novamente.');
        stage='report-photo-'+(index+1);
        status('Preparando foto '+(index+1)+' de 6…');
        await yieldPhotoPreparation(background);
        const photoId=(checkinId+'-p'+(index+1)).slice(0,190);photoIds.push(photoId);
        const prepared=await prepareReportPhoto(files[index],{userId:uid,extra:{weight:Math.round(weight*10)/10,checkinId,pose:CHECKIN_POSES[index]}},index);writes.push(createWrite('progressPhotos',photoId,prepared.data));
      }
      const checkinData={studentId:uid,requestKey:request.requestKey,requestKind:request.kind,dueDate:request.dueDate,submittedDate:typeof reportToday==='function'?reportToday():typeof today==='function'?today():new Date().toISOString().slice(0,10),weight:Math.round(weight*10)/10,questions,sectionAt,answers,photoIds,...attemptFields(firstAttemptAtMs)};
      if(answers.length!==questions.length)throw Object.assign(new Error('As perguntas mudaram. Abra o relatório novamente.'),{definite:true});
      if(!current())throw new Error('As fotos ou o relatório mudaram durante o preparo. Toque em Enviar novamente.');
      stage='report-period';
      status('Confirmando período do relatório…');
      if(background)await integrity.assertQueuedSubmission(request);
      else await integrity?.assertSubmissionCurrent?.(request);
      if(!current())throw new Error('As fotos ou o relatório mudaram. Toque em Enviar novamente.');
      writes.push(createWrite('weeklyCheckins',checkinId,checkinData));
      stage='report-delivery';
      status('Enviando e aguardando confirmação…');
      return await deliver({kind:'w',id:checkinId,key:attemptKey('w',checkinId,uid),scope,writes,background,startedAt,draftId:request.documentKey||request.requestKey,
        viewCurrent:()=>typeof WEEKLY_CHECKIN_FILES!=='undefined'&&WEEKLY_CHECKIN_FILES===selectedFiles,
        sendLabel:document.getElementById('weekly-checkin-submit-button')?.textContent});
    }catch(error){
      if(background)throw error;
      console.warn('[Team Bulls] envio canônico do relatório semanal falhou',error?.code||error?.message||error);
      if(scope.current())reportStatus('w',friendly(error),stage,error);
      return false;
    }finally{if(!background)endAction('weekly-checkin-submit','modal-weekly-checkin');}
  }
  robustWeeklySubmit.__tbRestCanonical101057=true;
  robustWeeklySubmit.__tbWeeklyAttempt6=true;

  const conflictMessage=()=>outbox()?.failureText('duplicate')||'Existe outra entrega para este pedido. Confira as respostas e as fotos antes de fechar.';
  const deliveryConflict=()=>Object.assign(new Error(conflictMessage()),{code:'team-bulls/report-conflict'});
  // A fila pode ter sobrevivido à perda do comprovante local. Reconfira o conteúdo
  // já entregue sem efetuar nova gravação nem manter seis imagens decodificadas.
  async function confirmExisting(attempt,parent,payload,files,current){
    const {kind,id,scope}=attempt,weekly=kind==='w',uid=scope.uid;
    const collection=weekly?'weeklyCheckins':'questionnaires';
    const photoIds=Array.from({length:weekly||payload.requiresPhotos?6:0},(_,i)=>(id+(weekly?'-p':'-r')+(i+1)).slice(0,190));
    const expected=restFields({studentId:uid,answers:payload.answers,photoIds,...(weekly?{
      requestKey:payload.request.requestKey,requestKind:payload.request.kind,dueDate:payload.request.dueDate,
      weight:Math.round(Number(payload.weight)*10)/10,questions:payload.questions
    }:{trainerId:payload.report.trainerId,answered:true,questions:payload.report.questions})});
    if(parent?.name!==documentName(collection,id)||!sameRestFields(expected,parent.fields)||files.length!==photoIds.length)throw deliveryConflict();
    const headers=photoIds.length?await authHeaders():null;
    for(const [i,photoId] of photoIds.entries()){
      assertReportScope(scope);
      if(!current())return false;
      const extra=weekly?{checkinId:id}:{reportId:id,questionnaireId:id};
      const prepared=await prepareReportPhoto(files[i],{userId:uid,extra:{...extra,pose:CHECKIN_POSES[i]}},i);
      assertReportScope(scope);
      const row=await restGet('progressPhotos',photoId,headers);
      assertReportScope(scope);
      if(row?.name!==documentName('progressPhotos',photoId)||!sameRestFields(restFields({
        userId:uid,...extra,pose:CHECKIN_POSES[i],dataUrl:prepared.data.dataUrl
      }),row.fields))throw deliveryConflict();
    }
    if(!current())return false;
    attempt.confirmedAt=parent.fields[weekly?'createdAt':'answeredAt']?.timestampValue;
    if(parent.fields.firstAttemptAtMs?.integerValue)expected.firstAttemptAtMs=parent.fields.firstAttemptAtMs;
    attempt.writes=[{update:{fields:expected}}];
    return settleDelivery(attempt,'confirmed',{previous:true});
  }
  async function sendQueued(job){
    const scope=reportScope(),uid=scope.uid,{reportKind:kind,reportId:id,payload}=job;
    if(!scope.current()||uid!==job.owner||navigator.onLine===false)return 'retry';
    scope.deliveryRevision=job.deliveryRevision;
    const key=attemptKey(kind,id,uid);
    let stage='report-confirmation';
    const visible=()=>{
      const opened=window.TeamBullsWeeklyReportIntegrity?.openedRequest?.();
      return kind==='q'?questionnaireOpen(id):opened?.studentId===uid&&weeklyCheckinDocId(uid,opened.documentKey||opened.requestKey)===id;
    };
    const finish=(receipt=scope.deliveryNotice)=>{
      if(!scope.current())return 'retry';
      window.TeamBullsStudentTrainerActivityBridge?.indexReport?.(kind,id,uid);
      if(visible())reportStatus(kind,receipt?.id===id&&receipt.kind===kind?receipt.notice:'Relatório confirmado na sua conta.');
      return 'confirmed';
    };
    const hold=(reason,error)=>{
      const failure=error||{code:'team-bulls/weekly-'+reason};
      recordReportError(failure,stage,kind);
      if(visible())reportStatus(kind,outbox()?.failureText(reason)||'O relatório continua salvo neste aparelho.',stage,failure);
      return {state:'blocked',reason};
    };
    try{
      await restorePendingReceipts();
      assertReportScope(scope);
      const pending=uncertain.get(key);
      if(pending){
        pending.background=true;
        const result=await checkAttempt(pending,{quiet:true,queued:job});
        if(!scope.current())return 'retry';
        // Uma verificação já em curso pode ter começado para outra revisão.
        if(result===true&&sameQueuedRevision(pending,job))return finish(pending.scope.deliveryNotice);
        if(pending.conflict&&pending.writes?.length&&sameQueuedRevision(pending,job))return hold('duplicate');
        if(!result&&!pending.compareQueued&&!pending.conflict&&!pending.retryAvailable){
          if(verificationReason(pending.lookupError))throw pending.lookupError;
          if(pending.lookupError?.status===403||String(pending.lookupError?.code||'').includes('permission-denied'))return hold('permission',pending.lookupError);
          return 'retry';
        }
      }
      stage='report-local-save';
      if(!payload||!['q','w'].includes(kind)||!Array.isArray(job.files))return hold('files');
      const files=job.files.map(file=>file.blob instanceof Blob?new File([file.blob],file.name,{type:file.blob.type}):null);
      const requiredPhotos=kind==='w'||payload.requiresPhotos?6:0;
      if(files.length!==requiredPhotos||files.some(file=>!file))return hold('files');
      let result;
      if(kind==='w'){
        stage='report-period';
        const request=payload.request;
        if(request?.studentId!==uid||weeklyCheckinDocId(uid,request.documentKey||request.requestKey)!==id)return hold('period');
        stage='report-confirmation';
        const previous=await readWeeklyReceipt(id,scope,await authHeaders());
        if(previous?.fields?.studentId?.stringValue===uid){
          const attempt={kind,id,key,scope,background:true,startedAt:payload.startedAt,draftId:request.documentKey||request.requestKey};
          return await confirmExisting(attempt,previous,payload,files,scope.current)?finish():'retry';
        }
        stage='report-delivery';
        result=await sendWeekly({...payload,files,checkinId:id},scope,true);
      }else{
        stage='report-delivery';
        if(payload.report?.studentId!==uid||payload.report.id!==id)return hold('period');
        result=await sendQuestionnaire({...payload,files,reportId:id},scope,true);
      }
      return result===true||result==='confirmed'?finish():'retry';
    }catch(error){
      if(!scope.current())return 'retry';
      const code=String(error?.code||'');
      const reason=verificationReason(error);
      if(reason){
        if(uncertain.has(key))stage='report-confirmation';
        recordReportError(error,stage,kind);
        if(visible())reportStatus(kind,outbox().failureText(reason),stage,error);
        return {state:'retry',reason};
      }
      if(code==='team-bulls/report-conflict')return hold('duplicate',error);
      const transient=navigator.onLine===false||[0,401,408,409,429,500,502,503,504].includes(error?.status)
        ||/unavailable|aborted|unauthenticated|timeout|offline|network|connection|conexão/.test(code+' '+String(error?.message||'').toLowerCase());
      if(transient)return 'retry';
      if(code.startsWith('team-bulls/weekly-')){
        stage='report-period';
        if(code.endsWith('already-delivered'))return hold('duplicate',error);
        if(/schedule-(invalid|disabled)$/.test(code))return hold('schedule',error);
        return hold('period',error);
      }
      if(error?.status===403||code.includes('permission-denied'))return hold('permission',error);
      return hold('other',error);
    }
  }

  function hasSubmit(fn,target){
    const seen=new Set();
    while(typeof fn==='function'&&!seen.has(fn)){if(fn===target)return true;seen.add(fn);fn=fn.__tbBase;}
    return false;
  }
  function installPendingCheck(){
    try{if(typeof checkQuestionnaires!=='function')return false;if(checkQuestionnaires.__tbSubmitState1010579){installedPending=true;return true;}let base=checkQuestionnaires;while(base.__tbSubmitState101057&&base.__tbBase)base=base.__tbBase;const wrapped=async function(){if(!student())return base.apply(this,arguments);try{return(await reconcileQuestionnaires()).pending;}catch(error){return base.apply(this,arguments);}};wrapped.__tbSubmitState101057=true;wrapped.__tbSubmitState1010579=true;wrapped.__tbBase=base;checkQuestionnaires=wrapped;installedPending=true;return true;}catch(error){return false;}
  }
  function installQuestionnaireSubmit(){
    try{
      if(typeof submitQuestionnaireAnswers!=='function')return false;
      if(hasSubmit(submitQuestionnaireAnswers,robustQuestionnaireSubmit)){installedQuestionnaire=true;return true;}
      submitQuestionnaireAnswers=robustQuestionnaireSubmit;installedQuestionnaire=true;return true;
    }catch(error){return false;}
  }
  function installWeeklySubmit(){
    try{
      if(typeof submitWeeklyCheckin!=='function')return false;
      if(hasSubmit(submitWeeklyCheckin,robustWeeklySubmit)){installedWeekly=true;return true;}
      submitWeeklyCheckin=robustWeeklySubmit;installedWeekly=true;return true;
    }catch(error){return false;}
  }
  function reinstallActivityBridge(){try{window.TeamBullsStudentTrainerActivityBridge?.install?.();}catch(error){}}
  function install(){
    for(const [key,attempt] of uncertain)if(!attempt.scope.current())uncertain.delete(key);
    if(!student())return false;
    installPendingCheck();installQuestionnaireSubmit();installWeeklySubmit();
    window.TeamBullsWeeklyReportIntegrity?.install?.();
    reinstallActivityBridge();
    return installedPending&&installedQuestionnaire&&installedWeekly;
  }

  install();[120,500,1400].forEach(delay=>setTimeout(install,delay));
  window.addEventListener('team-bulls-runtime-ready',install);
  window.addEventListener('team-bulls-runtime-state',install);
  window.addEventListener('team-bulls-student-runtime-ready',install);
  function resumeConfirmations(){
    if(!student()||typeof navigator==='undefined'||navigator.onLine===false)return;
    for(const attempt of uncertain.values()){
      if(attempt.scope.current())void checkAttempt(attempt,{quiet:true}).catch(()=>{});
    }
  }
  window.addEventListener('pageshow',()=>{if(student()){install();resumeConfirmations();reconcileQuestionnaires().catch(()=>{});}},{passive:true});
  window.addEventListener('online',resumeConfirmations);
  if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',()=>{
    if(document.visibilityState==='visible')resumeConfirmations();
  });

  window.TeamBullsStudentReportSubmitReconciliation=Object.freeze({version:VERSION,install,reportStatus,syncItems:recoverAttempts,retry:retryReceipt,reconcile:reconcileQuestionnaires,reconcileWeeklyPending,readWeeklyPeriod,weeklyReceipt:()=>weeklyReceipt,state:()=>({pending:installedPending,questionnaire:installedQuestionnaire,weekly:installedWeekly,uncertain:uncertain.size,transport:'firestore-rest-commit'})});
  outbox()?.connect({active:()=>reportScope().current()&&!!window.TeamBullsWeeklyReportIntegrity?.assertQueuedSubmission,send:sendQueued});
})();
