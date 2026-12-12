/* Preferência de semana por aluno, treino e início do ciclo. */
'use strict';
(()=>{
  const VERSION='10.10.9-weekselection2';
  if(window.TeamBullsWeekSelectionFix?.version===VERSION)return;
  const prefix='team-bulls-workout-week-v1:';
  const fallback=new Map();
  let exerciseSelection=null;

  const validWeek=week=>Number.isInteger(Number(week))&&Number(week)>=1&&Number(week)<=8?Number(week):0;
  function preferenceKey(workout){
    const user=typeof CURRENT_USER==='undefined'?null:CURRENT_USER;
    if(user?.role==='trainer'||!workout?.id)return '';
    const local=typeof MODE!=='undefined'&&MODE==='local';
    const owner=user?.uid||(local&&typeof LOCAL_OWNER_UID!=='undefined'&&LOCAL_OWNER_UID)||(local?'local-guest':'');
    return owner?prefix+JSON.stringify([owner,String(workout.id),String(workout.startDate||'')]):'';
  }
  function weekPreference(workout){
    const key=preferenceKey(workout);
    if(!key)return 0;
    if(fallback.has(key))return fallback.get(key);
    try{return validWeek(localStorage.getItem(key));}catch{return 0;}
  }
  function workoutWeek(workout,date){
    return weekPreference(workout)||v104CycleWeek(workout?.startDate,date);
  }
  function setWorkoutWeek(workout,week){
    const key=preferenceKey(workout),selected=validWeek(week);
    if(!key)return workoutWeek(workout);
    if(exerciseSelection?.key===key)exerciseSelection=null;
    try{
      if(selected)localStorage.setItem(key,String(selected));else localStorage.removeItem(key);
      fallback.delete(key);
    }catch{fallback.set(key,selected);}
    const effective=workoutWeek(workout);
    if(String(CUR_WORKOUT||'')===String(workout.id))LAST_SESSION_WEEK=effective;
    return effective;
  }
  function rememberExerciseWeek(workout,exerciseId,week){
    const key=preferenceKey(workout),selected=validWeek(week);
    exerciseSelection=key&&exerciseId&&selected?{key,exerciseId:String(exerciseId),week:selected}:null;
  }
  function editorWeek(workout,exerciseId,date){
    const key=preferenceKey(workout);
    if(key&&exerciseSelection?.key===key&&exerciseSelection.exerciseId===String(exerciseId))return exerciseSelection.week;
    return workoutWeek(workout,date);
  }

  window.TeamBullsWeekSelectionFix=Object.freeze({version:VERSION,weekPreference,workoutWeek,setWorkoutWeek,editorWeek,rememberExerciseWeek,
    clearExerciseWeek:()=>{exerciseSelection=null;},
    selectedWeek:()=>editorWeek(getW(CUR_WORKOUT),CUR_EX)
  });
})();
