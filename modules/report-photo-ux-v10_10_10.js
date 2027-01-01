/* Team Bulls v10.10.10 — fotos rápidas e clicáveis dentro dos relatórios. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_REPORT_PHOTO_UX_V101010__)return;
  window.__TEAM_BULLS_REPORT_PHOTO_UX_V101010__=true;

  const VERSION='10.10.10-reportphotos7';
  let photoViewRequest=0;

  const safe=value=>typeof esc==='function'?esc(value):String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  function normalizeRecord(uid,doc){
    if(!doc?.exists)return null;const raw=doc.data()||{};
    if(raw.userId&&String(raw.userId)!==String(uid))return null;
    const serverRecord=raw.userId===uid&&doc.metadata?.fromCache===false&&doc.metadata.hasPendingWrites===false;
    return{...raw,id:doc.id,userId:String(raw.userId||uid),serverRecord,dataUrl:typeof safePhotoDataUrl==='function'?safePhotoDataUrl(raw.dataUrl):String(raw.dataUrl||''),photoPath:typeof safePhotoPath==='function'?safePhotoPath(raw.photoPath):String(raw.photoPath||''),thumbPath:typeof safePhotoPath==='function'?safePhotoPath(raw.thumbPath):String(raw.thumbPath||'')};
  }

  async function fetchMissingRecords(uid,ids,current){
    if(!uid||!ids.length)return[];
    const found=[];
    // Uma consulta agrupada reduz latência. Se regras/índice do ambiente não aceitarem,
    // volta automaticamente para os gets individuais já usados pelo app.
    try{
      const FieldPath=firebase?.firestore?.FieldPath;
      if(FieldPath?.documentId){
        const snap=await cloudGet(db.collection('progressPhotos').where('userId','==',uid).where(FieldPath.documentId(),'in',ids),'fotos do relatório');
        for(const doc of snap.docs||[]){const record=normalizeRecord(uid,doc);if(record)found.push(record);}
        const foundIds=new Set(found.map(item=>String(item.id)));
        if(ids.every(id=>foundIds.has(String(id))))return found;
      }
    }catch(error){console.warn('[Team Bulls] Consulta agrupada de fotos indisponível; usando fallback seguro.',error?.code||error?.message);}
    if(!current())return [];
    const missing=ids.filter(id=>!found.some(item=>String(item.id)===String(id)));
    const fallback=await Promise.all(missing.map(async id=>{
      try{return normalizeRecord(uid,await cloudGet(db.collection('progressPhotos').doc(id),'foto do relatório'));}
      catch(error){return null;}
    }));
    return found.concat(fallback.filter(Boolean));
  }

  function photoRelation(record,reportId,weekly){
    const parents=[record.reportId,record.questionnaireId].filter(Boolean);
    if(weekly?parents.length:record.checkinId)return 'other';
    const refs=weekly?[record.checkinId].filter(Boolean):parents;
    if(!refs.length)return 'legacy';
    return refs.every(id=>id===reportId)?'linked':'other';
  }

  async function confirmPhotoFile(record,current){
    if(!record.serverRecord||!current())return false;
    try{
      // Os marcadores podem sobreviver mesmo quando o conteúdo está corrompido.
      if(record.dataUrl){
        if(!record.dataUrl.startsWith('data:image/jpeg;base64,/9j/')||
           !atob(record.dataUrl.slice(-8)).endsWith('\xff\xd9'))return false;
        const image=new Image();
        image.src=record.dataUrl;
        await withTimeout(image.decode(),6000,'validar foto do relatório');
        return image.naturalWidth>0&&image.naturalHeight>0;
      }
      if(record.photoPath!==`progressPhotos/${record.userId}/${record.id}.jpg`)return false;
      const service=await withTimeout(ensureStorageService(),4500,'consultar armazenamento');
      if(!service||!current())return false;
      const meta=await withTimeout(service.ref(record.photoPath).getMetadata(),6000,'confirmar foto');
      return meta.fullPath===record.photoPath&&meta.contentType==='image/jpeg'&&Number(meta.size)>0;
    }catch{return false;}
  }

  async function updatePhotoProof(proof,records,current){
    if(!proof||!current())return;
    // Consulte os metadados em paralelo e decodifique um JPEG por vez no celular.
    const stored=records.filter(record=>!record.dataUrl).map(record=>confirmPhotoFile(record,current));
    let count=0;
    for(const record of records){
      if(!current())return;
      if(record.dataUrl&&await confirmPhotoFile(record,current))count++;
    }
    count+=(await Promise.all(stored)).filter(Boolean).length;
    if(!current()||!proof.isConnected)return;
    proof.dataset.verified=String(count===6);
    proof.textContent=count+' de 6 arquivos confirmados'+(count<6?' · Verificação incompleta':'');
  }

  function installStyles(){
    if(document.getElementById('tb-report-photo-ux-style'))return;
    const style=document.createElement('style');style.id='tb-report-photo-ux-style';style.textContent=`
      .tb-report-photo-help{margin:7px 0 10px;color:var(--text-muted);font:500 9px/1.4 'DM Mono',monospace}
      .tb-delivery-receipt{padding:14px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.035);overflow-wrap:anywhere}
      .tb-delivery-receipt>strong{display:block;margin-bottom:6px;font-size:17px}
      .tb-delivery-receipt>p{margin:3px 0;line-height:1.5;font-size:13px}
      .tb-delivery-receipt>details{margin-top:10px}
      .tb-report-photo-proof{color:#f3c27a}
      .tb-report-photo-proof[data-verified=true]{color:#6bdf9d}
      .checkin-view-photo-grid .tb-report-photo-button{display:block;width:100%;padding:0;border:1px solid rgba(255,255,255,.09);border-radius:10px;overflow:hidden;background:#111;color:inherit;text-align:left;cursor:zoom-in}
      .checkin-view-photo-grid .tb-report-photo-button img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;background:#0d0d0d}
      .checkin-view-photo-grid .tb-report-photo-button span{display:block;padding:7px 8px;color:var(--text-dim);font:700 9px/1.3 'DM Mono',monospace}
      .tb-report-photo-skeleton{min-height:180px;border:1px solid rgba(255,255,255,.07);border-radius:10px;background:linear-gradient(110deg,#111 24%,#181818 38%,#111 52%);background-size:220% 100%;animation:tb-report-photo-pulse 1.2s linear infinite}
      #photo-view-img.tb-photo-view-loading{min-height:180px;background:#0d0d0d}
      @keyframes tb-report-photo-pulse{to{background-position-x:-220%}}
      @media(prefers-reduced-motion:reduce){.tb-report-photo-skeleton{animation:none}}
    `;document.head.appendChild(style);
  }

  async function renderReportPhotoGrid(ids,gridId,report,weekly){
    const grid=document.getElementById(gridId),uid=reportOwnerUid(report);if(!grid)return;
    const valid=capturePhotoSession(),navigation=NAVIGATION_SEQ;
    const current=()=>grid.isConnected&&grid.closest('.modal-backdrop')?.classList.contains('open')&&valid()&&NAVIGATION_SEQ===navigation;
    if(!current()||CURRENT_USER?.role==='student'&&CURRENT_USER.uid!==uid)return;
    if(!ids.length){grid.innerHTML='<div class="no-data-inline">As fotos deste relatório não estão disponíveis.</div>';return;}
    const proof=grid.parentElement?.querySelector('.tb-report-photo-proof');
    const help=grid.parentElement?.querySelector('.tb-report-photo-help');
    if(help&&window.TeamBullsCareTools?.economy?.())help.textContent='Conexão econômica ativa. Toque na posição desejada para abrir a foto.';
    if(proof){proof.setAttribute('aria-live','polite');proof.textContent='Conferindo arquivos…';}
    grid.innerHTML=ids.map(()=>'<div class="tb-report-photo-skeleton" aria-hidden="true"></div>').join('');
    const records=await fetchMissingRecords(uid,ids,current);
    if(!current())return;
    const byId=new Map(records.filter(record=>ids.includes(record.id)&&photoRelation(record,report.id,weekly)!=='other').map(record=>[record.id,record]));
    void updatePhotoProof(proof,[...byId.values()].filter(record=>photoRelation(record,report.id,weekly)==='linked'),current);
    grid.innerHTML=ids.map((id,index)=>{
      const record=byId.get(id);if(!record)return'<div class="no-data-inline">Foto indisponível</div>';
      const pose=String(record.pose||((typeof CHECKIN_POSES!=='undefined'&&CHECKIN_POSES[index])||'Foto'));
      return`<button type="button" class="tb-report-photo-button" data-tb-report-photo="${safe(id)}" aria-label="Abrir ${safe(pose)} em tamanho maior"><img data-photo-record="progress" data-photo-id="${safe(id)}" loading="lazy" decoding="async" alt="${safe(pose)}"><span>${safe(pose)} · TOQUE PARA AMPLIAR</span></button>`;
    }).join('');
    grid.querySelectorAll('[data-tb-report-photo]').forEach(button=>button.addEventListener('click',()=>{
      const id=button.dataset.tbReportPhoto;
      if(current()&&grid.contains(button)&&byId.has(id))openPhotoView(id,true,byId.get(id));
    }));
    hydrateSecureImages(grid,id=>byId.get(id));
  }

  function reportOwnerUid(record){
    return String(record?.studentId||record?.userId||(typeof VIEW_STUDENT!=='undefined'&&VIEW_STUDENT?.uid)||(typeof CURRENT_USER!=='undefined'&&CURRENT_USER?.uid)||'');
  }

  if(typeof viewWeeklyCheckin==='function'){
    viewWeeklyCheckin=async function(id){
      const checkin=(typeof WEEKLY_CHECKINS!=='undefined'&&Array.isArray(WEEKLY_CHECKINS)?WEEKLY_CHECKINS:[]).find(item=>String(item.id)===String(id));if(!checkin)return;
      const photoIds=reportLinkedPhotoIds(checkin),title=document.getElementById('weekly-checkin-view-title'),host=document.getElementById('weekly-checkin-view-body');if(!host)return;
      if(title)title.textContent=checkin.requestKind==='manual'?'Relatório extra':'Relatório semanal';
      host.innerHTML=`<div class="photo-weight-meta">PESO: ${Number(checkin.weight||0).toLocaleString('pt-BR',{maximumFractionDigits:1})} kg</div>${photoIds.length?'<div class="tb-report-photo-help">Miniaturas leves são carregadas primeiro. Toque em uma foto para abrir a versão completa.</div><div class="checkin-view-photo-grid" id="checkin-view-photo-grid"></div>':'<div class="no-data-inline">Este relatório não possui fotos disponíveis.</div>'}`+reportAnswerRows(checkin);
      attachReportDetailDates(host,checkin,'weekly',CURRENT_USER?.role==='trainer');
      openModal('modal-weekly-checkin-view');
      if(photoIds.length)await renderReportPhotoGrid(photoIds,'checkin-view-photo-grid',checkin,true);
    };
    viewWeeklyCheckin.__tbReportPhotoUx=true;
  }

  if(typeof viewQuestionnaire==='function'){
    viewQuestionnaire=async function(qid,fromTrainer){
      const cache=fromTrainer?(typeof TS_QUEST_CACHE!=='undefined'?TS_QUEST_CACHE:[]):(typeof MY_QUEST_CACHE!=='undefined'?MY_QUEST_CACHE:[]),report=(Array.isArray(cache)?cache:[]).find(item=>String(item.id)===String(qid));if(!report||!report.answered)return;
      const mode=typeof v109ReportMode==='function'?v109ReportMode(report):'full',photoIds=reportLinkedPhotoIds(report),parts=[];
      const requiresPhotos=typeof v109ModeRequiresPhotos==='function'?v109ModeRequiresPhotos(mode):photoIds.length>0;
      const requiresAnswers=typeof v109ModeRequiresAnswers==='function'?v109ModeRequiresAnswers(mode):true;
      if(requiresPhotos)parts.push(photoIds.length?'<div class="section-header"><span class="section-label">Fotos do relatório</span></div><div class="tb-report-photo-help">Miniaturas leves são carregadas primeiro. Toque em uma foto para abrir a versão completa.</div><div class="checkin-view-photo-grid" id="questionnaire-view-photo-grid"></div>':'<div class="no-data-inline">As fotos deste relatório não estão disponíveis.</div>');
      if(requiresAnswers)parts.push(reportAnswerRows(report));
      const title=document.getElementById('quest-view-title');if(title)title.textContent=(typeof v109ReportModeLabel==='function'?v109ReportModeLabel(mode):'Relatório')+' respondido';
      const body=document.getElementById('quest-view-body');if(!body)return;body.innerHTML=parts.join('');
      attachReportDetailDates(body,report,'questionnaire',fromTrainer);
      openModal('modal-view-quest');
      if(requiresPhotos&&photoIds.length)await renderReportPhotoGrid(photoIds,'questionnaire-view-photo-grid',report,false);
    };
    viewQuestionnaire.__tbReportPhotoUx=true;
  }

  // O visualizador abre imediatamente com miniatura e atualiza para alta qualidade
  // em segundo plano. Isso também melhora a aba Fotos sem mudar o download original.
  if(typeof openPhotoView==='function'&&!openPhotoView.__tbReportPhotoUx){
    const base=openPhotoView;
    const wrapped=async function(pid,readonly,reportRecord){
      const p=reportRecord||PHOTOS_CACHE.find(item=>String(item.id)===String(pid));
      if(!p)return base.apply(this,arguments);
      const request=++photoViewRequest;CUR_PHOTO_ID=pid;
      const title=document.getElementById('photo-view-title');if(title)title.textContent='Evidência // '+fmt(p.date);
      const meta=document.getElementById('photo-view-meta');if(meta)meta.textContent=Number(p.weight)>0?'PESO REGISTRADO: '+Number(p.weight).toLocaleString('pt-BR',{maximumFractionDigits:1})+' kg':'PESO NÃO INFORMADO NESTE REGISTRO';
      const img=document.getElementById('photo-view-img');if(img){img.removeAttribute('src');img.classList.add('tb-photo-view-loading');}
      const download=document.getElementById('btn-download-photo');if(download)download.style.display='none';
      const deleteButton=document.getElementById('btn-delete-photo');if(deleteButton)deleteButton.style.display=(readonly||p.checkinId||p.reportId||p.questionnaireId)?'none':'block';
      if(!document.getElementById('modal-photo-view')?.classList.contains('open'))openModal('modal-photo-view');
      let fullReady=false;const context=capturePhotoReadContext(p),result=base.apply(this,arguments),viewerRequest=PHOTO_VIEW_REQUEST;
      if(!p.hasLegacyProgressImage&&!window.TeamBullsCareTools?.economy?.())Promise.resolve(resolvePhotoSource(p,{full:false})).then(src=>{
        if(!fullReady&&request===photoViewRequest&&viewerRequest===PHOTO_VIEW_REQUEST&&photoReadContextCurrent(context)&&String(CUR_PHOTO_ID)===String(pid)&&document.getElementById('modal-photo-view')?.classList.contains('open')&&src&&img)img.src=src;
      }).catch(()=>{});
      try{const opened=await result;fullReady=opened===true;return opened;}
      finally{
        if(request===photoViewRequest&&img)img.classList.remove('tb-photo-view-loading');

      }
    };
    wrapped.__tbReportPhotoUx=true;wrapped.__tbBase=base;openPhotoView=wrapped;
  }

  installStyles();
  window.TeamBullsReportPhotoUX=Object.freeze({version:VERSION});
})();
