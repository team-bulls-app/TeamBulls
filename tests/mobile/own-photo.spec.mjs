import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const read=name=>fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const core=read('app_v10_10_9_core.js'),photos=read('modules/photo-quality-download-v10_10_9.js');
const functions=core.slice(core.indexOf('function capturePhotoReadContext('),core.indexOf('async function openPhotoView(pid,readonly,reportRecord)'));
const download=photos.slice(photos.indexOf('  function ownPhoto('),photos.indexOf("  if(typeof openPhotoView==='function'"));
const setup=`
  let CURRENT_USER={uid:'a',role:'student'},MODE='cloud',auth={currentUser:{uid:'a'}};
  let PHOTOS_CACHE=[],PHOTOS_CACHE_UID='a',NAVIGATION_SEQ=1,PHOTO_VIEW_REQUEST=0,CUR_PHOTO_ID='',PHOTO_VIEW_REPORT_RECORD=null;
  const safeToken=value=>String(value).replace(/[^A-Za-z0-9_-]/g,''),showToast=()=>{};
  const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aCkAAAAASUVORK5CYII=';
  const resolvePhotoSource=async()=>pixel;
  ${core.slice(core.indexOf('function capturePhotoSession('),core.indexOf('function hydrateSecureImages('))}
  ${functions}
  ${download}
  window.preview=(userId,photoPath='')=>{
    const photo={id:'example',userId,date:'2026-12-14',photoPath};
    ensureDownloadButton(photo,beginPhotoViewRequest(photo,photo.id,true));
  };
  preview('a');
`;
test.beforeEach(async({page})=>{
  await page.route('**/own-photo/**',r=>r.fulfill(r.request().url().endsWith('/setup.js')?
    {contentType:'text/javascript',body:setup}:
    {contentType:'text/html',body:'<div id="modal-photo-view"><button id="btn-delete-photo"></button></div><script src="/own-photo/setup.js"></script>'}));
  await page.goto('/own-photo/');
});
test('foto individual pode ser baixada somente pela própria conta autenticada',async({page})=>{
  const button=page.locator('#btn-download-photo');
  await expect(button).toContainText('BAIXAR MINHA FOTO');
  const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);
  expect(download.suggestedFilename()).toBe('team-bulls-2026-12-14-example.png');
  expect(fs.readFileSync(await download.path()).subarray(1,4).toString()).toBe('PNG');
  await page.evaluate(()=>preview('b'));
  await expect(button).toBeHidden();
  await page.evaluate(()=>preview('a','progressPhotos/b/example.jpg'));
  await expect(button).toBeHidden();
  await page.evaluate(()=>{auth.currentUser={uid:'b'};preview('a');});
  await expect(button).toBeHidden();
});
test('troca de conta interrompe download pendente',async({page})=>{
  expect(await page.evaluate(async()=>{
    let release,clicks=0;
    window.fetch=()=>new Promise(resolve=>{release=resolve;});
    HTMLAnchorElement.prototype.click=()=>{clicks++};
    const pending=document.getElementById('btn-download-photo').onclick();
    await Promise.resolve();
    if(!release)throw Error('Download não iniciou');
    auth.currentUser={uid:'b'};CURRENT_USER={uid:'b',role:'student'};
    release({ok:true,blob:async()=>new Blob(['x'],{type:'image/png'})});
    await pending;
    return clicks;
  })).toBe(0);
});
