/* Team Bulls v10.10.9 — preserva posição do treino e libera rolagem vertical móvel. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_WORKOUT_UX_FIX_V10109__)return;
  window.__TEAM_BULLS_WORKOUT_UX_FIX_V10109__=true;

  const WORKOUT_SCREENS=new Set([
    'screen-ts-workout','screen-ts-day','screen-ts-exercise',
    'screen-workout','screen-day','screen-exercise'
  ]);
  const RENDER_SCREENS=Object.freeze({
    renderTsWorkout:'screen-ts-workout',
    renderTsDay:'screen-ts-day',
    renderWorkout:'screen-workout',
    renderDay:'screen-day'
  });

  function activeScreenId(){return document.querySelector('.screen.active')?.id||'';}
  function appScroller(){return document.getElementById('app');}
  function isWorkoutScreen(id=activeScreenId()){return WORKOUT_SCREENS.has(String(id||''));}
  function captureScroll(){
    const app=appScroller(),doc=document.scrollingElement;
    return{
      screen:activeScreenId(),
      navigation:typeof NAVIGATION_SEQ==='number'?NAVIGATION_SEQ:null,
      appTop:Number(app?.scrollTop||0),
      docTop:Number(doc?.scrollTop||0),
      windowTop:Number(window.scrollY||0)
    };
  }
  function clamp(value,max){return Math.max(0,Math.min(Math.max(0,Number(max)||0),Math.max(0,Number(value)||0)));}
  function applyScroll(state){
    if(!state||activeScreenId()!==state.screen||!isWorkoutScreen(state.screen))return false;
    if(state.navigation!==null&&typeof NAVIGATION_SEQ==='number'&&state.navigation!==NAVIGATION_SEQ)return false;
    const app=appScroller(),doc=document.scrollingElement;
    if(app)app.scrollTop=clamp(state.appTop,app.scrollHeight-app.clientHeight);
    if(doc)doc.scrollTop=clamp(state.docTop,doc.scrollHeight-doc.clientHeight);
    if(window.innerWidth>=900&&Math.abs((window.scrollY||0)-state.windowTop)>1){
      try{window.scrollTo({top:state.windowTop,left:window.scrollX||0,behavior:'auto'});}catch(error){window.scrollTo(0,state.windowTop);}
    }
    return true;
  }
  function wrapRender(name,screenId){
    const base=window[name];
    if(typeof base!=='function'||base.__tbWorkoutUxFix)return;
    const wrapped=function(){
      const state=activeScreenId()===screenId?captureScroll():null;
      const result=base.apply(this,arguments);
      if(state)applyScroll(state);
      return result;
    };
    wrapped.__tbWorkoutUxFix=true;
    window[name]=wrapped;
  }

  function install(){
    Object.entries(RENDER_SCREENS).forEach(([name,screen])=>wrapRender(name,screen));
    window.TeamBullsWorkoutUxFix=Object.freeze({
      version:'10.10.9-workout3',
      capture:captureScroll,
      restore:applyScroll
    });
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});
  else install();
})();
