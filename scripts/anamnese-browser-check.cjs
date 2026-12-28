/* Run with node scripts/anamnese-browser-check.cjs. Uses only synthetic local data. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const {chromium,webkit}=require(path.join(root,'tests/mobile/node_modules/playwright'));
const source=fs.readFileSync(path.join(root,'modules/intake-form-v10_10_80.js'),'utf8');
const css=fs.readFileSync(path.join(root,'styles_v10_10_9.css'),'utf8');
const app='<meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><link rel="stylesheet" href="/theme.css"><div id="app"><div id="screen-my-quest" class="screen active"><div class="content"><div id="mount"></div></div></div></div><script src="/setup.js"></script><script src="/anamnese.js"></script>';
const fixture="let CURRENT_USER,VIEW_STUDENT,auth={},AUTH_STATE_REVISION=0,MODE='cloud',calls=[],mode='missing',control,resolveFile;\nfunction account(uid,trainerId='t'){CURRENT_USER={role:'student',status:'active',uid,trainerId};auth.currentUser={uid};AUTH_STATE_REVISION++;window.dispatchEvent(new Event('team-bulls-runtime-state'));}\nfunction coach(){CURRENT_USER={role:'trainer',uid:'t'};auth.currentUser={uid:'t'};VIEW_STUDENT={uid:'a'};AUTH_STATE_REVISION++;window.dispatchEvent(new Event('team-bulls-runtime-state'));}\naccount('a');\nconst answers=Array.from({length:25},(_,i)=>({1:'teste@example.invalid',3:'20',4:'65,2',5:'169',6:'1',13:'7',24:'Sim!',25:'OK'})[i+1]||'Resposta fictícia');\nfunction mount(studentId='a',trainerId='t',read=false){\n  const options={studentId,trainerId,submit:async payload=>{\n    calls.push(payload);\n    if(mode==='missing')throw Error('lost');\n    return {confirmed:true,...payload,studentId:mode==='same'?studentId:'b'};\n  }};\n  if(read){\n    options.load=async()=>({studentId:mode==='foreign'?'b':studentId,trainerId,submissionId:'a'.repeat(32),version:1,answers,fileCount:1});\n    options.readFile=()=>new Promise(resolve=>{resolveFile=()=>resolve(new Blob(['file'],{type:'image/png'}));});\n  }\n  control=TeamBullsAnamnese.mount(document.getElementById('mount'),options);return control.ready;\n}";
async function launch(kind,width,theme){
  const browser=await kind.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width,height:810},isMobile:true,hasTouch:true});
    const errors=[];
    const startPage=async()=>{
      const tab=await context.newPage();
      tab.setDefaultTimeout(6000);
      tab.on('pageerror',e=>errors.push(e.message));
      await tab.route('**/*',r=>{
        if(r.request().url().startsWith('blob:https://anamnese.test/'))return r.continue();
        const file=new URL(r.request().url()).pathname;
        const [contentType,body]=({'/':['text/html',app],'/theme.css':['text/css',css],'/setup.js':['text/javascript',fixture],'/anamnese.js':['text/javascript',source]})[file]||[];
        return body&&new URL(r.request().url()).hostname==='anamnese.test'?r.fulfill({contentType,body}):r.abort();
      });
      await tab.goto('https://anamnese.test/');
      await tab.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      return tab;
    };
    const p=await startPage();
    const button=label=>p.getByRole('button',{name:label,exact:true});
    const field=n=>p.locator('[data-field="'+n+'"]');
    const step=async title=>{
      await p.getByRole('heading',{name:title,exact:true}).first().waitFor();
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    };
    const next=label=>button(label||'Continuar').click();
    const fill=async(a,b)=>{
      for(let n=a;n<=b;n++){
        if(n===24)await field(n).check();
        else await field(n).fill(({1:'teste@example.invalid',2:'Nome de teste',3:'20',4:'65,2',5:'169',13:'7',25:'ok'})[n]||'Resposta fictícia '+n);
      }
    };
    const pixel=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=12;const ctx=c.getContext('2d');ctx.fillStyle='#a51e20';ctx.fillRect(0,0,12,12);return c.toDataURL().split(',')[1];});
    const sample={name:'teste.png',mimeType:'image/png',buffer:Buffer.from(pixel,'base64')};
    assert.equal(await p.evaluate(()=>mount()),true);
    await next();await field(1).evaluate(e=>{if(e.getAttribute('aria-invalid')!=='true')throw Error('missing validation')});
    await fill(1,5);await next();await step('Objetivo e referências');
    await field(6).setInputFiles(Array(6).fill(sample));
    await p.locator('[data-error="6"]').getByText('Escolha até cinco imagens',{exact:false}).waitFor();
    await field(6).setInputFiles([sample,sample]);await button('Ver referência 2').waitFor();
    await button('Remover referência 2').click();
    await fill(7,7);await next();await step('Histórico e treinos');
    await p.reload();assert.equal(await p.evaluate(()=>mount()),true);
    await step('Histórico e treinos');await button('Voltar').click();await step('Objetivo e referências');
    assert.equal(await field(7).inputValue(),'Resposta fictícia 7');
    await button('Ver referência 1').click();await p.waitForFunction(()=>document.querySelector('.ta-preview img')?.naturalWidth>0||document.querySelector('.ta-preview')?.textContent.includes('imagem'),null,{timeout:3500});
    assert.equal(await p.locator('.ta-preview').textContent(),'');
    assert.equal(await p.locator('.ta-preview img').evaluate(e=>e.src.startsWith('blob:')),true);
    await next();await step('Histórico e treinos');await fill(8,14);await next();
    await step('Alimentação e saúde');await fill(15,19);await next();
    await step('Rotina e sono');await fill(20,23);await next();
    await step('Confirmações');await field(25).fill('não');await next('Conferir');
    assert.equal(await field(24).getAttribute('aria-invalid'),'true');
    await fill(24,25);await next('Conferir');await step('Confira antes de enviar');
    await context.setOffline(true);await button('Enviar anamnese').click();
    await p.getByText('Sem conexão.',{exact:false}).waitFor();assert.equal(await p.evaluate(()=>calls.length),0);
    await context.setOffline(false);
    await p.evaluate(()=>{const b=document.querySelector('.ta-primary');b.click();b.click();});
    await p.getByText('Não foi possível confirmar',{exact:false}).waitFor();
    assert.equal(await p.evaluate(()=>calls.length),1);
    assert(await p.evaluate(()=>TeamBullsAnamnese.validRecord(calls[0])&&calls[0].files[0].size>0));
    await p.reload();await p.evaluate(()=>mount());await step('Confira antes de enviar');
    await p.evaluate(()=>{mode='foreign';});await next('Enviar anamnese');
    await p.getByText('Não foi possível confirmar',{exact:false}).waitFor();
    const id=await p.evaluate(()=>calls[0].submissionId);
    await p.evaluate(()=>{mode='same';});await next('Enviar anamnese');await step('Anamnese recebida');
    assert.equal(await p.evaluate(()=>calls[1].submissionId),id);
    await p.reload();await p.evaluate(()=>mount());await step('Seus dados');
    assert.equal(await field(1).inputValue(),'');
    await field(2).fill('Versão A');await button('Guardar').click();await p.getByText('Rascunho salvo neste aparelho').waitFor();
    const other=await startPage();await other.evaluate(()=>mount());
    await field(2).fill('Versão B');await button('Guardar').click();await p.getByText('Rascunho salvo neste aparelho').waitFor();
    await other.locator('[data-field="2"]').fill('Versão em conflito');
    await other.getByRole('button',{name:'Guardar'}).click();await other.getByText('A anamnese mudou',{exact:false}).waitFor();
    await other.close();
    await p.evaluate(()=>{account('b');return mount('b');});await step('Seus dados');assert.equal(await field(2).inputValue(),'');
    await p.evaluate(()=>{account('a');return mount();});assert.equal(await field(2).inputValue(),'Versão B');
    await p.evaluate(()=>{account('a','z');return mount('a','z');});assert.equal(await field(2).inputValue(),'');
    await p.evaluate(()=>{account('a');return mount('a','t',true);});await step('Anamnese recebida');
    await p.getByText('Também há um rascunho',{exact:false}).waitFor();
    await button('Conferir rascunho local').click();await step('Rascunho neste aparelho');
    await p.getByText('Versão B',{exact:true}).waitFor();
    await button('Voltar à entrega').click();await step('Anamnese recebida');
    assert.equal(await p.locator('input').count(),0);
    await p.evaluate(()=>{coach();return mount('a','t',true);});await step('Anamnese recebida');
    assert.equal(await p.locator('textarea,input').count(),0);
    await button('Ver referência 1').click();
    await p.evaluate(()=>{VIEW_STUDENT={uid:'b'};dispatchEvent(new Event('team-bulls-runtime-state'));resolveFile();});
    assert.equal(await p.locator('.tb-anamnese').count(),0);
    await p.evaluate(()=>{coach();mode='foreign';return mount('a','t',true);});
    await p.getByText('Não foi possível abrir',{exact:false}).waitFor();
    assert.equal(await p.locator('input,h4').count(),0);
    assert.deepEqual(errors,[]);
    console.log('OK',kind.name(),width,theme,'25 campos, arquivos, rascunho, retomada, rede, conta, conflito, treinador.');
  }finally{await browser.close();}
}
(async()=>{
  const engine=process.env.INTAKE_ENGINE;
  assert(!engine||['chromium','webkit'].includes(engine));
  if(!engine||engine==='chromium')await launch(chromium,320,'dark');
  if(!engine||engine==='webkit')await launch(webkit,430,'light');
})().catch(error=>{console.error(error);process.exitCode=1;});
