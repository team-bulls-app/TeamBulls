import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const core=read('app_v10_10_9_core.js'),html=read('index.html');
function slice(text,start,end){
  const a=text.indexOf(start),b=text.indexOf(end,a+start.length);
  if(a<0||b<0)throw Error('Fixture not found: '+start);
  return text.slice(a,b);
}
const feedback=slice(html,'<div class="modal-backdrop" id="modal-feedback">','</button>\n</div>\n</div>'.replaceAll('\n',html.includes('\r\n')?'\r\n':'\n'))+'</button></div></div>';
const setup=slice(core,'const photoObservers=new WeakMap();','const jsArg=')+
  slice(core,'function updateFeedbackCharacterCount(','function syncFeedbackEditorType(')+
  slice(core,'function scheduleMusicOfflineCache(','function toggleMusicDock(');
const tools=read('modules/templates-economy-v10_10_78.js');
const video=read('modules/exercise-video-resilience-v10_10_45.js');
const photos=read('modules/report-photo-ux-v10_10_10.js');
const drafts=read('modules/workflow-drafts-v10_10_71.js');

async function open(page,role='trainer'){
  await page.route('**/*',route=>route.request().url()==='http://127.0.0.1:43872/care/'
    ?route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="screen-settings"><div class="settings-grid"></div></div><div id="exercise"></div><div id="gallery"></div><div id="modal-weekly-checkin-view" class="modal-backdrop"><div id="weekly-checkin-view-body"></div></div>'+feedback})
    :route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await page.goto('http://127.0.0.1:43872/care/');
  await page.evaluate(role=>{
    const uid=role==='trainer'?'a':'s';
    Object.assign(window,{CURRENT_USER:{uid,role,status:'active'},auth:{currentUser:{uid}},MODE:'cloud',VIEW_STUDENT:{uid:'s',name:'Ana Lima'},
      MUSIC_CACHE_REQUESTED:new Set(),NAVIGATION_SEQ:1,WEEKLY_CHECKINS:[],PHOTOS_CACHE:[],FREE_MEAL_LOGS:[],
      openModal:id=>document.getElementById(id).classList.add('open'),closeModal:id=>document.getElementById(id).classList.remove('open'),
      renderExerciseVideo(){},openCatalogVideo(){},extractYouTubeId:()=> 'demo',canUseCatalogVideos:()=>true,
      viewWeeklyCheckin(){},reportAnswerRows:()=>'',reportLinkedPhotoIds:r=>r.photoIds,
      attachReportDetailDates:host=>host.insertAdjacentHTML('afterbegin','<div class="tb-report-photo-proof"></div>'),
      db:{collection:()=>({doc:id=>({id})})},firebase:{},withTimeout:p=>p,
      cloudGet:async ref=>({id:ref.id,exists:true,metadata:{fromCache:false,hasPendingWrites:false},
        data:()=>({userId:'s',checkinId:'r',photoPath:'progressPhotos/s/'+ref.id+'.jpg'})}),
      ensureStorageService:async()=>({ref:path=>({getMetadata:async()=>({size:111,contentType:'image/jpeg',fullPath:path})})}),
      opened:[],loads:[],resolvePhotoSource:async record=>{loads.push(record.id);return 'data:,';},
      saveCount:0,TeamBullsWorkflowStorage:{owner:()=>CURRENT_USER.uid,get:async()=>null,put:async(s,record)=>{window.stored=record;saveCount++;return{ok:true,media:true};}}
    });
    Object.defineProperty(navigator,'connection',{configurable:true,value:Object.assign(new EventTarget(),{type:'wifi',effectiveType:'4g'})});
    const makeImage=id=>'<div class="photo-thumb" onclick="opened.push(this.firstChild.nextElementSibling?.dataset.photoId)"><img data-photo-record="progress" data-photo-id="'+id+'"></div>';
    window.populate=()=>{
      const host=document.getElementById('gallery');host.innerHTML=makeImage('p1');
      PHOTOS_CACHE=[{id:'p1'}];hydrateSecureImages(host);
    };
    document.getElementById('modal-feedback').classList.add('open');
    document.getElementById('input-feedback-title').value='Título do relatório';
    document.getElementById('input-feedback').value='Texto original';
  },role);
  for(const content of [setup,drafts,video,photos,tools])await page.addScriptTag({content});
  // The enlarged viewer is provided by the app after login. This fixture tests
  // only that the report still calls it on demand with the correct row.
  await page.evaluate(()=>{window.openPhotoView=(id,readonly,record)=>opened.push(record.id);});
}
async function library(page){
  await page.locator('#tb-care-library summary').click();
  await expect(page.locator('[data-template-list] option')).not.toHaveCount(0);
  await expect(page.locator('[data-template-list]')).toBeEnabled();
}
test('modelos isolados por treinador com edição, exclusão e inserção sem apagar o feedback',async({page})=>{
  await open(page);await library(page);
  const body=page.locator('[data-template-body]'),title=page.locator('[data-template-title]'),save=page.locator('[data-template-save]');
  await page.locator('[data-template-new]').click();
  await title.fill('Próxima etapa');await body.fill('Oi, {nome}! Vamos revisar?');
  await save.click();
  await expect(page.locator('#tb-care-library [role=status]')).toContainText('Modelo salvo');
  const id=await page.locator('[data-template-list]').inputValue();
  expect(await page.evaluate(()=>saveCount)).toBe(0);
  await page.evaluate(()=>{
    const el=document.createElement('input');el.id='media';el.type='file';document.querySelector('.feedback-editor-sheet').append(el);
  });
  await page.locator('#media').setInputFiles({name:'prova.jpg',mimeType:'image/jpeg',buffer:Buffer.from('fixture')});
  await page.locator('[data-template-apply]').click();
  await expect(page.locator('#input-feedback')).toHaveValue('Texto original\n\nOi, Ana! Vamos revisar?');
  await expect(page.locator('#input-feedback-title')).toHaveValue('Título do relatório');
  await expect(page.locator('#input-feedback-type')).toHaveValue('weekly_report');
  expect(await page.locator('#media').evaluate(el=>el.files.length)).toBe(1);
  await expect.poll(()=>page.evaluate(()=>window.stored?.fields.some(f=>f.value.includes?.('Oi, Ana!')))).toBe(true);
  expect(await page.evaluate(()=>JSON.stringify(stored.fields))).not.toContain('{nome}');
  await open(page);await library(page);
  await page.locator('[data-template-list]').selectOption(id);
  await expect(body).toHaveValue('Oi, {nome}! Vamos revisar?');
  await body.fill('Outra mensagem');await save.click();
  await expect(page.locator('#tb-care-library [role=status]')).toContainText('Modelo salvo');
  await page.evaluate(()=>{CURRENT_USER.uid=auth.currentUser.uid='b';window.dispatchEvent(new Event('team-bulls-runtime-state'));});
  await library(page);
  await expect(page.locator('[data-template-list]')).not.toContainText('Próxima etapa');
  await page.evaluate(()=>{CURRENT_USER.uid=auth.currentUser.uid='a';window.dispatchEvent(new Event('team-bulls-runtime-state'));});
  await library(page);await page.locator('[data-template-list]').selectOption(id);await expect(body).toHaveValue('Outra mensagem');
  page.once('dialog',d=>d.accept());await page.locator('[data-template-delete]').click();
  await expect(page.locator('[data-template-list]')).not.toContainText('Próxima etapa');
  await page.evaluate(()=>{CURRENT_USER.role='student';window.dispatchEvent(new Event('team-bulls-runtime-state'));});
  await expect(page.locator('#tb-care-library')).toHaveCount(0);
});

test('sessão divergente, troca de aluno e limite de caracteres bloqueiam inserções indevidas',async({page})=>{
  await open(page);await library(page);
  await page.evaluate(()=>{document.getElementById('input-feedback').maxLength=20;});
  await page.locator('[data-template-apply]').click();
  await expect(page.locator('#tb-care-library [role=status]')).toContainText('limite');
  await page.evaluate(()=>{
    document.getElementById('input-feedback').maxLength=30000;
    VIEW_STUDENT.uid='outro';document.querySelector('[data-template-apply]').click();
    auth.currentUser.uid='outra-conta';window.dispatchEvent(new Event('team-bulls-runtime-state'));
  });
  await expect(page.locator('#tb-care-library')).toHaveCount(0);
  await expect(page.locator('#input-feedback')).toHaveValue('Texto original');
});

test('economia persistente no aluno adia vídeo, imagens e cache de áudio e mantém acesso manual',async({page})=>{
  await open(page,'student');
  await expect(page.locator('#tb-care-library')).toHaveCount(0);
  await page.locator('#tb-care-economy [data-mode=on]').click();
  await open(page,'student');
  await expect(page.locator('#tb-care-economy [data-mode=on]')).toHaveAttribute('aria-pressed','true');
  await page.evaluate(()=>{
    populate();renderExerciseVideo({name:'Exercício'},'exercise');scheduleMusicOfflineCache('/music.mp3');
  });
  await expect(page.locator('#gallery .tb-care-photo')).toBeVisible();
  expect(await page.evaluate(()=>[loads.length,MUSIC_CACHE_REQUESTED.size])).toEqual([0,0]);
  await expect(page.locator('#exercise iframe')).toHaveCount(0);
  await page.locator('#gallery .tb-care-photo').click();
  expect(await page.evaluate(()=>opened)).toEqual(['p1']);
  await page.locator('[data-care-play]').click();await expect(page.locator('#exercise iframe')).toHaveCount(1);
  await page.locator('#tb-care-economy [data-mode=off]').click();
  await page.evaluate(()=>{populate();renderExerciseVideo({name:'Exercício'},'exercise');});
  await expect.poll(()=>page.evaluate(()=>loads)).toEqual(['p1']);
  await expect(page.locator('#exercise iframe')).toHaveCount(1);
  await page.locator('#tb-care-economy [data-mode=auto]').click();
  await page.evaluate(()=>{navigator.connection.type='cellular';navigator.connection.dispatchEvent(new Event('change'));});
  await expect(page.locator('#tb-care-economy [role=status]')).toContainText('Economia ativa');
});

test('economia continua conferindo as seis fotos e abre a imagem explicitamente solicitada',async({page})=>{
  await open(page);await page.locator('#tb-care-economy [data-mode=on]').click();
  await page.evaluate(async()=>{
    WEEKLY_CHECKINS=[{studentId:'s',id:'r',photoIds:['a','b','c','d','e','f']}];
    await viewWeeklyCheckin('r');
  });
  await expect(page.locator('.tb-report-photo-proof')).toContainText('6 de 6 arquivos confirmados');
  await page.locator('[data-tb-report-photo="b"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-tb-report-photo="b"] .tb-care-photo')).toBeVisible();
  await page.locator('[data-tb-report-photo="b"]').click();
  expect(await page.evaluate(()=>[opened,loads])).toEqual([['b'],[]]);
});

