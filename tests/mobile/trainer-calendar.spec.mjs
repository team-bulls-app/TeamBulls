import {test,expect} from '@playwright/test';
import fs from 'node:fs';
const read=file=>fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const core=read('app_v10_10_9_core.js');
const calendar=read('modules/trainer-calendar-v10_10_77.js');
const fn=name=>{
  const source=core.slice(core.indexOf('function '+name+'(')),line=source.split('\n')[0].trim();
  return line.endsWith('}')?line:source.slice(0,source.indexOf('\n}')+2);
};

async function setup(page){
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box} .screen:not(.active){display:none}</style><div id="app"><section class="screen active" id="screen-trainer"><div id="tb-trainer-home-tabs"></div></section></div>');
  await page.addScriptTag({content:'let reportDayFormatter;\n'+[
    'parseCivilDate','validIsoDate','addDaysIso','v104DateDiffDays','protocolReviewInterval','v109ProtocolState',
    'reportTimestampMillis','reportDateFromTimestamp','reportDeliveryDate','reportTimelineDate'
  ].map(fn).join('\n')});
  await page.evaluate(()=>{
    const student={role:'student',status:'active',trainerId:'coach'};
    const first={studentId:'a',trainerId:'coach'},second={studentId:'b',trainerId:'coach'};
    Object.assign(window,{
      MODE:'cloud',CURRENT_USER:null,auth:{currentUser:null},failures:[],reads:[],reportToday:()=> '2026-12-16',
      stableEntityId:(prefix,key)=>prefix+key,computeCheckinRequest:()=>null,withTimeout:promise=>promise,
      showScreen:id=>document.querySelectorAll('.screen').forEach(node=>node.classList.toggle('active',node.id===id)),
      goTrainer:()=>showScreen('screen-trainer'),viewStudent:id=>{window.opened=id;},
      records:{
        users:{a:{...student,name:'Ana <Teste>'},b:{...student,name:'Bruno'},c:{...student,name:'Inativo',status:'inactive'},
          d:{...student,name:'Outra conta',trainerId:'other'},e:{...student,name:'Sem confirmação',status:null}},
        protocolReviewSchedules:{a:{...first,startDate:'2026-11-12',intervalWeeks:4,lastCompletedCycle:0}},
        checkinSchedules:{a:{studentId:'a',nextDueDate:'2026-12-13',enabled:true,intervalDays:7},b:{studentId:'b',nextDueDate:'2026-12-19',enabled:true,intervalDays:7}},
        questionnaires:{
          m:{...first,reportType:'monthly',dueDate:'2026-12-10',answered:false},
          x:{...second,answered:false,createdAt:'2026-12-08'},
          c:{...second,cancelledAt:'2026-12-01',createdAt:'2026-12-02'},
          bad:{...second,trainerId:'other',answered:true,answeredAt:'2026-12-03'}
        },
        weeklyCheckins:{w:{studentId:'b',requestKey:'scheduled:2026-12-12',createdAt:{seconds:Date.parse('2026-12-13T01:30:00Z')/1000},submittedDate:'2026-12-01',answers:['sigilo']}},
        payments:{
          old:{...first,validFrom:'2026-11-01',nextDueDate:'2026-12-01'},current:{...first,validFrom:'2026-12-05',nextDueDate:'2026-12-29'},
          other:{...first,trainerId:'other',validFrom:'2026-12-09',nextDueDate:'2026-12-11'},
          inactive:{...first,studentId:'c',validFrom:'2026-12-04',nextDueDate:'2026-12-20'}
        }
      }
    });
    function query(name,id='',where=[]){
      return {
        where:(key,op,value)=>query(name,id,[...where,[key,value,op]]),
        doc:key=>query(name,key),
        collection:key=>query(key),
        async get({source}){
          reads.push({name,id,where,source});
          if(window.gate)await window.gate;
          if(failures.includes(name))throw new Error('offline');
          if(window.denied===name)throw Object.assign(new Error('negado'),{code:'permission-denied'});
          const metadata={hasPendingWrites:window.pending===name};
          if(id)return {metadata,exists:!!records[name][id],data:()=>records[name][id]};
          return {metadata,docs:Object.entries(records[name]).filter(([key,row])=>where.every(([field,value,op])=>{
            const actual=field==='__name__'?key:row[field];
            return op==='in'?value.includes(actual):actual===value;
          })).map(([id,row])=>({id,data:()=>row}))};
        }
      };
    }
    window.db={collection:query};
  });
  for(const module of ['monthly-report-cycle-v10_10_59','weekly-report-integrity-v10_10_58']){
    await page.addScriptTag({content:read('modules/'+module+'.js')});
  }
  await page.evaluate(()=>{CURRENT_USER={uid:'coach',role:'trainer'};auth.currentUser={uid:'coach'};});
  await page.addScriptTag({content:calendar});
}

