import {test,expect} from '@playwright/test';

test('trainer queue stays compact and uses the dashboard layout and typography',async({page})=>{
  await page.goto('/trainer-queue');
  const queue=page.locator('.trainer-central-content #tb-work-queue');
  const groups=queue.locator('.trainer-work-group');
  await expect(queue.locator('[data-work-count]')).toHaveText('9 pendências');
  await expect(groups.first()).toBeHidden();
  expect(await page.locator('#trainer-central-title').evaluate(el=>el.getBoundingClientRect().top))
    .toBeLessThan((await queue.boundingBox()).y);

  await queue.locator('.trainer-work-summary').click();
  await expect(groups.locator('h3')).toHaveText(['Relatórios','Revisões mensais','Treinos']);
  await expect(groups.nth(1).locator('time')).toHaveText('20/11/2026');
  const reports=groups.first();
  await expect(reports.locator('li')).toHaveCount(5);
  await expect(reports.locator('li:visible')).toHaveCount(5);
  await reports.getByText('Ver mais (2)').click();
  await expect(reports.locator('li:visible')).toHaveCount(7);
  await reports.getByText('Ver mais (2)').press('Enter');
  await expect(reports.locator('li:visible')).toHaveCount(5);
  await reports.getByText('Ver mais (2)').press('Enter');
  await expect(reports.locator('li:visible')).toHaveCount(7);
  const workout=groups.last().getByRole('button',{name:/Abrir.+Treino próximo/});
  await expect(workout).toHaveCSS('font-family',/Big Shoulders Stencil/);
  await expect(workout).toHaveCSS('min-height','44px');
  await workout.click();
  expect(await page.evaluate(()=>queueVisits)).toEqual([{student:'queue-student',workout:'w'}]);

  const dark=await queue.evaluate(el=>getComputedStyle(el).backgroundColor);
  await page.evaluate(()=>{
    document.documentElement.dataset.theme='light';
    document.documentElement.style.setProperty('--font-scale','1.4');
  });
  expect(await queue.evaluate(el=>getComputedStyle(el).backgroundColor)).not.toEqual(dark);
  const [group,button]=await Promise.all([groups.last().boundingBox(),workout.boundingBox()]);
  expect(button.x+button.width).toBeLessThanOrEqual(group.x+group.width);
  expect(group.x+group.width).toBeLessThanOrEqual(page.viewportSize().width+1);

  await page.setViewportSize({width:1362,height:990});
  await page.evaluate(()=>{
    delete document.documentElement.dataset.theme;
    document.documentElement.style.removeProperty('--font-scale');
  });
  const boxes=await Promise.all((await groups.all()).map(el=>el.boundingBox()));
  expect(boxes.map(box=>box.y)).toEqual([boxes[0].y,boxes[0].y,boxes[0].y]);
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x+boxes[0].width);
});

async function largeWorkoutQueue(page){
  await page.goto('/trainer-queue');
  const queue=page.locator('#tb-work-queue');
  await expect(queue.locator('[data-work-count]')).toHaveText('9 pendências');
  await page.evaluate(async()=>{
    const api=TeamBullsTrainerIntelligenceData;
    api.protocolState=()=>null;
    window.studentCount=1200;
    api.loadDashboard=async()=>({
      rows:Array.from({length:studentCount},(_,i)=>({
        student:{uid:'s'+i,name:'Exemplo '+i},
        protocolSchedule:{sourceWorkoutId:'w'+i,startDate:'2026-10-01'}
      })),
      activity:[]
    });
    await TeamBullsWorkflowSync.workQueue(true);
  });
  await expect(queue.locator('[data-work-count]')).toHaveText('1200 pendências');
  await expect(queue.locator('.trainer-work-row')).toHaveCount(5);
  await queue.locator('.trainer-work-summary').click();
  await expect(queue.getByText('Ver mais (1195)')).toBeVisible();
  return queue;
}

