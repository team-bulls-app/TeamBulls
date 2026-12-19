import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const read=file=>fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const core=read('app_v10_10_9_core.js');
const slice=(start,end)=>core.slice(core.indexOf(start),core.indexOf(end,core.indexOf(start)));
const helpers=[
  slice('function parseCivilDate(','function checkinRequestKey('),
  slice('let reportDayFormatter;','function reportTimelineDate('),
  slice('function isReportDateQuestion(','function reportWrittenDateIndex('),
  slice('function trainerProgressRows(','function trainerProgressAllowed(')
].join('\n');

async function start(page){
  await page.setContent('<!DOCTYPE html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"><div id="screen-trainer" class="screen active"><nav id="tb-trainer-home-tabs"></nav></div></div></body></html>');
  await page.addStyleTag({content:read('styles_v10_10_9.css')});
  await page.addScriptTag({content:helpers});
  await page.evaluate(()=>{
    const done={studentUid:'a',workoutId:'plan',dayId:'legs',startDate:'2026-11-21'};
    const lift={userId:'a',exerciseName:'Remada',exerciseId:'r',workoutId:'plan'};
    const q={studentId:'a',trainerId:'coach',answered:true,reportType:'monthly'};
    const buckets={
      users:[{id:'a',name:'Alfa',trainerId:'coach',role:'student'},{id:'b',name:'Beta',trainerId:'coach',role:'student'},
        {id:'c',name:'Outra carteira',trainerId:'outside',role:'student'}],
      weeklyCheckins:[{id:'w1',studentId:'a',createdAt:'2026-12-12T01:00:00Z',submittedDate:'2026-11-01',weight:82,
        questions:['Data do relatório:','Como dormiu?', 'Comentário', 'Café'],answers:['01/11/2026','Regular','Sem alterações','Sim'],photoIds:['before','before']},
        {id:'other',studentId:'c',weight:44,createdAt:'2026-12-17T15:00:00Z'}],
      questionnaires:[
        {...q,id:'m1',answeredAt:'2026-12-18T16:00:00Z',dueDate:'2026-12-08',
          questions:['Data do relatório:','Comentário','Como dormiu?','Peso anterior:', 'Peso atual em jejum, ao acordar:'],
          answers:['08/12/2026','Sem alterações','Bem <b>hoje</b>','99 kg','80,5 kg'],photoIds:['after']},
        {...q,id:'archived',cancelledAt:'2026-12-18',answeredAt:'2026-12-19'},
        {...q,id:'private',trainerId:'other',answeredAt:'2026-12-18T17:00:00Z'}],
      progressPhotos:[{userId:'a',id:'before',checkinId:'w1',pose:'Frente'},{userId:'a',id:'after',reportId:'m1',pose:'Frente'}],
      workoutCompletions:[
        {...done,id:'d1',week:1,completedDate:'2026-12-05'},
        {...done,id:'d2',week:2,completedDate:'2026-12-12'},
        {...done,id:'d3',week:2,completedDate:'2026-12-12'},
        {...done,id:'d4',week:2,dayId:'back',completedDate:'2026-12-18'},
        {...done,id:'d5',week:3,completedDate:'2026-12-19'},
        {...done,id:'d6',week:4,studentUid:'c',completedDate:'2026-12-17'}],
      mealCompletions:[
        {id:'1',studentUid:'a',mealId:'R1',date:'2026-12-11'},
        {id:'2',studentUid:'a',mealId:'R1',date:'2026-12-12'},
        {id:'3',studentUid:'a',mealId:'R1',date:'2026-12-12'},
        {id:'4',studentUid:'a',mealId:'R2',date:'2026-12-12'},
        {id:'5',studentUid:'a',mealId:'R3',date:'2026-12-12',recordType:'food_choice'},
        {id:'6',studentUid:'c',mealId:'R4',date:'2026-12-13'}],
      sessions:[
        {...lift,id:'s1',date:'2026-12-11',sets:[{reps:8,unit:'reps',weight:50}]},
        {...lift,id:'s2',date:'2026-12-12',sets:[{reps:8,unit:'reps',weight:55},{reps:7,unit:'reps',weight:60}]},
        {...lift,id:'s3',date:'2026-12-12',userId:'c',sets:[{reps:1,unit:'reps',weight:250}]}]
    };
    const doc=row=>({id:row?.id,exists:!!row,data:()=>row});
    Object.assign(window,{
      auth:{currentUser:{uid:'coach'}},CURRENT_USER:{uid:'coach',role:'trainer'},MODE:'cloud',
      cloudGet:ref=>ref.get(),showScreen:id=>{document.querySelectorAll('.screen').forEach(element=>element.classList.toggle('active',element.id===id));},
      resolvePhotoSource:async()=>'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=',
      mergeHistorySessions:list=>list,sessionsFromWorkoutTree:()=>[],normalizedName:value=>value.toLowerCase(),createdMillis:()=>0,
      sanitizeHistorySession:row=>row,reportToday:()=> '2026-12-18',calls:[],buckets,
      db:{collection(name){
        const conditions=[];
        return {
          where(...args){conditions.push(args);return this;},
          doc(id){return {get:async({source})=>{calls.push({name,id,source});return doc(buckets[name].find(item=>item.id===id));}};},
          async get({source}){
            calls.push({name,conditions,source});
            if(window.fail===name)throw Error('offline');
            if(name==='mealCompletions'&&window.block&&conditions[0][2]==='a')await new Promise(resolve=>window.releaseMeal=resolve);
            // Intentionally return unsorted rows and other students, to exercise client isolation.
            return {docs:buckets[name].map(doc)};
          }
        };
      }}
    });
  });
  await page.addScriptTag({content:read('modules/trainer-evolution-v10_10_75.js')});
  await page.evaluate(()=>TeamBullsTrainerEvolution.open('a'));
  await expect(page.locator('[data-tev-student]')).toHaveValue('a');
}