test('agenda unificada usa entregas oficiais, mantém prioridades e filtra a carteira',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await setup(page);
  await page.locator('#trainer-calendar-entry').click();
  const agenda=page.locator('.tc-agenda');
  await expect(agenda).toContainText('Relatório mensal');
  await expect(agenda).toContainText('Revisão do protocolo');
  await expect(agenda).toContainText('Relatório extra solicitado');
  await expect(agenda).toContainText('Pagamento · início da vigência');
  await expect(agenda).toContainText('Ana <Teste>');
  await expect(agenda).not.toContainText(/Outra conta|Inativo|sigilo/);
  await expect(page.locator('.tc-agenda h3')).toHaveText(['05/12/2026','08/12/2026','10/12/2026','12/12/2026','19/12/2026','29/12/2026']);
  await expect(page.locator('[data-tc-person] option')).toHaveCount(3);
  await expect(page.locator('[data-tc-action="late"]')).toHaveText('Atrasos (2)');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.evaluate(()=>reads.every(item=>item.source==='server'))).toBe(true);
  await page.locator('[data-tc-kind="due"]').click();
  await expect(agenda.locator('button')).toHaveCount(1);
  await expect(agenda).toContainText('Vencimento do plano');
  await page.locator('[data-tc-kind="all"]').click();
  await page.locator('[data-tc-person]').selectOption('a');
  await expect(agenda).not.toContainText(/Bruno|Relatório semanal/);
  await page.locator('[data-tc-day="2026-12-10"]').click();
  await expect(agenda.locator('button')).toHaveCount(2);
  await page.locator('[data-tc-action="month"]').click();
  await page.evaluate(()=>Object.assign(records.questionnaires.m,{answered:true,submittedDate:'2026-12-10',answeredAt:'2026-12-15'}));
  await page.locator('[data-tc-refresh]').click();
  await expect(agenda).toContainText('Mensal entregue');
  await expect(agenda).toContainText('Relatório semanal');
  await expect(agenda.locator('h3')).toHaveText(['05/12/2026','10/12/2026','15/12/2026','22/12/2026','29/12/2026']);
  await page.locator('[data-tc-action="next"]').click();
  await expect(agenda).toContainText('12/01/2027');
  await expect(agenda).toContainText('Relatório mensal');
  await page.locator('[data-tc-action="late"]').click();
  await expect(agenda.locator('button')).toHaveCount(1);
  await agenda.locator('button').click();
  expect(await page.evaluate(()=>window.opened)).toBe('a');
  await page.locator('[data-tc-back]').click();
  await expect(page.locator('[data-tc-body]')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('falhas de leitura são parciais e respostas atrasadas não atravessam a sessão',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{failures.push('questionnaires','payments');});
  await page.locator('#trainer-calendar-entry').click();
  await expect(page.locator('[data-tc-status]')).toContainText('Dados incompletos');
  await expect(page.locator('.tc-agenda')).toContainText('Revisão do protocolo');
  await expect(page.locator('.tc-agenda')).not.toContainText(/Relatório semanal|Vencimento/);
  await page.evaluate(()=>{failures=[];window.gate=new Promise(resolve=>{window.release=resolve;});});
  await page.locator('[data-tc-refresh]').click();
  await page.evaluate(()=>{
    auth.currentUser={uid:'a'};CURRENT_USER={uid:'a',role:'student'};
    window.dispatchEvent(new Event('team-bulls-runtime-state'));window.release();
  });
  await expect(page.locator('#trainer-calendar-entry')).toBeHidden();
  await expect(page.locator('[data-tc-body]')).toBeEmpty();
  await expect(page.locator('[data-tc-person] option')).toHaveCount(0);
  expect(await page.evaluate(()=>TeamBullsTrainerCalendar.open())).toBe(false);
  expect(await page.evaluate(()=>{CURRENT_USER={uid:'coach',role:'trainer'};return TeamBullsTrainerCalendar.open();})).toBe(false);
});

test('Hoje e a retomada da aba acompanham a virada do dia e do ano sem perder o filtro',async({page})=>{
  await setup(page);
  await page.evaluate(()=>TeamBullsTrainerCalendar.open());
  await page.locator('[data-tc-kind="due"]').click();
  const today=page.locator('[data-tc-action="today"]'),late=page.locator('[data-tc-action="late"]');
  await expect(late).toHaveText('Atrasos (0)');
  await page.evaluate(()=>{window.reportToday=()=>'2026-12-31';});
  await today.click();
  await expect(page.locator('.tc-agenda h2')).toHaveText('31/12/2026');
  await expect(late).toHaveText('Atrasos (1)');
  await expect(page.locator('[data-tc-refresh]')).toBeEnabled();
  await page.evaluate(()=>{
    window.reportToday=()=>'2027-01-01';
    records.payments.current.nextDueDate='2027-01-01';
    window.dispatchEvent(new Event('pageshow'));
  });
  await expect(page.locator('.tc-agenda h2')).toHaveText('01/01/2027');
  await expect(page.locator('[aria-current="date"]')).toHaveAttribute('data-tc-day','2027-01-01');
  await expect(page.locator('.tc-agenda')).toContainText('Vencimento do plano');
  await expect(late).toHaveText('Atrasos (0)');
  await expect(page.locator('[data-tc-kind="due"]')).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>{
    const count=reads.length;
    window.dispatchEvent(new Event('pageshow'));
    return reads.length-count;
  })).toBe(0);
});