test('galeria de 120 fotos mantém a paginação, limita a memória e volta a carregar no modo normal',async({page})=>{
  await open(page);
  await page.addScriptTag({content:slice(core,'const PROGRESS_PHOTO_QUERY_SIZE=', '\n')
    +'\n'+slice(core,'function renderPhotosGallery(', 'function triggerPhotoUpload(')});
  await page.locator('#tb-care-economy [data-mode=on]').click();
  await page.evaluate(()=>{
    // Fallback for older browsers without viewport observers.
    delete window.IntersectionObserver;
    Object.assign(window,{esc:String,fmt:String,jsArg:num=>String(num),openPhotoView:id=>opened.push(id)});
    PHOTOS_CACHE=Array.from({length:120},(_,i)=>({id:i+1,date:'2026-12-01'}));
    renderPhotosGallery('gallery','photos-empty',true);
  });
  const gallery=page.locator('#gallery');
  await expect(gallery.locator('.tb-care-photo')).toHaveCount(12);
  await gallery.locator('[data-photo-page="1"]').click();
  await expect(gallery.locator('.tb-care-photo')).toHaveCount(12);
  await expect(gallery.locator('img[src]')).toHaveCount(0);
  await gallery.locator('.tb-care-photo').first().click();
  expect(await page.evaluate(()=>[opened,loads])).toEqual([[13],[]]);
  await page.locator('#tb-care-economy [data-mode=off]').click();
  await gallery.locator('[data-photo-page="2"]').click();
  await expect(gallery.locator('.tb-care-photo')).toHaveCount(0);
  expect(await page.evaluate(()=>loads)).toEqual(Array.from({length:12},(_,i)=>i+25));
});