test('adesão semanal soma marcações distintas e ignora escolhas de alimentos e registros de outra conta',async({page})=>{
  await start(page);
  expect(await page.evaluate(()=>calls.some(row=>['sessions','workoutCompletions','mealCompletions'].includes(row.name)))).toBe(false);
  await page.locator('[data-tev-tab="adherence"]').tap();
  const panel=page.locator('[data-tev-adherence]');
  await expect(panel.locator('.tev-metric strong')).toHaveText(['2 / 7','2','2']);
  await expect(panel.locator('.tev-week:not(.tev-head)')).toHaveCount(4);
  await expect(panel.locator('.tev-week:not(.tev-head)').first().locator('b')).toHaveText(['2','2','2']);
  await expect(panel.locator('.tev-week:not(.tev-head)').nth(1).locator('b')).toHaveText(['1','1','1']);
  expect(await page.evaluate(()=>calls.filter(c=>c.name==='mealCompletions').map(c=>[c.source,...c.conditions]))).toEqual([
    ['server',['studentUid','==','a'],['date','>=','2026-11-21'],['date','<=','2026-12-18']]]);
  expect(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await page.evaluate(()=>window.fail='mealCompletions');
  await page.locator('[data-tev-reload]').tap();
  await expect(panel.locator('.tev-metric strong')).toHaveText(['2 / 7','—','2']);
  await expect(panel).toContainText('não puderam ser consultados');
});

test('comparação usa entrega oficial e alinha perguntas por conteúdo, peso e cargas, baixando fotos só a pedido',async({page})=>{
  await start(page);
  await page.locator('[data-tev-tab="compare"]').tap();
  const result=page.locator('[data-tev-comparison]');
  await expect(result.locator('.tev-metric strong')).toHaveText(['82 kg','80,5 kg','-1,5 kg']);
  await expect(result).toContainText('05/12/2026 a 11/12/2026');
  await expect(result).toContainText('12/12/2026 a 18/12/2026');
  await expect(result).not.toContainText('Data do relatório');
  await expect(result).toContainText('Respostas alteradas (1)');
  await expect(result).toContainText('Bem <b>hoje</b>');
  await expect(result).toContainText('Sem alteração (1)');
  await expect(result).toContainText('11/12/2026 · 1 de 6');
  await expect(result).toContainText('Remada · +10 kg');
  await expect(result).not.toContainText('250 kg');
  await expect(page.locator('[data-tev-compare="compareA"] option')).toHaveCount(2);
  expect(await page.evaluate(()=>calls.some(c=>c.name==='progressPhotos'))).toBe(false);
  expect(await result.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await page.locator('[data-tev-pair-photos]').tap();
  await expect(page.locator('.tev-photo-pair img')).toHaveCount(2);
  expect(await page.evaluate(()=>calls.filter(c=>c.name==='progressPhotos').map(c=>c.id).sort())).toEqual(['after','before']);
});

test('trocar aluno ou encerrar a sessão descarta a adesão atrasada',async({page})=>{
  await start(page);
  await page.evaluate(()=>window.block=true);
  await page.locator('[data-tev-tab="adherence"]').tap();
  await expect.poll(()=>page.evaluate(()=>typeof window.releaseMeal)).toBe('function');
  await page.locator('[data-tev-student]').selectOption('b');
  await expect(page.locator('.tev-metric strong')).toHaveText(['0 / 7','0','0']);
  await page.evaluate(()=>releaseMeal());
  await expect(page.locator('.tev-metric strong')).toHaveText(['0 / 7','0','0']);
  await page.evaluate(()=>{
    CURRENT_USER={role:'student',uid:'a'};auth.currentUser={uid:'a'};
    dispatchEvent(new Event('team-bulls-runtime-state'));
  });
  await expect(page.locator('[data-tev-output]')).toBeEmpty();
  expect(await page.evaluate(()=>TeamBullsTrainerEvolution.open('a'))).toBe(false);
});

test('conexão econômica aguarda o toque e reutiliza o período e as fotos já consultados',async({page})=>{
  await start(page);
  await page.evaluate(()=>window.TeamBullsCareTools={economy:()=>true});
  await page.locator('[data-tev-tab="adherence"]').tap();
  await expect(page.locator('.tev-week:not(.tev-head)')).toHaveCount(4);
  await page.locator('[data-tev-tab="compare"]').tap();
  await expect(page.locator('[data-tev-performance]')).toContainText('Remada · +10 kg');
  expect(await page.evaluate(()=>calls.filter(c=>c.name==='sessions').length)).toBe(1);
  await page.locator('[data-tev-tab="photos"]').tap();
  await page.locator('[data-tev-photo="photoA"]').selectOption('weekly:w1');
  await expect(page.locator('[data-tev-load-photos]')).toBeVisible();
  expect(await page.evaluate(()=>calls.some(c=>c.name==='progressPhotos'))).toBe(false);
  await page.locator('[data-tev-load-photos]').tap();
  await expect(page.locator('.tev-photo-pair img')).toHaveCount(1);
  await page.locator('[data-tev-tab="compare"]').tap();
  await page.locator('[data-tev-pair-photos]').tap();
  await expect(page.locator('.tev-photo-pair img')).toHaveCount(2);
  expect(await page.evaluate(()=>calls.filter(c=>c.name==='progressPhotos').map(c=>c.id))).toEqual(['before','after']);
});
