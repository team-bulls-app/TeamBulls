import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const read=file=>fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const html=read('index.html');
const links=html.match(/<link href="(?:assets\/fonts\/team-bulls|styles_v10_10_9)\.css\?[^"]+" rel="stylesheet"\/>/g);
const training=read('modules/student-training-calendar-v10_10_70.js');
const dynamic=training.split("const style=document.createElement('style');style.textContent=`")[1].split('`;document.head.appendChild(style);')[0];
function source(name,next){
  const start=training.indexOf('function '+name+'(');
  const end=training.indexOf('function '+next+'(',start);
  if(start<0||end<start)throw Error(name);
  return training.slice(start,end);
}
const fixture=vm.createContext({exerciseResultUnit:()=> 'reps',prescribedRangeLabel:()=> '8–10',escapeHtml:s=>s});
vm.runInContext(source('guidedPrescription','guidedVideo')+source('guideButton','guidedRestKey'),fixture);
const metrics=fixture.guidedPrescription({},1,{rx:{sets:[{},{},{},{}]}});
const brand=html.match(/<div class="header-title tb-brand">TEAM .*?<\/div>/)[0];

test('tipografia local dos dois temas mantém nome, metas e carga legíveis',async({page},info)=>{
  expect(links).toHaveLength(2);
  const missing=[];
  const sample=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    ${links.join('')}<style>${dynamic}</style>
    <div id="app"><div id="screen-home" class="screen active tb-home-v2">
    <div class="header">${brand}</div>
    <section class="home-daily-summary" id="home-daily-summary"><div class="student-guided-card">
    <div class="student-guided-heading"><div><p class="student-guided-state">Treino em andamento</p><strong>Treino A</strong></div><span>Semana 3</span></div>
    <div class="student-guided-progress"><p>Exercício 2 de 6</p><progress value="1" max="6"></progress></div>
    <div class="student-guided-step"><h3>Supino reto</h3>${metrics}
    <div class="student-guided-record"><strong>Série 2 de 4</strong><span>Última carga · <strong>42,5 kg</strong> · 28/12</span></div>
    <div class="student-guided-instruction-box"><strong>Orientação do treinador</strong><p class="student-guided-instructions">Controle a descida da barra e faça uma pausa curta antes de subir.</p></div>
    <div class="student-guided-actions student-guided-primary">${fixture.guideButton('Registrar série','registerGuided()',true)}${fixture.guideButton('Próximo exercício','finishExercise()')}</div>
    </div></div></section></div></div></html>`;
  await page.route('**/*',route=>{
    const file=new URL(route.request().url()).pathname.slice(1);
    if(file==='preview')return route.fulfill({contentType:'text/html; charset=utf-8',body:sample});
    if(file==='styles_v10_10_9.css'||/^assets\/fonts\/[a-z0-9-]+\.(css|woff2)$/.test(file)){
      return route.fulfill({path:fileURLToPath(new URL('../../'+file,import.meta.url)),contentType:file.endsWith('.css')?'text/css':'font/woff2'});
    }
    if(route.request().resourceType()==='font')missing.push(file);
    return route.abort();
  });
  await page.goto('/preview');
  const original=page.viewportSize();
  for(const theme of ['dark','light']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    for(const [width,scale] of [[original.width,1],[320,1.35]]){
      await page.setViewportSize({width,height:original.height});
      const metrics=await page.evaluate(async scale=>{
        const q=s=>document.querySelector(s);
        document.documentElement.style.setProperty('--font-scale',scale);
        q('h3').textContent=scale===1?'Supino reto':'Extensão de tríceps unilateral com halter acima da cabeça';
        document.body.getBoundingClientRect();
        await document.fonts.ready;
        const measure=s=>{
          const e=q(s),style=getComputedStyle(e);
          return [style.fontFamily.split(',')[0].replace(/['"]/g,''),parseFloat(style.fontSize)];
        };
        return {
          fonts:Array.from(document.fonts).filter(f=>f.status==='loaded').map(f=>f.family.replace(/['"]/g,'')),
          brand:measure('.tb-brand'),title:measure('h3'),text:measure('.student-guided-instructions'),
          target:measure('dd'),last:measure('.student-guided-record span strong'),action:measure('.btn-primary'),
          overflow:[...document.querySelectorAll('#app, #app *')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className||n.tagName),
          button:q('.btn-primary').getBoundingClientRect().height
        };
      },scale);
      expect(metrics.fonts).toEqual(expect.arrayContaining(['Barlow','Rubik Dirt','Big Shoulders Stencil','DM Mono']));
      expect(metrics.brand[0]).toBe('Rubik Dirt');
      expect(metrics.title[0]).toBe('Big Shoulders Stencil');
      expect(metrics.action[0]).toBe('Big Shoulders Stencil');
      expect(metrics.text[0]).toBe('Barlow');
      expect(metrics.last[0]).toBe('DM Mono');
      expect(metrics.target[0]).toBe('DM Mono');
      for(const size of [metrics.title[1],metrics.target[1]]){
        expect(size/scale).toBeGreaterThanOrEqual(18.9);
        expect(size/scale).toBeLessThanOrEqual(22.1);
      }
      expect(metrics.button).toBeGreaterThanOrEqual(44);
      expect(metrics.overflow).toEqual([]);
      if(process.env.TB_PREVIEW&&scale===1)await page.locator('#screen-home').screenshot({path:info.outputPath('treino-'+theme+'.png'),animations:'disabled',scale:'css'});
    }
  }
  // O painel reutiliza a marca do aluno, mas tem um cabeçalho e ações próprios.
  const trainer=html.slice(html.indexOf('<div class="screen" id="screen-trainer">'),html.indexOf('<details id="tb-work-queue"'));
  await page.evaluate(markup=>{
    document.documentElement.style.setProperty('--font-scale','1');
    document.querySelector('#app').innerHTML=markup;
    document.querySelector('#screen-trainer').classList.add('active');
  },trainer);
  for(const width of [original.width,1280]){
    await page.setViewportSize({width,height:original.height});
    for(const theme of ['dark','light']){
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);
      const header=page.locator('#screen-trainer .header-title');
      await expect(header).toHaveCSS('font-family',/Rubik Dirt/);
      const heading=page.locator('#trainer-central-title');
      await expect(heading).toHaveCSS('font-family',/Big Shoulders Stencil/);
      expect(await heading.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  expect(missing).toEqual([]);
});
