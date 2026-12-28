import {test,expect} from '@playwright/test';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../../modules/student-offline-health-v10_10_73.js',import.meta.url),'utf8');

test('diagnóstico mede o acesso e a primeira ação sem guardar dados dos botões',async({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/timings-test',route=>route.fulfill({contentType:'text/html',body:`
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="team-bulls-build" content="10">
    <style>section:not(.active){display:none}</style>
    <section id="screen-auth" class="active"><button id="btn-login">Entrar</button></section>
    <section id="screen-home"><button id="first-action">Aluno de teste</button></section>
    <script>document.getElementById('btn-login').onclick=()=>{
      document.getElementById('screen-auth').classList.remove('active');
      document.getElementById('screen-home').classList.add('active');
    };</script>`}));
  await page.goto('/timings-test');
  await page.addScriptTag({content:source});
  const data=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('team-bulls-app-health-v1'))[0]);
  await page.locator('#btn-login').tap();
  await expect.poll(async()=>(await data()).loginCount).toBe(1);
  await page.locator('#first-action').tap();
  await page.locator('#first-action').tap();
  await expect.poll(async()=>(await data()).actionMs).toBeGreaterThan(0);
  const current=await data();
  expect(current.actionCount).toBe(1);
  expect(current.loginMs).toBeGreaterThan(0);
  expect(JSON.stringify(current)).not.toMatch(/aluno|first-action|btn-login|screen-|entrar/i);
  expect(errors).toEqual([]);
});