test('a fila conta 1.200 treinos sem montar linhas ocultas e descarta expansões antigas',async({page})=>{
  const queue=await largeWorkoutQueue(page);
  const obsolete=await page.evaluate(async()=>{
    const old=document.querySelector('.trainer-work-more');
    window.studentCount=7;
    await TeamBullsWorkflowSync.workQueue(true);
    old.open=true;
    old.dispatchEvent(new Event('toggle'));
    const more=document.querySelector('.trainer-work-more');
    window.AUTH_STATE_REVISION=1;
    more.open=true;
    more.dispatchEvent(new Event('toggle'));
    document.querySelector('.trainer-work-row button').click();
    const stale=[old.querySelectorAll('li').length,more.querySelectorAll('li').length];
    await TeamBullsWorkflowSync.workQueue(true);
    return {stale,visits:queueVisits};
  });
  expect(obsolete).toEqual({stale:[0,0],visits:[]});
  await queue.locator('.trainer-work-summary').click();
  await queue.getByText('Ver mais (2)').click();
  await queue.getByRole('button',{name:/Abrir: Exemplo 6/}).click();
  expect(await page.evaluate(()=>queueVisits)).toEqual([{student:'s6',workout:'w6'}]);
  await page.evaluate(()=>setQueueAccount('student-2','student'));
  await expect(queue).toBeHidden();
  await expect(queue.locator('.trainer-work-row')).toHaveCount(0);
});

test('a expansão da fila limita o trabalho e permite saltar até o último treino',async({page})=>{
  const queue=await largeWorkoutQueue(page);
  const more=queue.locator('.trainer-work-more');
  // Mede a construção e o layout na própria página, sem espera do controlador de testes.
  const expansion=await more.evaluate(panel=>{
    panel.open=true;
    void panel.offsetHeight;
    const start=performance.now();
    panel.dispatchEvent(new Event('toggle'));
    void panel.offsetHeight;
    return {ms:performance.now()-start,rows:panel.querySelectorAll('li').length,elements:panel.querySelectorAll('*').length};
  });
  console.log('Expansão de 1.195 treinos',expansion);
  expect(expansion.rows).toBe(20);
  await expect(queue.locator('.trainer-work-row')).toHaveCount(25);
  const range=more.getByRole('combobox',{name:'Faixa de treinos'});
  const previous=more.getByRole('button',{name:'Treinos anteriores'});
  const next=more.getByRole('button',{name:'Próximos treinos'});
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(more.locator('strong').first()).toHaveText('Exemplo 25');
  await previous.press('Enter');
  await expect(more.locator('strong').last()).toHaveText('Exemplo 24');
  await range.selectOption({index:59});
  await expect(next).toBeDisabled();
  await expect(more.locator('li')).toHaveCount(15);
  await expect(more.locator('strong').first()).toHaveText('Exemplo 1185');
  await more.locator('summary').press('Enter');
  await expect(range).toBeHidden();
  await more.locator('summary').press('Enter');
  await expect(more.locator('strong').last()).toHaveText('Exemplo 1199');
  await more.getByRole('button',{name:/Abrir: Exemplo 1199/}).click();
  expect(await page.evaluate(()=>queueVisits)).toEqual([{student:'s1199',workout:'w1199'}]);
  await expect(queue.locator('[data-work-count]')).toHaveText('1200 pendências');
  expect(await more.evaluate(panel=>{
    document.documentElement.dataset.theme='light';
    document.documentElement.style.setProperty('--font-scale','1.4');
    const controls=panel.querySelector('.trainer-work-pages');
    const isAccessible=Array.from(controls.children).every(el=>{
      const box=el.getBoundingClientRect();
      return box.width>=44&&box.height>=44&&box.left>=0&&box.right<=innerWidth+1;
    });
    const before=panel.querySelector('li');
    window.AUTH_STATE_REVISION=17;
    controls.querySelector('button').click();
    before.querySelector('button').click();
    return [isAccessible,before===panel.querySelector('li'),queueVisits.length];
  })).toEqual([true,true,1]);
});

test('refresh preserves the visible queue on failure and clears it on account change',async({page})=>{
  await page.goto('/trainer-queue');
  const queue=page.locator('#tb-work-queue');
  await expect(queue.locator('[data-work-count]')).toHaveText('9 pendências');
  await queue.locator('.trainer-work-summary').click();
  const refresh=queue.getByRole('button',{name:'Atualizar fila'});
  await page.evaluate(()=>{queueMode='fail';});
  await refresh.click();
  await expect(queue.getByRole('status')).toHaveText('Não foi possível atualizar. Tente novamente.');
  await expect(queue.getByRole('heading',{name:'Treinos'})).toBeVisible();

  await page.evaluate(()=>{queueMode='hold';});
  await refresh.click();
  await expect(refresh).toBeDisabled();
  await page.evaluate(()=>{void TeamBullsWorkflowSync.workQueue(true);});
  expect(await page.evaluate(()=>queueCalls)).toBe(3);
  await page.evaluate(()=>{setQueueAccount('other-student','student');finishQueue();});
  await expect(queue).toBeHidden();
  await expect(queue.locator('[data-work-count]')).toBeEmpty();
  await expect(queue.locator('.trainer-work-row')).toHaveCount(0);
});

