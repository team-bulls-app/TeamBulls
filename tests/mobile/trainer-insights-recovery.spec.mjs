import {test,expect} from '@playwright/test';

test('histórico confirmado, interrupção, retomada e recusa durante uma leitura',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/trainer-queue');
  await expect(page.locator('[data-work-count]')).toHaveText('9 pendências');
  await page.evaluate(()=>{
    window.MODE='cloud';window.db={};window.AUTH_STATE_REVISION=1;
    VIEW_STUDENT={uid:'example',name:'Atleta de teste'};
    const app=document.createElement('div');app.id='app';document.body.append(app);
    window.showScreen=id=>{
      document.querySelectorAll('.screen').forEach(screen=>screen.classList.toggle('active',screen.id===id));
    };
    window.historyMode='ready';
    TeamBullsTrainerIntelligenceData.loadDeepStudent=async studentId=>{
      if(historyMode==='hold')await new Promise(resolve=>{window.finishHistory=resolve;});
      return {studentId,sessions:[{date:'2026-12-30',exerciseName:'Exercício de teste',sets:[{}]}],
        checkins:[],payments:[],feedbacks:[],historyUnavailable:historyMode==='partial'};
    };
  });
  await page.addScriptTag({url:'/modules/trainer-student-insights-v10_10_42.js'});
  await page.evaluate(()=>TeamBullsTrainerStudentInsights.open());
  const body=page.locator('#tb-insights-body'),head=page.locator('#tb-insights-head');
  const refresh=page.locator('[data-tb-insights-refresh]');
  await expect(body).toContainText('Exercício de teste');
  await page.evaluate(()=>{historyMode='partial';});
  await refresh.click();
  await expect(body.getByRole('status')).toContainText('confirmar todo o histórico');
  await expect(body).not.toContainText('Exercício de teste');
  await page.evaluate(()=>{historyMode='ready';});
  await refresh.click();
  await expect(body).toContainText('Exercício de teste');
  await page.evaluate(()=>{historyMode='hold';});
  await refresh.click();
  await expect(body).toContainText('Carregando histórico');
  await page.evaluate(()=>{
    dispatchEvent(new CustomEvent('team-bulls-trainer-access-unavailable'));
    finishHistory();
  });
  await expect(body.getByRole('status')).toContainText('Acesso ao histórico não confirmado');
  await expect(head).not.toContainText('Atleta de teste');
  await expect(body).not.toContainText('Exercício de teste');
  expect(errors).toEqual([]);
});