test('a consulta iniciada na véspera é refeita se a data mudar durante a leitura',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    window.gate=new Promise(resolve=>{window.release=resolve;});
    void TeamBullsTrainerCalendar.open();
  });
  await page.evaluate(()=>{
    window.reportToday=()=>'2026-12-17';
    document.dispatchEvent(new Event('visibilitychange'));
    window.release();
  });
  await expect(page.locator('[aria-current="date"]')).toHaveAttribute('data-tc-day','2026-12-17');
  expect(await page.evaluate(()=>reads.filter(item=>item.name==='users').length)).toBe(2);
});

test('um único prazo de hoje preserva a quantidade de semanas vencidas da ficha',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    records.weeklyCheckins={};
    records.checkinSchedules.b.nextDueDate='2026-12-02';
    return TeamBullsTrainerCalendar.open();
  });
  await page.locator('[data-tc-person]').selectOption('b');
  await page.locator('[data-tc-kind="report"]').click();
  const late=page.locator('[data-tc-action="late"]');
  await expect(late).toHaveText('Atrasos (2)');
  await late.click();
  await expect(page.locator('.tc-agenda button')).toHaveCount(1);
  await expect(page.locator('.tc-agenda h3')).toHaveText('Hoje · 16/12/2026');
  await expect(page.locator('.tc-agenda button')).toContainText('Relatório semanal · 2 em atraso');
  await page.evaluate(()=>{window.pending='questionnaires';});
  await page.locator('[data-tc-refresh]').click();
  await expect(late).toHaveText('Atrasos (?)');
  await expect(page.locator('.tc-agenda')).toContainText('Contagem parcial');
  await expect(page.locator('.tc-agenda')).not.toContainText(/Relatório semanal|Nenhum evento/);
  await page.evaluate(()=>{window.pending='';});
  await page.locator('[data-tc-refresh]').click();
  await expect(late).toHaveText('Atrasos (2)');
});

test.describe('agenda consultada de outro fuso',()=>{
  test.use({timezoneId:'Pacific/Auckland'});
  test('mensal liberado antes do prazo, entrega em Brasília e perda de vínculo em lote',async({page})=>{
    await setup(page);
    await page.evaluate(()=>{
      window.firebase={firestore:{FieldPath:{documentId:()=>'__name__'}}};
      window.reportToday=()=>'2027-01-28';
      records.protocolReviewSchedules.a.startDate='2027-01-01';
      Object.assign(records.questionnaires.m,{dueDate:'2027-01-31',earlyReleaseAt:'2027-01-28T12:00:00Z'});
      return TeamBullsTrainerCalendar.open();
    });
    await page.locator('[data-tc-person]').selectOption('a');
    await page.locator('[data-tc-kind="report"]').click();
    const agenda=page.locator('.tc-agenda'),refresh=page.locator('[data-tc-refresh]');
    await expect(agenda.locator('button')).toHaveCount(1);
    await expect(agenda).toContainText('Relatório mensal');
    await expect(agenda).toContainText('Liberado');
    await expect(agenda.locator('h3')).toHaveText('31/01/2027');
    expect(await page.evaluate(()=>reads.filter(row=>row.where[0]?.[2]==='in').length)).toBe(4);
    await page.evaluate(()=>{
      Object.assign(records.questionnaires.m,{answered:true,answeredAt:'2027-01-29T01:10:00Z',submittedDate:'2027-01-07'});
    });
    await refresh.click();
    await expect(agenda).toContainText('Mensal entregue');
    await expect(agenda.locator('h3')).toHaveText('Hoje · 28/01/2027');
    await page.locator('[data-tc-action="next"]').click();
    await expect(agenda.locator('h3')).toHaveText(['04/02/2027','28/02/2027']);
    await page.evaluate(()=>{window.denied='checkinSchedules';});
    await refresh.click();
    await expect(page.locator('[data-tc-status]')).toContainText('Não foi possível');
    await expect(page.locator('[data-tc-body]')).toBeEmpty();
    await expect(page.locator('[data-tc-person] option')).toHaveCount(0);
    await page.evaluate(()=>{window.denied='';delete records.users.a;});
    await refresh.click();
    await expect(page.locator('[data-tc-person] option')).toHaveCount(2);
    await expect(page.locator('[data-tc-person]')).not.toContainText('Ana');
    await expect(agenda).not.toContainText('Ana');
  });
});