test('only a partial visible queue retries when the network returns and revocation clears stale entries',async({page})=>{
  await page.goto('/trainer-queue');
  const queue=page.locator('#tb-work-queue'),count=queue.locator('[data-work-count]');
  await expect(count).toHaveText('9 pendências');
  await page.evaluate(async()=>{
    const api=TeamBullsTrainerIntelligenceData,load=api.loadDashboard;
    api.loadDashboard=async()=>({...await load(),activityUnavailable:true});
    await TeamBullsWorkflowSync.workQueue(true);
    api.loadDashboard=load;
  });
  await expect(count).toHaveText('Fila parcial');
  await expect(queue.locator('.trainer-work-group').filter({hasText:'Relatórios'})).toHaveCount(0);
  await page.evaluate(()=>{
    document.querySelector('#screen-trainer').classList.remove('active');
    dispatchEvent(new Event('online'));
  });
  expect(await page.evaluate(()=>queueCalls)).toBe(2);
  await page.evaluate(()=>{
    document.querySelector('#screen-trainer').classList.add('active');
    dispatchEvent(new Event('online'));dispatchEvent(new Event('online'));
  });
  await expect(count).toHaveText('9 pendências');
  expect(await page.evaluate(()=>queueCalls)).toBe(3);
  await page.evaluate(async()=>{
    queueMode='hold';
    void TeamBullsWorkflowSync.workQueue(true);
  });
  await page.waitForFunction(()=>typeof finishQueue==='function');
  await page.evaluate(()=>{
    dispatchEvent(new CustomEvent('team-bulls-trainer-access-unavailable'));
    finishQueue();dispatchEvent(new Event('online'));
  });
  await expect(count).toHaveText('Acesso não confirmado');
  await expect(queue.locator('.trainer-work-row')).toHaveCount(0);
  await expect(page.locator('#tb-trainer-update-alert')).toBeHidden();
  expect(await page.evaluate(()=>queueCalls)).toBe(4);
  await page.evaluate(()=>{queueMode='ready';return TeamBullsWorkflowSync.workQueue(true);});
  await expect(count).toHaveText('9 pendências');
});

test('the home alert shows only the newest update and counts every overdue period',async({page})=>{
  await page.goto('/trainer-queue');
  const queue=page.locator('#tb-work-queue');
  await expect(queue.locator('[data-work-count]')).toHaveText('9 pendências');
  await page.evaluate(()=>{
    const api=TeamBullsTrainerIntelligenceData;
    api.dayDiff=(start,end)=>(Date.parse(end)-Date.parse(start))/86400000;
    api.addDays=(start,days)=>new Date(Date.parse(start)+days*86400000).toISOString().slice(0,10);
    api.protocolState=schedule=>schedule;
    api.loadDashboard=async()=>({activity:[],rows:[
      {student:{uid:'week-example',name:'Exemplo semanal'},checkinSchedule:{nextDueDate:'2026-11-09',intervalDays:7}},
      {student:{uid:'month-example',name:'Exemplo mensal'},protocolSchedule:{pending:true,nextDueDate:'2026-11-21',pendingCycle:3,lastCompletedCycle:1}},
      {student:{uid:'paused-example',name:'Exemplo pausado',status:'inactive'},checkinSchedule:{nextDueDate:'2026-01-01',intervalDays:7}}
    ]});
    return TeamBullsWorkflowSync.workQueue(true);
  });
  const alert=page.getByRole('button',{name:/Atualização semanal pendente/});
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('Exemplo semanal · 23/11/2026');
  await expect(alert).toContainText('4 atualizações em atraso');
  await expect(queue.locator('[data-work-count]')).toHaveText('1 pendência');
  await expect(queue.getByRole('heading',{name:'Revisões mensais',includeHidden:true})).toHaveCount(0);
  await alert.click();
  await expect.poll(()=>page.evaluate(()=>VIEW_STUDENT?.uid)).toBe('week-example');
});

