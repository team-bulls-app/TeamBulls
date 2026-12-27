/* Local integration. Real screen markup, bridge, lazy UI, IndexedDB and JPEG conversion.
   Only authentication, server operations and unrelated navigation are synthetic. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const {chromium,webkit}=require(path.join(root,'tests/mobile/node_modules/playwright'));
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r/g,'');
const html=read('index.html'),app=read('app_v10_10_9_core.js');
const parts=html.match(/<section data-tb-intake[^>]*>[\s\S]*?<\/section>/g)||[];
assert.equal(parts.length,2);
const pageMarkup='<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<link rel="stylesheet" href="/styles.css"><div id="app">'+
  '<div id="screen-my-quest" class="screen active"><div class="content">'+parts[0]+'</div></div>'+
  '<div id="screen-ts-quest" class="screen"><div class="content">'+parts[1]+'</div></div>'+
  '</div><script src="/fixture.js"></script><script src="/modules/intake-v10_10_80.js"></script>';
function extract(start,end){
  const from=app.indexOf(start),to=app.indexOf(end,from+1);
  assert(from>=0&&to>from,start);return app.slice(from,to);
}
const shared=extract('function dataUrlToBlob(','function blobToDataUrl(')+
  extract('function withTimeout(','function isFirestoreClientInternalFailure(')+
  extract('async function decodeImageForCompression(','async function buildProgressPhotoVariants(');

function setup(){
  const qa=window.qa={rows:new Map(),reads:[],commits:0,mode:'ok',release:null,trace:[]};
  window.MODE='cloud';
  window.auth={currentUser:{uid:'aluno-a'}};
  window.AUTH_STATE_REVISION=1;
  window.CURRENT_USER={role:'student',status:'active',uid:'aluno-a',trainerId:'t'};
  window.VIEW_STUDENT=null;
  window.showToast=()=>{qa.trace.push('toast');};
  window.openReportPhotoGuide=()=>{qa.guide=true;};
  window.firebase={firestore:{FieldValue:{serverTimestamp:()=>({seconds:1800000000})}}};
  const key=uid=>'users/'+uid+'/intakeV1/t';
  qa.key=key;
  qa.switch=(uid,coach=false)=>{
    CURRENT_USER=coach?{uid:'t',role:'trainer'}:{role:'student',uid,status:'active',trainerId:'t'};
    // Match both viewStudent implementations, where trainerId may be absent.
    VIEW_STUDENT=coach?{uid,name:'Exemplo',email:'',status:'active'}:null;
    auth.currentUser={uid:CURRENT_USER.uid};AUTH_STATE_REVISION++;
    document.getElementById('screen-my-quest').classList.toggle('active',!coach);
    document.getElementById('screen-ts-quest').classList.toggle('active',coach);
    window.dispatchEvent(new Event('team-bulls-runtime-state'));
  };
  const collection=name=>({doc:id=>reference(name+'/'+id)});
  const reference=path=>({
    path,collection:name=>collection(path+'/'+name),
    async get(options){
      qa.reads.push({path,source:options?.source});
      if(qa.pause){
        qa.pause=false;
        await new Promise(resolve=>{qa.release=resolve;});
        qa.release=null;
      }
      if(qa.deny)throw Error('permission-denied');
      const data=qa.rows.get(path);
      return {exists:!!data,metadata:{fromCache:!!data&&qa.mode==='cached',hasPendingWrites:!!data&&qa.mode==='pending'},data:()=>structuredClone(data)};
    }
  });
  window.db={collection,batch(){
    const updates=[];
    return {set(ref,data){updates.push([ref.path,data]);},async commit(){
      qa.commits++;
      if(qa.mode==='failed')throw Error('network');
      for(const [id,data] of updates)qa.rows.set(id,structuredClone(data));
      const name=updates[0][0];
      if(qa.mode==='swapped'){
        const one=qa.rows.get(name+'/references/1'),two=qa.rows.get(name+'/references/2');
        [one.image,two.image]=[two.image,one.image];
      }
      if(qa.mode==='lost')throw Error('acknowledgement-lost');
    }};
  }};
  qa.draft=uid=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('team-bulls-anamnese-v1');
    open.onerror=()=>reject(Error('draft-unavailable'));
    open.onsuccess=()=>{
      const db=open.result;
      const req=db.transaction('forms').objectStore('forms').get([uid,'t',1]);
      req.onsuccess=()=>resolve(req.result?.submissionId||null);
      req.onerror=()=>reject(Error('read'));
      db.close();
    };
  });
  // Use distinct pixels so swapped media cannot be confirmed by count alone.
  qa.images=()=>{
    const files=new DataTransfer();
    for(const [w,h,color] of [[1600,800,'#a51e20'],[320,240,'#efffdd']]){
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,w,h);
      const bytes=Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),ch=>ch.charCodeAt(0));
      files.items.add(new File([bytes],'sample-'+w+'.png',{type:'image/png'}));
    }
    const input=document.querySelector('[data-field="6"]');input.files=files.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  };
  qa.fill=()=>{
    const sample={1:'a@example.invalid',3:'29',4:'63,5',5:'170',13:'7',25:'ok'};
    for(const field of document.querySelectorAll('[data-field]')){
      const n=Number(field.dataset.field);
      if(n===6)continue;
      if(n===24)field.checked=true;
      else field.value=sample[n]||'Resposta fictícia '+n;
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }
  };
}
const sources={
  '/':['text/html',pageMarkup],'/styles.css':['text/css',read('styles_v10_10_9.css')],
  '/fixture.js':['text/javascript',shared+'\n('+setup.toString()+')();'],
  '/modules/intake-v10_10_80.js':['text/javascript',read('modules/intake-v10_10_80.js')],
  '/modules/intake-form-v10_10_80.js':['text/javascript',read('modules/intake-form-v10_10_80.js')]
};
async function run(engine,width,theme){
  const browser=await engine.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width,height:850},hasTouch:true,isMobile:true});
    const errors=[],requests=[];
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.protocol==='blob:'&&url.origin==='https://intake.test')return route.continue();
      const item=url.origin==='https://intake.test'&&sources[url.pathname];
      if(!item)return route.abort();
      requests.push(url.pathname);
      return route.fulfill({contentType:item[0],body:item[1]});
    });
    await page.goto('https://intake.test/');
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    const toggle=page.locator('.screen.active [data-tb-intake]>button');
    const stage=async title=>page.getByRole('heading',{name:title,exact:true}).first().waitFor();
    const button=label=>page.getByRole('button',{name:label,exact:true});
    const draft=uid=>page.evaluate(uid=>qa.draft(uid),uid);
    const change=(uid,coach=false)=>page.evaluate(([uid,coach])=>qa.switch(uid,coach),[uid,coach]);
    const fill=async()=>{
      await toggle.click();
      for(const title of ['Seus dados','Objetivo e referências','Histórico e treinos','Alimentação e saúde','Rotina e sono','Confirmações']){
        await stage(title);
        if(title==='Objetivo e referências'){
          await page.evaluate(()=>qa.images());await button('Ver referência 2').waitFor();
        }
        await page.evaluate(()=>qa.fill());
        await page.locator('.ta-primary').click();
      }
      await stage('Confira antes de enviar');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    };
    const retry=async mode=>{
      await page.evaluate(mode=>{qa.mode=mode;},mode);
      await button('Enviar anamnese').click();
      await page.waitForFunction(()=>!document.querySelector('.tb-anamnese')?.hasAttribute('aria-busy'));
      await page.getByText('Não foi possível confirmar',{exact:false}).waitFor();
      assert.equal(await page.locator('.ta-primary:enabled').count(),1);
    };
    assert(!requests.some(name=>name.includes('intake-form')));
    assert.equal(await page.evaluate(()=>qa.reads.length),0);

    // Commit not received. Closing and reopening retains the exact local copy.
    await fill();
    const first=await draft('aluno-a');assert.match(first,/^[a-f0-9]{32}$/);
    await retry('failed');assert.equal(await draft('aluno-a'),first);
    await toggle.click();await page.locator('.tb-anamnese').waitFor({state:'detached'});
    await toggle.click();await stage('Confira antes de enviar');
    assert.equal(await draft('aluno-a'),first);
    // Server committed, request rejected locally. Confirm body and both JPEGs without a second batch.
    await page.evaluate(()=>{qa.mode='lost';const b=document.querySelector('.ta-primary');b.click();b.click();});
    await stage('Anamnese recebida');
    assert.equal(await draft('aluno-a'),null);
    assert.deepEqual(await page.evaluate(id=>{
      const name=qa.key('aluno-a'),form=qa.rows.get(name);
      const files=[1,2].map(n=>qa.rows.get(name+'/references/'+n));
      return [qa.commits,qa.rows.size,form.submissionId===id,form.answers.length,form.answers[5],
        files.every(f=>f.submissionId===id&&f.image.startsWith('data:image/jpeg;base64,')&&f.image.length<=500000),
        files[0].image!==files[1].image,qa.reads.every(r=>r.source==='server')];
    },first),[2,3,true,25,'2',true,true,true]);

    // Divergent server references after commit. Retrying must check position, record and server source.
    await change('aluno-b');await fill();
    const second=await draft('aluno-b');
    await retry('swapped');assert.equal(await draft('aluno-b'),second);
    await retry('ok');assert.equal(await draft('aluno-b'),second);
    await page.evaluate(()=>{
      const name=qa.key('aluno-b');
      const one=qa.rows.get(name+'/references/1'),two=qa.rows.get(name+'/references/2');
      [one.image,two.image]=[two.image,one.image];
      qa.rows.get(name).answers[6]='Versão diferente';
    });
    await retry('ok');assert.equal(await draft('aluno-b'),second);
    await page.evaluate(()=>{qa.rows.get(qa.key('aluno-b')).answers[6]='Resposta fictícia 7';});
    for(const mode of ['cached','pending']){await retry(mode);assert.equal(await draft('aluno-b'),second);}
    assert.equal(await page.evaluate(()=>qa.commits),3);
    await page.evaluate(()=>{qa.mode='ok';});
    await button('Enviar anamnese').click();await stage('Anamnese recebida');
    assert.equal(await draft('aluno-b'),null);
    assert.equal(await page.evaluate(()=>qa.commits),3);

    // Session change during the pre-commit read clears the UI and prevents writes in the new account.
    await change('aluno-c');await fill();const third=await draft('aluno-c');
    await page.evaluate(()=>{qa.pause=true;});await button('Enviar anamnese').click();
    await page.waitForFunction(()=>!!qa.release);
    await page.evaluate(()=>{qa.switch('aluno-d');qa.release();});
    await page.waitForFunction(()=>!qa.release);
    assert.equal(await page.locator('.tb-anamnese').count(),0);
    assert.equal(await draft('aluno-c'),third);assert.equal(await draft('aluno-d'),null);
    assert.equal(await page.evaluate(()=>qa.commits),3);

    // The assigned trainer has a read-only view. Decode only the selected optimized photo.
    await change('aluno-a',true);
    await page.evaluate(()=>{qa.reads=[];});
    await toggle.click();await stage('Anamnese recebida');
    assert.equal(await page.locator('.tb-anamnese :is(textarea,input)').count(),0);
    assert.equal(await page.evaluate(()=>qa.reads.length),1);
    await button('Ver referência 1').click();
    await page.waitForFunction(()=>document.querySelector('.ta-preview img')?.naturalWidth===1200);
    assert.equal(await page.evaluate(()=>document.querySelector('.ta-preview img').naturalHeight),600);
    await page.evaluate(()=>{qa.pause=true;});await button('Ver referência 2').click();
    await page.waitForFunction(()=>!!qa.release);
    await page.evaluate(()=>{qa.switch('aluno-b',true);qa.release();});
    await page.waitForFunction(()=>!qa.release);
    assert.equal(await page.locator('.ta-preview,h4').count(),0);
    await page.evaluate(()=>{qa.deny=true;});await toggle.click();
    await page.getByText('Não foi possível abrir',{exact:false}).waitFor();
    assert.equal(await page.locator('.tb-anamnese h4').count(),0);
    assert.deepEqual(await page.evaluate(()=>qa.trace),[]);
    assert.deepEqual(errors,[]);
    assert.equal(requests.filter(name=>name.includes('intake-form')).length,1);
    console.log('PASS',engine.name(),width,theme,'anamnese integrada, JPEG, falhas, conflito, conta e consulta protegida.');
  }finally{await browser.close();}
}
(async()=>{
  const engine=process.env.INTAKE_ENGINE;
  assert(!engine||['chromium','webkit'].includes(engine));
  if(!engine||engine==='chromium')await run(chromium,360,'dark');
  if(!engine||engine==='webkit')await run(webkit,430,'light');
})().catch(e=>{console.error(e);process.exitCode=1;});
