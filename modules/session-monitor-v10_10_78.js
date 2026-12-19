/* Session consistency. Firestore rules remain authoritative. Reuse the profile
   guard and the roster; watch at most one open student, never the whole list. */
(()=>{
  'use strict';
  if(window.TeamBullsSessionMonitor)return;
  const version='10.10.78-monitor1';
  const texts=Object.freeze({
    identity:'A conta autenticada mudou. A tela anterior foi protegida.',
    profile:'A função da conta diverge da sessão aberta.',
    assignment:'O vínculo com o treinador mudou. Confira sua sessão.',
    restricted:'Área de treinador bloqueada neste perfil.',
    plan:'Esta conta de aluno não pode alterar a prescrição.',
    link:'Este aluno não está vinculado à conta do treinador.',
    context:'O arquivo do aluno mudou. Abra o editor novamente.'
  });
  const privateScreen=/^screen-(?:trainer(?:-|$)|ts-|free-meal-catalog$)/;
  const privateModal=/^modal-(?:trainer(?:-|$)|feedback$|send-quest$|student-administration$|food-item$|food-misc$|exercise-group$|exercise-option-item$|free-meal-item$|instruction-folder$|instruction-item$|technique-editor$|supplement-catalog$|report-guide-manager$|bulk-prescription$)/;
  const planModal=/^modal-(?:diet|diet-variant|diet-support|meal|workout|day|exercise|prescription|cardio-item)$/;
  const scoped=id=>planModal.test(id)||['modal-feedback','modal-send-quest','modal-bulk-prescription'].includes(id);
  const byId=id=>document.getElementById(id);
  const active=()=>document.querySelector('.screen.active')?.id||'';
  const actor=()=>typeof CURRENT_USER!=='undefined'?CURRENT_USER:null;
  const target=()=>typeof VIEW_STUDENT!=='undefined'?VIEW_STUDENT:null;
  const authenticated=()=>typeof auth!=='undefined'?auth?.currentUser?.uid:'';
  const revision=()=>typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:0;
  const access=()=>typeof ACCESS_MODE==='string'?ACCESS_MODE:'';
  const cloud=()=>typeof MODE!=='undefined'&&MODE==='cloud';
  const trainer=()=>cloud()&&actor()?.role==='trainer'&&actor().uid&&authenticated()===actor().uid;
  const transition=()=>!!((typeof AUTH_EXPECTED_LOCAL_SIGNOUT!=='undefined'&&AUTH_EXPECTED_LOCAL_SIGNOUT)||
    (typeof AUTH_PROCESSING_UID!=='undefined'&&AUTH_PROCESSING_UID));
  const localPlan=()=>typeof MODE!=='undefined'&&MODE==='local'&&!actor()&&['local-inactive','local-guest'].includes(access());
  const publicPage=id=>id==='screen-auth'||id==='screen-loading';
  const getRow=id=>window.TeamBullsStudentAdministration?.getStudent?.(id);
  const foreign=(row,id,owner)=>!!row&&((row.uid&&row.uid!==id)||(row.role&&row.role!=='student')||
    (row.trainerId&&row.trainerId!==owner));
  const editorFor=new WeakMap();
  let watcher=null,requestNumber=0,checking=false,blocked='',noticeTimer;

  function mismatch(){
    const user=actor();
    if(!user)return '';
    if(!cloud())return user.role==='trainer'?'profile':'';
    if(!user.uid||authenticated()!==user.uid)return 'identity';
    if(!['student','trainer'].includes(user.role))return 'profile';
    if(access()&&access()!==(user.role==='trainer'?'trainer':'cloud-active'))return 'profile';
    const guard=typeof PROFILE_GUARD_STATE!=='undefined'?PROFILE_GUARD_STATE:null;
    if(!guard?.active)return '';
    if(guard.uid!==user.uid)return 'identity';
    const snap=guard.snapshot;
    // Pending writes and cache snapshots are not proof of a reassignment.
    if(!snap?.exists||snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)return '';
    const profile=snap.data();
    if(!profile||profile.role!==user.role)return 'profile';
    if(user.role==='student'&&String(profile.trainerId||'')!==String(user.trainerId||''))return 'assignment';
    return '';
  }
  function denied(id){
    if(privateScreen.test(id)||privateModal.test(id)){
      if(!trainer())return 'restricted';
    }
    if(planModal.test(id)&&!trainer()&&!localPlan())return 'plan';
    if(!trainer())return '';
    const student=target(),uid=student?.uid;
    if((scoped(id)||id==='screen-trainer-student'||id.startsWith('screen-ts-'))&&!uid)return 'context';
    if(!uid)return '';
    if((scoped(id)||privateScreen.test(id))&&(uid===actor().uid||foreign(student,uid,actor().uid)||foreign(getRow(uid),uid,actor().uid)))return 'link';
    if(/^modal-(?:diet|diet-variant|diet-support|meal)$/.test(id)){
      if(typeof DIET_CONTEXT!=='undefined'&&DIET_CONTEXT?.targetUid&&DIET_CONTEXT.targetUid!==uid)return 'context';
      if(id==='modal-meal'&&typeof MEAL_CTX!=='undefined'&&MEAL_CTX?.targetUid&&MEAL_CTX.targetUid!==uid)return 'context';
    }
    return '';
  }

  // History stores only a bounded set of incident codes and timestamps. Neither
  // the storage key nor its values include names, raw UIDs or submitted data.
  let owner='',storageKey='',history=[],pendingRead=null;
  const recent=entries=>entries.filter(x=>x&&Object.prototype.hasOwnProperty.call(texts,x.code)&&Number.isFinite(x.at)&&x.at<=Date.now()&&x.at>Date.now()-30*86400000)
    .map(({at,code})=>({at,code})).slice(0,12);
  function persist(){
    if(storageKey)try{localStorage.setItem(storageKey,JSON.stringify(history));}catch{}
  }
  function bindHistory(){
    const uid=actor()?.uid||'';
    if(owner===uid)return;
    if(owner){
      // Never carry a minimized editor or the previous roster across accounts.
      for(const node of document.querySelectorAll('.modal-backdrop.open'))node.classList.remove('open');
      byId('student-list')?.replaceChildren();
      byId('trainer-stats')?.replaceChildren();
    }
    owner=uid;storageKey='';history=[];pendingRead=null;
    document.querySelectorAll('[data-session-monitor]').forEach(node=>node.remove());
    byId('tb-session-notice')?.remove();
    if(!owner||!window.crypto?.subtle)return;
    const task=crypto.subtle.digest('SHA-256',new TextEncoder().encode('team-bulls/session/'+uid));
    pendingRead=task;
    task.then(bytes=>{
      if(task!==pendingRead||owner!==uid||actor()?.uid!==uid)return;
      storageKey='tb_session_events_'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
      let old=[];try{old=JSON.parse(localStorage.getItem(storageKey)||'[]');}catch{}
      history=recent(history.concat(Array.isArray(old)?old:[]));if(history.length||old?.length)persist();
      renderHistory();
    }).catch(()=>{});
  }
  function element(tag,text){
    const node=document.createElement(tag);if(text)node.textContent=text;return node;
  }
  function renderHistory(){
    if(!owner||owner!==actor()?.uid||blocked)return;
    const page=active();
    let container;
    if(page==='screen-trainer-sync-health'&&trainer())container=byId(page)?.querySelector('.sh-body');
    if(page==='screen-settings')container=byId(page)?.querySelector('.settings-grid');
    if(!container)return;
    let box=container.querySelector('[data-session-monitor]');
    if(!box){
      box=element('details');box.dataset.sessionMonitor='1';box.className='settings-card';
      box.append(element('summary'),element('p','Últimos 12 alertas desta conta neste aparelho, por até 30 dias.'),element('ul'));
      const before=container.querySelector('.sh-status');
      if(before)before.before(box);else container.append(box);
    }
    box.querySelector('summary').textContent='Sessão e permissões · '+(history.length?history.length+' alerta'+(history.length===1?'':'s'):'sem alertas locais');
    const list=box.querySelector('ul');list.replaceChildren();
    for(const row of history)list.append(element('li',new Date(row.at).toLocaleString('pt-BR')+' · '+texts[row.code]));
  }
  function notice(message){
    if(!document.body)return;
    let box=byId('tb-session-notice');
    if(!box){
      box=element('aside');box.id='tb-session-notice';box.setAttribute('role','alert');
      const close=element('button','Fechar');close.type='button';close.onclick=()=>box.remove();
      box.append(element('span'),close);document.body.append(box);
    }
    box.firstChild.textContent=message;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>box.remove(),8500);
  }
  function record(code){
    bindHistory();
    if(owner&&(history[0]?.code!==code||Date.now()-history[0].at>60000)){
      history=recent([{at:Date.now(),code},...history]);persist();renderHistory();
    }
    if(!blocked)notice(texts[code]);
  }

  function shield(code){
    if(code===blocked)return;
    blocked=code;
    if(!code){
      byId('tb-session-shield')?.remove();
      document.body.classList.remove('tb-session-protected');
      return;
    }
    if(!transition())record(code);
    document.body.classList.add('tb-session-protected');
    let box=byId('tb-session-shield');
    if(!box){
      box=element('aside');box.id='tb-session-shield';box.setAttribute('role','alertdialog');
      box.setAttribute('aria-modal','true');box.setAttribute('aria-label','Verificação da sessão');
      const panel=element('div'),retry=element('button','Verificar novamente'),refresh=element('button','Reabrir o app');
      retry.type=refresh.type='button';
      retry.onclick=()=>{
        if(check())notice('Sessão conferida.');
        else box.querySelector('small').textContent='A divergência continua. Confira a conexão e reabra o app.';
      };
      refresh.onclick=()=>{
        if(window.confirm('Reabrir o aplicativo? Alterações ainda não guardadas podem ser perdidas.'))window.location.reload();
      };
      panel.append(element('h2','Acesso em pausa'),element('p'),element('small'),retry,refresh);
      box.append(panel);document.body.append(box);retry.focus();
    }
    box.querySelector('p').textContent=texts[code];
  }
  function allow(id){
    if(typeof id!=='string'||publicPage(id))return true;
    const code=mismatch();
    if(code){
      if(!transition())shield(code);
      return false;
    }
    const violation=denied(id);
    if(violation){
      if(!transition()&&!publicPage(active()))record(violation);
      return false;
    }
    return true;
  }

  function stopWatching(){
    if(!watcher)return;
    const old=watcher;watcher=null;
    try{old.unsubscribe?.();}catch{}
  }
  function leaveStudent(){
    stopWatching();requestNumber++;
    document.querySelectorAll('.modal-backdrop.open').forEach(node=>node.classList.remove('open'));
    if(typeof goTrainer==='function')goTrainer();
    else if(typeof showScreen==='function'){if(typeof VIEW_STUDENT!=='undefined')VIEW_STUDENT=null;showScreen('screen-trainer');}
  }
  function watchStudent(){
    const uid=target()?.uid,staff=actor()?.uid,rev=revision();
    if(!trainer()||!uid||blocked||document.hidden||publicPage(active())){stopWatching();return;}
    if(watcher?.uid===uid&&watcher.staff===staff&&watcher.rev===rev)return;
    stopWatching();
    if(typeof db==='undefined'||!db?.collection)return;
    const holder={uid,staff,rev};watcher=holder;
    function revoked(){
      if(watcher!==holder||!trainer()||actor()?.uid!==staff||target()?.uid!==uid||revision()!==rev||transition())return;
      record('link');leaveStudent();
    }
    try{
      const ref=db.collection('users').doc(uid);
      holder.unsubscribe=ref.onSnapshot?.(snap=>{
        if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)return;
        const row=snap.exists&&snap.data();
        if(!row||row.role!=='student'||row.trainerId!==staff)revoked();
      },err=>{
        if(err?.code==='permission-denied')revoked();
        if(watcher===holder)watcher=null;
      });
    }catch{if(watcher===holder)watcher=null;}
  }
  function protectStudentEntry(){
    const base=window.viewStudent;
    if(typeof base!=='function'||base.__tbSessionMonitor)return;
    const secured=async function(uid,...args){
      const staff=actor()?.uid,rev=revision(),sequence=++requestNumber;
      if(!trainer()||mismatch()){
        if(!transition())record(mismatch()||'restricted');
        return false;
      }
      if(!uid||typeof uid!=='string'||uid===staff||uid.includes('/')){record('link');return false;}
      let row=getRow(uid);
      if(!row){
        // The calendar can open a file before the roster has populated. Only
        // that case needs a server read prior to navigation.
        const page=active(),nav=typeof NAVIGATION_SEQ==='number'?NAVIGATION_SEQ:null;
        const current=()=>sequence===requestNumber&&trainer()&&actor().uid===staff&&revision()===rev&&
          !mismatch()&&page===active()&&(nav===null||NAVIGATION_SEQ===nav);
        let timer;
        try{
          const snap=await Promise.race([
            db.collection('users').doc(uid).get({source:'server'}),
            new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),8500);})
          ]);
          if(!current())return false;
          if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)throw Error('unconfirmed');
          row=snap.exists?{...snap.data(),uid:snap.id}:null;
        }catch(error){
          if(current()){
            if(error?.code==='permission-denied')record('link');
            else notice('Não foi possível conferir o vínculo. Confira a conexão e tente novamente.');
          }
          return false;
        }finally{clearTimeout(timer);}
      }
      if(!row||row.uid!==uid||row.role!=='student'||row.trainerId!==staff){record('link');return false;}
      if(target()?.uid&&target().uid!==uid)window.TeamBullsWorkflowDrafts?.flush?.();
      const result=base.call(this,uid,...args);
      check();
      return result;
    };
    Object.assign(secured,base,{__tbSessionMonitor:true,__tbBase:base});
    window.viewStudent=secured;
  }

  function check(){
    if(checking||!document.body)return !blocked;
    checking=true;
    try{
      bindHistory();
      const id=active(),code=mismatch();
      if(publicPage(id)){
        stopWatching();shield('');
        if(!actor())for(const node of document.querySelectorAll('.modal-backdrop.open')){
          if(privateModal.test(node.id)||planModal.test(node.id))node.classList.remove('open');
        }
        return true;
      }
      if(transition()&&code){stopWatching();return false;}
      shield(code);
      if(code){stopWatching();return false;}
      let safe=true;
      const issue=id&&denied(id);
      if(issue){
        safe=false;
        if(!transition()&&actor())record(issue);
        if(trainer())leaveStudent();
        else if(typeof showScreen==='function')showScreen(actor()?.role==='student'||localPlan()?'screen-home':'screen-auth');
      }
      if(!trainer()&&!transition()&&document.body.classList.contains('trainer-desktop')){
        document.body.classList.remove('trainer-desktop');
        if(actor()&&!issue)record('restricted');
      }
      for(const node of document.querySelectorAll('.modal-backdrop.open')){
        const bound=editorFor.get(node);
        const problem=denied(node.id)||(bound&&bound!==target()?.uid?'context':'');
        if(problem){
          safe=false;node.classList.remove('open');editorFor.delete(node);
          if(!transition()&&actor())record(problem);
        }else if(scoped(node.id)&&trainer()&&target()?.uid)editorFor.set(node,target().uid);
      }
      watchStudent();
      renderHistory();
      return safe;
    }finally{checking=false;}
  }

  function intercept(event){
    const el=event.target;
    if(el?.closest?.('#tb-session-shield,#tb-session-notice'))return;
    const page=active();
    if(publicPage(page))return;
    const modal=el?.closest?.('.modal-backdrop');
    const source=el?.closest?.('.screen')?.id;
    if(!trainer()&&(privateScreen.test(source||'')||el?.closest?.('#trainer-desktop-nav'))){
      event.preventDefault();event.stopImmediatePropagation();
      if(!transition())record('restricted');
      return;
    }
    if(!blocked&&!mismatch()&&!denied(page)&&(!modal||(!denied(modal.id)&&(!editorFor.has(modal)||editorFor.get(modal)===target()?.uid))))return;
    event.preventDefault();event.stopImmediatePropagation();check();
  }
  function install(){
    protectStudentEntry();check();
  }
  function start(){
    const style=element('style');
    style.textContent=
      '[data-session-monitor]{display:block;margin:12px 0;padding:12px 14px;border:1px solid var(--border-l,#584343);border-radius:10px;color:var(--text);overflow-wrap:anywhere}'+
      '[data-session-monitor] summary{cursor:pointer;font:700 16px/1.4 "Barlow Condensed",sans-serif}'+
      '[data-session-monitor] ul{padding-left:1.15rem;font:500 14px/1.5 "Barlow",sans-serif}[data-session-monitor] li{margin-top:8px}'+
      '#tb-session-notice,#tb-session-shield{position:fixed;z-index:2147483647;display:flex;align-items:center;justify-content:center;font:500 16px/1.45 "Barlow",sans-serif;color:#fff;background:#171313}'+
      '#tb-session-notice{top:calc(12px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:min(92vw,480px);box-sizing:border-box;gap:10px;padding:11px 14px;border:1px solid #ed7285;border-radius:12px}'+
      '#tb-session-shield{inset:0;overflow:auto;padding:18px}#tb-session-shield div{max-width:400px;margin:auto}#tb-session-shield small{display:block;margin-bottom:12px}'+
      'body.tb-session-protected>:not(#tb-session-shield){visibility:hidden!important;pointer-events:none!important}'+
      '#tb-session-notice button,#tb-session-shield button{appearance:none;min-height:44px;background:#922034;border:1px solid #ed7285;color:#fff;border-radius:8px;padding:8px 14px;margin:5px 6px 5px 0;cursor:pointer;font:700 14px "Barlow",sans-serif}';
    document.head.append(style);
    // Observe class changes on screens and dialogs, not the content of every
    // list, form or image. The hooks in openModal/showScreen run before display.
    const classes=new MutationObserver(changes=>{
      for(const {target:node} of changes)if(!node.classList.contains('open'))editorFor.delete(node);
      check();
    });
    const observe=node=>{if(node.matches?.('.screen,.modal-backdrop'))classes.observe(node,{attributes:true,attributeFilter:['class']});};
    classes.observe(document.body,{attributes:true,attributeFilter:['class']});
    document.querySelectorAll('.screen,.modal-backdrop').forEach(observe);
    const roots=new MutationObserver(changes=>{
      let activeAdded=false;
      for(const change of changes)for(const node of change.addedNodes){
        observe(node);
        if(node.matches?.('.screen.active,.modal-backdrop.open'))activeAdded=true;
      }
      if(activeAdded)check();
    });
    for(const root of [document.body,byId('app')])if(root)roots.observe(root,{childList:true});
    for(const name of ['click','submit'])window.addEventListener(name,intercept,true);
    for(const name of ['team-bulls-runtime-state','team-bulls-intelligence-ready','team-bulls-runtime-ready','online','pageshow'])window.addEventListener(name,install);
    document.addEventListener('visibilitychange',()=>document.hidden?stopWatching():install());
    window.addEventListener('pagehide',stopWatching);
    install();
  }
  window.TeamBullsSessionMonitor=Object.freeze({version,check,allow});
  if(document.body)start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