test('queue and radar agree on pending versus overdue and distinguish an incomplete read',async({page})=>{
  await page.goto('/trainer-queue');
  const queue=page.locator('#tb-work-queue');
  await expect(queue.locator('[data-work-count]')).toHaveText('9 pendências');
  await page.addScriptTag({url:'/modules/trainer-intelligence-data-v10_10_42.js'});
  await page.evaluate(()=>{
    window.MODE='cloud';window.db={};
    window.reportDay='2026-12-31';
    window.reportDateFromTimestamp=()=>window.reportDay;
    const app=document.createElement('div');app.id='app';document.body.append(app);
    const row=(uid,calendar)=>({student:{uid,name:uid},checkinSchedule:{enabled:true},protocolSchedule:{},reportCalendar:{date:reportDay,...calendar}});
    const late=row('Semanal',{weekly:{dueDate:reportDay,pending:true,overdueCount:3}});
    const early=row('Mensal',{monthly:{dueDate:'2027-01-02',pending:true,overdueCount:0}});
    window.dashboard={rows:[late,early],activity:[],payments:[]};
    window.TeamBullsTrainerIntelligenceData={...TeamBullsTrainerIntelligenceData,loadDashboard:async()=>structuredClone(dashboard)};
    return TeamBullsWorkflowSync.workQueue(true);
  });
  await page.addScriptTag({url:'/modules/trainer-command-center-v10_10_42.js'});
  await page.evaluate(()=>TeamBullsTrainerCommandCenter.refresh());
  const alert=page.locator('#tb-trainer-update-alert'),cards=page.locator('#tb-week-summary strong');
  await expect(alert).toContainText('Mensal · 02/01/2027');
  await expect(alert).toContainText('3 atualizações em atraso');
  await expect(cards.nth(1)).toHaveText('3');
  await page.evaluate(async()=>{
    TeamBullsTrainerIntelligenceData.loadDeepStudent=async()=>({
      ...dashboard.rows[0],reportCalendar:{date:reportDay,weekly:null,monthly:null},
      sessions:[],feedbacks:[],checkins:[],activity:[],payments:[]
    });
    await TeamBullsTrainerCommandCenter.deepAnalyze('Semanal');
  });
  await expect(cards.nth(1)).toHaveText('0');
  await page.evaluate(()=>TeamBullsTrainerCommandCenter.refresh());
  await expect(cards.nth(1)).toHaveText('3');
  expect(await page.evaluate(()=>TeamBullsTrainerCommandCenter.snapshot().analyses.find(a=>a.studentId==='Semanal').weeklyOverdue)).toBe(3);
  await page.evaluate(async()=>{
    reportDay='2027-01-01';
    dashboard.rows[0].reportCalendar={unavailable:true};
    dashboard.activityUnavailable=true;
    await TeamBullsWorkflowSync.workQueue();
    await TeamBullsTrainerCommandCenter.refresh();
  });
  await expect(alert).toContainText('Total em atraso ainda não confirmado');
  await expect(queue.locator('[data-work-count]')).toHaveText('Fila parcial');
  await expect(cards).toHaveText(['—','—','0','—']);
  await page.evaluate(()=>{
    dashboard={rows:[],activity:[],payments:[],activityUnavailable:true};
    return TeamBullsWorkflowSync.workQueue(true);
  });
  await expect(queue.locator('[data-work-count]')).toHaveText('Fila parcial');
  await expect(alert).toBeHidden();
  await page.evaluate(async()=>{
    dashboard={rows:[],activity:[],payments:[]};
    await TeamBullsWorkflowSync.workQueue(true);
    await TeamBullsTrainerCommandCenter.refresh();
  });
  await expect(queue.locator('[data-work-count]')).toHaveText('0 pendências');
  await expect(cards).toHaveText(['0','0','0','0']);
  await page.evaluate(()=>dispatchEvent(new CustomEvent('team-bulls-trainer-access-unavailable')));
  await expect(page.locator('#tb-radar-list')).toContainText('Acesso aos dados não confirmado');
  await expect(page.locator('#tb-week-summary')).toBeEmpty();
  await expect(page.locator('#tb-command-summary')).toBeEmpty();
  await expect(queue.locator('[data-work-count]')).toHaveText('Acesso não confirmado');
});
