import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../../modules/sync-health-v10_10_77.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../../styles_v10_10_9.css',import.meta.url),'utf8');
async function fixture(page,role='student'){
  await page.route('**/*',route=>route.request().isNavigationRequest()
    ?route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <div id="app"><div id="screen-trainer" class="screen active"><main class="content trainer-central-content">
      <nav id="tb-trainer-home-tabs" class="tb-hub-tabs"><button>Alunos</button></nav></main></div>
      <div id="student-report-outbox" hidden></div></div>`})
    :route.abort());
  await page.goto('http://127.0.0.1:43872/health-fixture/');
  await page.addStyleTag({content:css});
  await page.evaluate(role=>{
    const uid=role==='trainer'?'coach':'student1';
    const actor={uid,role,status:'active'};
    Object.assign(window,{
      MODE:'cloud',CURRENT_USER:actor,auth:{currentUser:{uid}},AUTH_STATE_REVISION:1,
      firebase:{firestore:{FieldValue:{serverTimestamp:()=>1234}}},
      showScreen:id=>{for(const screen of document.querySelectorAll('.screen'))screen.classList.toggle('active',screen.id===id);},
      goTrainer:()=>window.showScreen('screen-trainer'),writes:[],reads:[],deletions:[],
      localFreeMealDbFor:()=>({freeMealLogs:[{pendingSync:true,userId:'student1',photoKey:'private'}, {pendingSync:true,userId:'other'}]}),
      TeamBullsWorkflowStorage:{owner:()=>CURRENT_USER.uid,ready:async()=>true,list:async()=>[
        {owner:'student1',kind:'receipt',id:'report:w:1',source:'report',status:'retry-available'},
        {owner:'student1',kind:'delivery',id:'w:1',source:'report-outbox',status:'report-queued',payload:'private'},
        {owner:'student1',kind:'delivery',id:'q:2',source:'report-outbox',status:'report-blocked'},
        {owner:'student1',kind:'receipt',id:'report:q:3',source:'report',status:'confirmed'},
        {owner:'other',kind:'delivery',id:'q:4',source:'report-outbox',status:'report-queued'}
      ]},
      TeamBullsCloudDrafts:{summary:async()=>({pending:3,failed:1,answers:'private'})},
      TeamBullsSupportDiagnostics:{syncStats:()=>({sessions:{available:true,pending:2,failed:1},
        workouts:{available:true,pending:999999,failed:0},foods:{available:false,pending:2,failed:2}})}
    });
    const day=86400000;
    const device=(age,values={})=>{
      const data={updatedAt:{toMillis:()=>Date.now()-age}};
      for(const kind of ['reports','sets','workouts','foods','drafts','meals']){
        data[kind+'Pending']=0;data[kind+'Failed']=0;
      }
      return {data:()=>({...data,...values})};
    };
    const users=['Álvaro','Bia','Sem registro','Parcial','Erro de leitura','Antigo','Inativo','De outro treinador'];
    const data=[
      [device(0,{reportsPending:2}),device(1000,{draftsPending:1,draftsFailed:1}),device(day*2,{setsPending:85})],
      [device(0)],[],[device(0,{foodsFailed:-1})],null,[device(day*3),device(day*31)],[],[]
    ];
    window.db={
      collection:name=>{
        if(name==='users'){
          const query={where:()=>query,get:async()=>({docs:users.map((name,i)=>({id:'s'+i,data:()=>({
            name,role:'student',status:i===6?'inactive':'active',trainerId:i===7?'foreign':'coach'
          })}))})};
          return query;
        }
        if(name!=='studentSyncHealth')throw new Error(name);
        return {doc:owner=>({collection:name=>{
          if(name!=='devices')throw new Error(name);
          const query={
            doc:id=>({set:async values=>window.writes.push({owner,id,values})}),
            where:()=>query,limit:()=>query,orderBy:()=>query,
            get:async options=>{
              if(options.source!=='server')throw new Error('cache');
              window.reads.push(owner);
              if(owner==='student1')return {docs:[{id:'old',ref:'old'},{id:'revived',ref:'revived'}]};
              const docs=data[Number(owner.substring(1))];
              if(!docs)throw new Error('unavailable');
              return {docs};
            }
          };
          return query;
        }})};
      },
      runTransaction:handler=>handler({get:async ref=>device(ref==='old'?day*31:0),delete:ref=>deletions.push(ref)})
    };
  },role);
  await page.addScriptTag({content:source});
}

test('somente contagens da conta, deduplicação, retenção e retomada após a conexão',async({page})=>{
  await fixture(page);
  expect(await page.evaluate(()=>TeamBullsSyncHealth.open())).toBe(false);
  await expect(page.locator('#trainer-sync-health-entry')).toHaveCount(0);
  await page.evaluate(async()=>{await TeamBullsSyncHealth.publish();await TeamBullsSyncHealth.publish();});
  const writes=await page.evaluate(()=>window.writes);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toEqual({owner:'student1',id:expect.stringMatching(/^[a-f0-9]{32}$/),values:{
    updatedAt:1234,reportsPending:2,reportsFailed:1,draftsPending:3,draftsFailed:1,setsPending:2,setsFailed:1,
    workoutsPending:99999,workoutsFailed:0,foodsPending:-1,foodsFailed:-1,mealsPending:1,mealsFailed:0
  }});
  expect(await page.evaluate(()=>window.deletions)).toEqual(['old']);
  await page.context().setOffline(true);
  await page.evaluate(async()=>{TeamBullsCloudDrafts.summary=async()=>({pending:0,failed:0});await TeamBullsSyncHealth.publish();});
  expect(await page.evaluate(()=>writes.length)).toBe(1);
  await page.context().setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>page.evaluate(()=>writes.length),{timeout:9500}).toBe(2);
  expect(await page.evaluate(()=>writes[1].id===writes[0].id&&writes[1].values.draftsPending===0)).toBe(true);
});

test('o envio em andamento é descartado se a conta ou sessão mudar',async({page})=>{
  await fixture(page);
  expect(await page.evaluate(async()=>{
    TeamBullsCloudDrafts.summary=async()=>{AUTH_STATE_REVISION++;return {pending:9,failed:0};};
    return TeamBullsSyncHealth.publish();
  })).toBe(false);
  expect(await page.evaluate(()=>writes)).toEqual([]);
});

test('o treinador distingue falhas, leituras antigas e parciais de filas vazias',async({page})=>{
  await fixture(page,'trainer');
  await page.locator('#trainer-sync-health-entry').click();
  const cards=page.locator('.sh-student');
  await expect(cards).toHaveCount(6);
  expect(await page.evaluate(()=>reads.sort())).toEqual(['s0','s1','s2','s3','s4','s5']);
  expect(await page.evaluate(()=>TeamBullsSyncHealth.publish())).toBe(false);
  await expect(cards.first()).toContainText('Álvaro');
  await expect(cards.first()).toContainText('Pendentes 3 · Falhas 1');
  await expect(cards.filter({hasText:'Bia'})).toContainText('Em dia');
  await expect(cards.filter({hasText:'Antigo'})).toContainText('Desatualizado');
  await expect(cards.filter({has:page.getByText('Parcial',{exact:true})})).toContainText('Dados parciais');
  await expect(cards.filter({has:page.getByText('Sem registro',{exact:true})})).toContainText('Sem dados');
  await expect(cards.filter({hasText:'Erro de leitura'})).toHaveCount(1);
  await cards.first().locator('summary').click();
  await expect(page.locator('.sh-device')).toHaveCount(3);
  await expect(page.locator('.sh-device').last()).toContainText('leitura antiga');
  expect(await page.locator('.sh-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.locator('.sh-stats button').nth(1).click();
  await expect(cards).toHaveCount(1);
  await page.locator('.sh-stats button').first().click();
  await page.getByRole('searchbox').fill('alvaro');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button',{name:'Voltar para alunos'}).click();
  await expect(cards).toHaveCount(0);
});

test('saída da conta do treinador apaga o painel e não deixa os dados acessíveis ao aluno',async({page})=>{
  await fixture(page,'trainer');
  await page.evaluate(()=>TeamBullsSyncHealth.open());
  await expect(page.locator('.sh-student')).toHaveCount(6);
  await page.evaluate(()=>{
    CURRENT_USER={uid:'student1',role:'student',status:'active'};
    auth.currentUser={uid:'student1'};AUTH_STATE_REVISION++;
    window.dispatchEvent(new Event('team-bulls-runtime-state'));
  });
  await expect(page.locator('#trainer-sync-health-entry,.sh-student')).toHaveCount(0);
  expect(await page.evaluate(()=>TeamBullsSyncHealth.open())).toBe(false);
});
