/* Team Bulls v10.10.9 — interação unificada: rolagem, retrato e puxar para atualizar. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_SCREEN_REFRESH_V1__)return;
  window.__TEAM_BULLS_SCREEN_REFRESH_V1__=true;
  const legacyInteractionBlocked=window.__TEAM_BULLS_INTERACTION_V10101__;
  window.__TEAM_BULLS_INTERACTION_V10101__=true;

  const APP_SELECTOR='#app';
  const MOBILE_MEDIA='(max-width: 899px), (pointer: coarse)';
  const PULL_THRESHOLD=78;
  const PULL_MAX=126;
  let cachedScroller=null;
  let portraitRetryAt=0;
  let orientationFrame=0;

  function appScroller(){
    if(cachedScroller?.isConnected)return cachedScroller;
    cachedScroller=document.querySelector(APP_SELECTOR);
    return cachedScroller;
  }
  function isMobileLike(){return window.matchMedia?.(MOBILE_MEDIA)?.matches??window.innerWidth<900;}
  function isEditable(element){
    if(!element||element.disabled||element.readOnly)return false;
    if(element.matches?.('textarea,[contenteditable="true"]'))return true;
    if(!element.matches?.('input'))return false;
    return !['button','checkbox','color','file','hidden','image','radio','range','reset','submit'].includes(String(element.type||'text').toLowerCase());
  }
  function normalizedQuarterTurn(value){
    const number=Number(value);if(!Number.isFinite(number))return null;
    const angle=((number%360)+360)%360;return angle===90||angle===270;
  }
  function isPhysicalLandscape(){
    const orientation=window.screen?.orientation;
    const type=String(orientation?.type||'').toLowerCase();
    if(type.startsWith('landscape'))return true;
    if(type.startsWith('portrait'))return false;
    const modernAngle=normalizedQuarterTurn(orientation?.angle);
    if(modernAngle!==null)return modernAngle;
    const legacyAngle=normalizedQuarterTurn(window.orientation);
    if(legacyAngle!==null)return legacyAngle;
    const screenWidth=Number(window.screen?.width||0),screenHeight=Number(window.screen?.height||0);
    if(screenWidth>0&&screenHeight>0&&Math.abs(screenWidth-screenHeight)>24)return screenWidth>screenHeight;
    const keyboardOpen=document.documentElement.classList.contains('virtual-keyboard-open')||isEditable(document.activeElement);
    if(keyboardOpen)return false;
    return window.innerWidth>window.innerHeight;
  }
  function topModal(){const items=document.querySelectorAll('.modal-backdrop.open');return items[items.length-1]||null;}

  function syncOrientationState(){
    orientationFrame=0;
    const landscape=isMobileLike()&&isPhysicalLandscape();
    document.documentElement.classList.toggle('mobile-landscape-blocked',landscape);
    const overlay=document.getElementById('portrait-lock-overlay');
    if(!overlay)return;
    overlay.setAttribute('aria-hidden',landscape?'false':'true');
    if(landscape)overlay.removeAttribute('inert');else overlay.setAttribute('inert','');
  }
  function scheduleOrientationSync(){
    if(orientationFrame)return;
    orientationFrame=requestAnimationFrame(syncOrientationState);
  }
  async function requestPortraitLock(force=false){
    if(!isMobileLike())return false;
    const now=Date.now();
    if(!force&&now-portraitRetryAt<1500)return false;
    portraitRetryAt=now;
    const orientation=window.screen?.orientation;
    if(!orientation||typeof orientation.lock!=='function')return false;
    const standalone=window.matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true||document.fullscreenElement;
    if(!standalone&&!force)return false;
    try{await orientation.lock('portrait-primary');return true;}
    catch(primaryError){try{await orientation.lock('portrait');return true;}catch(error){return false;}}
  }

  function wheelPixels(event,scroller){
    if(event.deltaMode===1)return event.deltaY*18;
    if(event.deltaMode===2)return event.deltaY*scroller.clientHeight;
    return event.deltaY;
  }
  function bindDesktopWheel(){
    document.addEventListener('wheel',event=>{
      if(window.innerWidth<900||event.defaultPrevented||!event.cancelable||event.ctrlKey||event.metaKey||event.shiftKey)return;
      if(Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
      const scroller=appScroller(),target=event.target;
      if(!scroller||!(target instanceof Element))return;
      // Let the browser scroll the actual panel, including nested dialogs and sidebars.
      // The fallback is only for wheel input over the desktop gutter.
      if(scroller.contains(target)||target.closest('.modal-backdrop,[role="dialog"],nav,aside')||topModal())return;
      for(let node=target;node&&node!==document.body;node=node.parentElement){
        const {overflowY}=getComputedStyle(node);
        if(['auto','scroll','overlay'].includes(overflowY)&&node.scrollHeight>node.clientHeight+1)return;
      }
      const delta=wheelPixels(event,scroller);
      if(!delta||(delta<0?scroller.scrollTop<=0:scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-1))return;
      event.preventDefault();
      scroller.scrollTop+=delta;
    },{passive:false});
  }

  // Um gesto só pertence à tela e à sessão em que começou. Uma consulta
  // lenta continua protegida contra repetição apenas nesse contexto.
  let refreshFlight=null,refreshIndicator=null;
  function refreshContext(){
    const user=typeof CURRENT_USER!=='undefined'?CURRENT_USER:null;
    if(user?.role!=='student'||!user.uid||document.hidden||topModal()||isEditable(document.activeElement))return '';
    return JSON.stringify([user.uid,typeof AUTH_STATE_REVISION==='undefined'?null:AUTH_STATE_REVISION,
      typeof NAVIGATION_SEQ==='undefined'?null:NAVIGATION_SEQ,document.querySelector('.screen.active')?.id]);
  }
  async function refreshPage(){
    const scope=refreshContext();
    if(!scope||refreshFlight?.scope===scope||typeof refreshStudentScreen!=='function')return false;
    const request={scope};
    refreshFlight=request;refreshIndicator=request;
    window.TeamBullsRuntimeStabilityBoot?.release?.();
    window.__TEAM_BULLS_REFRESHING__=true;
    const indicator=document.getElementById('pull-refresh-indicator');
    const label=document.getElementById('pull-refresh-label');
    indicator?.classList.add('refreshing','visible');
    if(label)label.textContent='Atualizando…';
    let timer;
    const task=Promise.resolve().then(()=>refreshContext()===scope?refreshStudentScreen():false)
      .finally(()=>{if(refreshFlight===request)refreshFlight=null;});
    try{
      return await Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1500);})]);
    }catch(error){
      console.warn('[Team Bulls] Não foi possível atualizar a tela.',error);
      return false;
    }finally{
      clearTimeout(timer);
      if(refreshIndicator===request){
        refreshIndicator=null;
        window.__TEAM_BULLS_REFRESHING__=false;
        indicator?.classList.remove('refreshing','visible','armed');
        indicator?.style.removeProperty('--pull-distance');
        indicator?.style.removeProperty('--pull-progress');
        if(label)label.textContent='Puxe para atualizar';
      }
    }
  }
  window.TeamBullsRefresh=Object.freeze({refresh:refreshPage});

  function bindPullToRefresh(){
    const scroller=appScroller(),indicator=document.getElementById('pull-refresh-indicator'),label=document.getElementById('pull-refresh-label');
    if(!scroller||!indicator)return;
    let tracking='',pulling=false,startX=0,startY=0,distance=0;

    const eligibleTarget=target=>{
      if(!isMobileLike()||typeof refreshStudentScreen!=='function')return false;
      if(document.documentElement.classList.contains('mobile-landscape-blocked'))return false;
      if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable="true"],.drag-handle,.reorder-handle,.weekly-plan-scroll,.horizontal-scroll'))return false;
      return scroller.scrollTop<=1;
    };
    const paint=value=>{
      distance=Math.max(0,Math.min(PULL_MAX,value));
      const progress=Math.min(1,distance/PULL_THRESHOLD);
      indicator.style.setProperty('--pull-distance',distance.toFixed(1)+'px');
      indicator.style.setProperty('--pull-progress',String(progress));
      indicator.classList.toggle('visible',distance>2);
      indicator.classList.toggle('armed',distance>=PULL_THRESHOLD);
      if(label)label.textContent=distance>=PULL_THRESHOLD?'Solte para atualizar':'Puxe para atualizar';
    };
    const reset=()=>{
      tracking='';pulling=false;distance=0;
      if(refreshIndicator)return;
      indicator.classList.remove('visible','armed');
      indicator.style.removeProperty('--pull-distance');
      indicator.style.removeProperty('--pull-progress');
      if(label)label.textContent='Puxe para atualizar';
    };
    scroller.addEventListener('touchstart',event=>{
      const scope=refreshContext();
      if(!scope||refreshFlight?.scope===scope||event.touches.length!==1||!eligibleTarget(event.target)){reset();return;}
      const touch=event.touches[0];startX=touch.clientX;startY=touch.clientY;tracking=scope;pulling=false;distance=0;
    },{passive:true});
    scroller.addEventListener('touchmove',event=>{
      if(!tracking)return;
      if(event.touches.length!==1){reset();return;}
      const touch=event.touches[0],dy=touch.clientY-startY,dx=touch.clientX-startX;
      if(dy<=0||Math.abs(dx)>Math.abs(dy)*.72||scroller.scrollTop>1){reset();return;}
      if(dy<7){if(pulling)paint(0);return;}
      pulling=true;event.preventDefault();
      const resisted=Math.min(PULL_MAX,Math.pow(dy,0.82)*1.55);
      paint(resisted);
    },{passive:false});
    scroller.addEventListener('touchend',event=>{
      if(!tracking)return;
      const shouldRefresh=pulling&&distance>=PULL_THRESHOLD&&!event.touches?.length&&
        tracking===refreshContext()&&eligibleTarget(event.target);
      reset();
      if(shouldRefresh)void refreshPage();
    },{passive:true});
    scroller.addEventListener('touchcancel',reset,{passive:true});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();},{passive:true});
    window.addEventListener('pagehide',reset,{passive:true});
    window.addEventListener('pageshow',()=>{if(!window.__TEAM_BULLS_REFRESHING__)reset();},{passive:true});
  }

  function boot(){
    bindPullToRefresh();
    if(legacyInteractionBlocked)return;
    bindDesktopWheel();
    syncOrientationState();
    requestPortraitLock(false);
    window.addEventListener('resize',()=>{scheduleOrientationSync();requestPortraitLock(false);},{passive:true});
    window.visualViewport?.addEventListener('resize',scheduleOrientationSync,{passive:true});
    window.addEventListener('orientationchange',()=>{scheduleOrientationSync();setTimeout(()=>requestPortraitLock(true),80);setTimeout(scheduleOrientationSync,180);},{passive:true});
    window.addEventListener('pageshow',()=>{scheduleOrientationSync();requestPortraitLock(false);},{passive:true});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){scheduleOrientationSync();requestPortraitLock(false);}},{passive:true});
    document.addEventListener('pointerdown',()=>requestPortraitLock(false),{capture:true,passive:true});
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();


/* Team Bulls v10.10.9 — navegação móvel integrada ao histórico e ao contexto interno. */
(()=>{
  'use strict';
  const snapshots=new Map();let sequence=0,currentKey='',sentinelKey='',rootKey='',restoring=false,initialized=false,pendingModalBack=null;
  let pendingScreenBack=null;
  const activeScreen=()=>document.querySelector('.screen.active')?.id||'screen-loading';
  const entityId=value=>String(value?.uid||value?.id||value||'');
  const account=()=>typeof CURRENT_USER!=='undefined'&&CURRENT_USER?JSON.stringify([CURRENT_USER.uid,CURRENT_USER.role]):'';
  const scrollers=screen=>[document.scrollingElement,document.getElementById('app'),document.getElementById(screen)];
  function capture(screen=activeScreen()){
    return{screen,account:account(),scroll:scrollers(screen).map(el=>[el?.scrollLeft||0,el?.scrollTop||0]),modals:[...document.querySelectorAll('.modal-backdrop.open')].map(modal=>modal.id),curWorkout:typeof CUR_WORKOUT!=='undefined'?CUR_WORKOUT:null,curDay:typeof CUR_DAY!=='undefined'?CUR_DAY:'',curEx:typeof CUR_EX!=='undefined'?CUR_EX:null,viewStudent:typeof VIEW_STUDENT!=='undefined'?VIEW_STUDENT:null,viewStudentWorkout:typeof VIEW_STUDENT_WORKOUT!=='undefined'?VIEW_STUDENT_WORKOUT:null,viewStudentDay:typeof VIEW_STUDENT_DAY!=='undefined'?VIEW_STUDENT_DAY:'',viewStudentExercise:typeof VIEW_STUDENT_EXERCISE!=='undefined'?VIEW_STUDENT_EXERCISE:null,currentDietId:typeof CURRENT_DIET_ID!=='undefined'?CURRENT_DIET_ID:'',dietVariantId:typeof CURRENT_DIET_VARIANT_ID!=='undefined'?CURRENT_DIET_VARIANT_ID:''};
  }
  function contextSignature(snapshot){
    if(!snapshot)return'';
    return[
      snapshot.account||'',snapshot.screen||'',entityId(snapshot.curWorkout),snapshot.curDay||'',entityId(snapshot.curEx),
      entityId(snapshot.viewStudent),entityId(snapshot.viewStudentWorkout),snapshot.viewStudentDay||'',
      entityId(snapshot.viewStudentExercise),snapshot.currentDietId||'',snapshot.dietVariantId||''
    ].join('|');
  }
  function restoreContext(snapshot){if(!snapshot)return;try{if(typeof CUR_WORKOUT!=='undefined')CUR_WORKOUT=snapshot.curWorkout;if(typeof CUR_DAY!=='undefined')CUR_DAY=snapshot.curDay||'';if(typeof CUR_EX!=='undefined')CUR_EX=snapshot.curEx;if(typeof VIEW_STUDENT!=='undefined')VIEW_STUDENT=snapshot.viewStudent;if(typeof VIEW_STUDENT_WORKOUT!=='undefined')VIEW_STUDENT_WORKOUT=snapshot.viewStudentWorkout;if(typeof VIEW_STUDENT_DAY!=='undefined')VIEW_STUDENT_DAY=snapshot.viewStudentDay||'';if(typeof VIEW_STUDENT_EXERCISE!=='undefined')VIEW_STUDENT_EXERCISE=snapshot.viewStudentExercise;if(typeof CURRENT_DIET_ID!=='undefined')CURRENT_DIET_ID=snapshot.currentDietId||'';if(typeof CURRENT_DIET_VARIANT_ID!=='undefined')CURRENT_DIET_VARIANT_ID=snapshot.dietVariantId||'';}catch(error){}}
  const openModals=()=>[...document.querySelectorAll('.modal-backdrop.open')].sort((a,b)=>(Number(a.dataset?.tbModalOpenSeq)||0)-(Number(b.dataset?.tbModalOpenSeq)||0));
  function stateFor(snapshot,extra={}){const key='tb-'+(++sequence),parentKey=Object.prototype.hasOwnProperty.call(extra,'parentKey')?extra.parentKey:(currentKey||'');snapshots.set(key,snapshot);return{teamBulls:true,key,parentKey,...extra};}
  function syncCurrentSnapshot(snapshot=capture()){
    if(currentKey&&snapshots.has(currentKey))snapshots.set(currentKey,snapshot);
    return snapshot;
  }
  function previousEntry(state=history.state){
    const previousKey=String(state?.parentKey||'');
    return previousKey&&snapshots.has(previousKey)?[previousKey,snapshots.get(previousKey)]:null;
  }
  function backFrom(screen){
    const prior=previousEntry();
    if(activeScreen()!==screen||!prior||prior[1].screen===screen||prior[1].account!==account())return false;
    history.back();
    return true;
  }
  function restoreState(state){
    const snapshot=snapshots.get(state?.key);if(!snapshot)return;
    if(snapshot.account!==account()){
      const safe=stateFor(capture(),{root:true,parentKey:sentinelKey});
      history.replaceState(safe,'',location.href);currentKey=safe.key;
      return;
    }
    const sameView=contextSignature(capture())===contextSignature(snapshot);
    restoring=true;
    try{
      const expected=new Set(sameView?snapshot.modals||[]:[]);
      for(const modal of openModals().reverse()){
        const reference=!sameView&&modal.dataset?.tbWorkspacePersistent==='1'&&typeof CURRENT_USER!=='undefined'&&CURRENT_USER?.role==='trainer'&&
          String(snapshot.viewStudent?.uid||'')===modal.dataset.tbWorkspaceStudentUid;
        if(!expected.has(modal.id)&&!reference)window.__TB_HISTORY_BASE_CLOSE__?.(modal.id);
      }
      restoreContext(snapshot);
      if(!sameView){
        window.__TB_HISTORY_BASE_SHOW__?.(snapshot.screen);
        if(activeScreen()===snapshot.screen){
          scrollers(snapshot.screen).forEach((el,index)=>{
            const [left,top]=snapshot.scroll?.[index]||[0,0];
            if(el)el.scrollTo?.({left,top,behavior:'instant'});
          });
        }
      }
    }finally{restoring=false;}
    currentKey=state.key;
  }
  function init(){
    if(initialized||typeof history==='undefined'||typeof window.showScreen!=='function')return;initialized=true;
    if('scrollRestoration' in history)history.scrollRestoration='manual';
    const baseShow=window.showScreen,baseOpen=window.openModal,baseClose=window.closeModal;window.__TB_HISTORY_BASE_SHOW__=baseShow;window.__TB_HISTORY_BASE_CLOSE__=baseClose;
    const initial=capture(),sentinel=stateFor(initial,{sentinel:true,parentKey:''}),root=stateFor(initial,{root:true,parentKey:sentinel.key});sentinelKey=sentinel.key;rootKey=root.key;history.replaceState(sentinel,'',location.href);history.pushState(root,'',location.href);currentKey=root.key;
    window.showScreen=function(id,token=null){
      const before=activeScreen(),stored=snapshots.get(currentKey)||capture(before);
      const scroll=scrollers(before).map(el=>[el?.scrollLeft||0,el?.scrollTop||0]);
      const result=baseShow.call(this,id,token);
      if(result===false||restoring||!id)return result;
      pendingScreenBack=null;
      const snapshot=capture(id);
      if(before!==id&&stored.account===snapshot.account)stored.scroll=scroll;
      if(id===before){
        if(contextSignature(stored)!==contextSignature(snapshot)){
          const next=stateFor(snapshot);history.pushState(next,'',location.href);currentKey=next.key;
        }else syncCurrentSnapshot(snapshot);
        return result;
      }
      /* A primeira tela real substitui o carregamento inicial; voltar nunca leva a uma tela vazia. */
      if(before==='screen-loading'&&history.state?.root){snapshots.set(rootKey,snapshot);snapshots.set(sentinelKey,snapshot);history.replaceState({...history.state,key:rootKey,root:true},'',location.href);currentKey=rootKey;return result;}
      /* Botões internos de voltar usam o mesmo histórico do gesto do aparelho. */
      const prior=previousEntry(history.state);
      if(prior?.[1]?.screen===id&&contextSignature(prior[1])===contextSignature(snapshot)){
        // Um atalho pode mostrar a ficha e abrir o relatório na mesma ação.
        // Não deixe um retorno assíncrono fechar a janela recém-aberta.
        const pending={key:currentKey,snapshot};
        pendingScreenBack=pending;
        setTimeout(()=>{
          if(pendingScreenBack!==pending)return;
          pendingScreenBack=null;
          if(history.state?.key===pending.key&&contextSignature(capture())===contextSignature(snapshot))history.back();
        },0);
        return result;
      }
      const next=stateFor(snapshot);history.pushState(next,'',location.href);currentKey=next.key;return result;
    };
    window.openModal=function(id){
      if(pendingScreenBack?.key===currentKey&&history.state?.key===currentKey){
        const next=stateFor(capture());
        pendingScreenBack=null;
        history.pushState(next,'',location.href);
        currentKey=next.key;
      }
      const alreadyOpen=openModals().some(modal=>modal.id===id);
      syncCurrentSnapshot(capture());
      const result=baseOpen.call(this,id);
      if(!restoring&&id&&!alreadyOpen&&result!==false&&openModals().some(modal=>modal.id===id)){
        const replacing=!!pendingModalBack&&pendingModalBack.key===history.state?.key;
        const state=stateFor(capture(),{modal:id,...(replacing?{parentKey:history.state.parentKey}:{})});
        if(replacing){pendingModalBack=null;history.replaceState(state,'',location.href);}
        else history.pushState(state,'',location.href);
        currentKey=state.key;
      }
      return result;
    };
    window.closeModal=function(id){
      const opened=openModals().some(modal=>modal.id===id);
      const isHistoryModal=opened&&!restoring&&history.state?.teamBulls&&history.state.modal===id&&pendingModalBack?.key!==history.state.key;
      const result=baseClose.call(this,id);
      if(result===false||openModals().some(modal=>modal.id===id))return result;
      if(isHistoryModal){
        const snapshot=capture(activeScreen()),prior=previousEntry(history.state);
        if(prior)snapshots.set(prior[0],snapshot);
        syncCurrentSnapshot(snapshot);
        const closingKey=history.state.key;
        pendingModalBack={key:closingKey,parent:prior?.[0]};
        setTimeout(()=>{
          if(pendingModalBack?.key===closingKey&&history.state?.key===closingKey)history.back();
        },0);
      }
      return result;
    };
    addEventListener('popstate',event=>{
      const pending=pendingModalBack,state=event.state;
      pendingScreenBack=null;
      pendingModalBack=null;
      // Ao fechar pelo botão, a janela já foi removida. O navegador pode
      // confirmar o retorno após uma troca de aluno na mesma tela.
      if(pending&&pending.key===currentKey&&pending.parent&&state?.teamBulls&&state.key===pending.parent){
        const prior=snapshots.get(state.key);
        if(prior?.account===account()&&prior.screen===activeScreen())snapshots.set(state.key,capture());
      }
      if(!state?.teamBulls){const guard=stateFor(capture(activeScreen()),{root:true});history.pushState(guard,'',location.href);currentKey=guard.key;return;}if(state.sentinel){const guard=stateFor(snapshots.get(state.key)||capture(activeScreen()),{root:true});history.pushState(guard,'',location.href);currentKey=guard.key;return;}restoreState(state);});
    window.TeamBullsNavigation=Object.freeze({back:()=>history.back(),backFrom,current:()=>history.state,syncCurrent:()=>syncCurrentSnapshot(capture()),signature:()=>contextSignature(capture())});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,0),{once:true});else setTimeout(init,0);
})();
