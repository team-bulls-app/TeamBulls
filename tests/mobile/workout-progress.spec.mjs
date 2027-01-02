import {test,expect} from '@playwright/test';

async function setup(page){
  await page.goto('/');
  await page.evaluate(()=>{
    CURRENT_USER.status='active';
    window.AUTH_STATE_REVISION=1;
    window.auth={currentUser:{uid:CURRENT_USER.uid}};
    window.activeScreenId=()=>'screen-settings';
    window.getCalendarMonthData=window.openCalDay=window.openExerciseFromCalendar=window.openCalendar=null;
    window.CAL_YEAR=2027;window.CAL_MONTH=0;
    const uid=CURRENT_USER.uid;
    const entry={studentUid:uid,workoutId:'treino',dayName:'Dia A',dayId:'day',startDate:'2026-12-21',week:2,completedDate:'2026-12-30'};
    window.diskKey='team_bulls_workout_progress_v2_'+uid;
    localStorage.setItem(diskKey,JSON.stringify({uid,revision:1,states:{},completions:{local:{...entry,pendingSync:true}}}));
    window.progressReads=0;window.progressWrites=0;window.pendingResponse=true;
    const original=db.collection;
    db.collection=name=>{
      if(name!=='workoutCompletions')return original(name);
      const query={
        where(){return query;},
        async get(){
          progressReads++;
          if(window.waitForRead)await waitForRead;
          return {docs:[{id:'local',metadata:{hasPendingWrites:pendingResponse},data:()=>entry}]};
        },
        doc(){return {set(){progressWrites++;return Promise.resolve();}};}
      };
      return query;
    };
    window.cloudGet=ref=>ref.get();window.cloudWrite=promise=>promise;
  });
  await page.addScriptTag({url:'/modules/student-training-calendar-v10_10_70.js'});
}

test('retomar o app confirma uma conclusão pendente só após a leitura do servidor',async({page})=>{
  await setup(page);
  const sync=()=>page.evaluate(()=>TeamBullsWorkoutCompletion.syncPending(CURRENT_USER.uid));
  expect(await sync()).toBe(false);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem(diskKey)).completions.local.pendingSync)).toBe(true);
  await page.evaluate(()=>{
    pendingResponse=false;
    window.waitForRead=new Promise(resolve=>window.releaseRead=resolve);
    document.dispatchEvent(new Event('visibilitychange'));
    dispatchEvent(new Event('pageshow'));
  });
  await expect.poll(()=>page.evaluate(()=>progressReads)).toBe(2);
  await page.evaluate(()=>releaseRead());
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem(diskKey)).completions.local.pendingSync)).toBe(false);
  expect(await page.evaluate(()=>[progressReads,progressWrites,errors])).toEqual([2,0,[]]);
});

test('uma sessão renovada não fica presa à consulta anterior da mesma conta',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    window.waitForRead=new Promise(resolve=>window.releaseRead=resolve);
    window.firstRead=TeamBullsWorkoutCompletion.syncPending(CURRENT_USER.uid);
  });
  await expect.poll(()=>page.evaluate(()=>progressReads)).toBe(1);
  await page.evaluate(()=>{
    AUTH_STATE_REVISION++;waitForRead=null;pendingResponse=false;
    window.newRead=TeamBullsWorkoutCompletion.syncPending(CURRENT_USER.uid);
  });
  await expect.poll(()=>page.evaluate(()=>progressReads)).toBe(2);
  expect(await page.evaluate(()=>newRead)).toBe(true);
  expect(await page.evaluate(()=>{releaseRead();return firstRead;})).toBe(false);
  expect(await page.evaluate(()=>[progressWrites,JSON.parse(localStorage.getItem(diskKey)).completions.local.pendingSync,errors])).toEqual([0,false,[]]);
});
