/* Team Bulls v10.10.9 — atalhos de prescrição, relatórios rápidos e rascunho privado do treinador. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_TRAINER_WORKSPACE_V10109__)return;
  window.__TEAM_BULLS_TRAINER_WORKSPACE_V10109__=true;

  const PRESCRIPTION_SCREENS=new Set([
    'screen-ts-workout','screen-ts-day','screen-ts-exercise',
    'screen-ts-meals','screen-ts-diet-detail'
  ]);
  const NOTE_MAX=5000;
  const REPORT_CACHE_TTL=45000;
  const REPORT_CACHE_MAX_STUDENTS=12;
  const reportCache=new Map();
  const observedModals=new WeakSet();
  let reportLoadToken=0;
  let reportViewerTransition=false;
  let dockSyncFrame=0;
  let workspaceActor=null;

  function trainerStudent(){
    if(typeof CURRENT_USER==='undefined'||CURRENT_USER?.role!=='trainer')return null;
    if(typeof VIEW_STUDENT==='undefined'||!VIEW_STUDENT?.uid)return null;
    return VIEW_STUDENT;
  }
  function activeScreenId(){return document.querySelector('.screen.active')?.id||'';}
  function studentName(){return String(trainerStudent()?.name||'Aluno').trim()||'Aluno';}
  function anyOpenModal(){return !!document.querySelector('.modal-backdrop.open:not(.tb-workspace-minimized)');}
  function safe(value){return typeof esc==='function'?esc(value):String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));}
  function dateLabel(value){
    try{
      if(!value)return'—';
      if(typeof value==='string')return typeof fmt==='function'?fmt(value):value;
      const date=typeof value.toDate==='function'?value.toDate():value?.seconds?new Date(value.seconds*1000):null;
      return date instanceof Date&&!Number.isNaN(date.getTime())?date.toLocaleDateString('pt-BR'):'—';
    }catch(error){return'—';}
  }


  const WINDOW_LABELS={
    'tb-trainer-reports-modal':'Relatórios e fotos','tb-trainer-note-modal':'Rascunho',
    'modal-weekly-checkin-view':'Relatório','modal-view-quest':'Questionário',
    'modal-photo-view':'Foto','modal-compare-photos':'Comparar fotos',
    'tb-trainer-previous-workout-modal':'Treino anterior','modal-feedback':'Feedback',
    'modal-send-quest':'Solicitar relatório'
  };
  const REFERENCE_MODALS=new Set(Object.keys(WINDOW_LABELS));
  const EDITOR_MODALS=new Set(['modal-exercise','modal-prescription','modal-day','modal-workout','modal-meal','modal-diet','modal-diet-variant']);
  const WRITING_WINDOWS=new Set(['tb-trainer-note-modal','modal-feedback','modal-send-quest']);
  const reportPositions=new WeakMap();
  const MARGIN=14;
  let reportDrag=null;
  const wideWorkspace=()=>!!trainerStudent()&&matchMedia('(min-width:900px) and (pointer:fine)').matches;
  const minimized=modal=>modal.classList.contains('tb-workspace-minimized');
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  function windowOwned(modal){
    const student=trainerStudent();
    return !!student&&modal?.classList.contains('open')&&modal.dataset.tbWorkspaceStudentUid===student.uid&&modal.dataset.tbWorkspaceActor===CURRENT_USER.uid;
  }
  function prepareReportWindow(modal){
    reportPositions.set(modal,{manual:false,expanded:false});
    modal.classList.remove('tb-workspace-minimized');
  }
  // Position the backdrop itself. The sheet only scrolls its own contents,
  // so moving, resizing or minimizing never rebuilds a form or a photo viewer.
  function placeWindow(modal,left,top,width,height){
    const w=window.innerWidth,h=window.innerHeight;
    width=clamp(width,Math.min(360,w-2*MARGIN),w-2*MARGIN);
    height=clamp(height,Math.min(220,h-2*MARGIN),h-2*MARGIN);
    left=clamp(left,MARGIN,w-width-MARGIN);
    top=clamp(top,MARGIN,h-height-MARGIN);
    for(const [key,value] of Object.entries({left,top,width,height}))modal.style.setProperty('--tb-report-'+key,Math.round(value)+'px');
    return{left,top,width,height};
  }
  function syncReportPosition(modal,paired){
    const state=reportPositions.get(modal);
    const w=window.innerWidth,h=window.innerHeight;
    const writing=WRITING_WINDOWS.has(modal.id);
    if(state.expanded){placeWindow(modal,MARGIN,MARGIN,w-2*MARGIN,h-2*MARGIN);return;}
    if(state.manual){placeWindow(modal,state.left,state.top,state.width,state.height);return;}
    const width=Math.min(paired?(w-3*MARGIN)/2:w-2*MARGIN,modal.id==='tb-trainer-note-modal'?510:modal.id==='modal-compare-photos'?900:680);
    const height=Math.min(modal.id==='tb-trainer-note-modal'?610:840,h-94);
    const left=paired?(writing?w/2-width-MARGIN/2:w/2+MARGIN/2):(w-width)/2;
    placeWindow(modal,left,Math.max(MARGIN,(h-height-48)/2),width,height);
  }
  function manualAdjustment(modal,rect,dx,dy,resize){
    const state=reportPositions.get(modal);
    if(!state||state.expanded)return;
    const {left,top,width,height}=rect;
    const bounds=resize?placeWindow(modal,left,top,Math.min(window.innerWidth-left-MARGIN,width+dx),Math.min(window.innerHeight-top-MARGIN,height+dy)):
      placeWindow(modal,left+dx,top+dy,width,height);
    Object.assign(state,bounds,{manual:true});
  }
  function canMove(modal){
    return windowOwned(modal)&&wideWorkspace()&&!minimized(modal)&&!reportPositions.get(modal)?.expanded&&!document.body.classList.contains('tb-workspace-blocked');
  }
  function bindHandle(handle,modal,resize){
    handle.addEventListener('pointerdown',event=>{
      if(event.button!==0||!canMove(modal))return;
      reportDrag={modal,resize,handle,pointerId:event.pointerId,rect:modal.getBoundingClientRect(),x:event.clientX,y:event.clientY};
      handle.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    handle.addEventListener('lostpointercapture',endReportDrag);
    handle.addEventListener('keydown',event=>{
      const delta={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[event.key];
      if(!delta||!canMove(modal))return;
      event.preventDefault();event.stopPropagation();raiseReference(modal.id);
      manualAdjustment(modal,modal.getBoundingClientRect(),delta[0],delta[1],resize);
    });
  }
  function endReportDrag(event){
    if(!reportDrag||event&&event.pointerId!==reportDrag.pointerId)return;
    const {handle,pointerId}=reportDrag;reportDrag=null;
    if(handle.hasPointerCapture?.(pointerId))handle.releasePointerCapture(pointerId);
  }
  function bindReportDragging(){
    document.addEventListener('pointerdown',event=>{
      const modal=event.target.closest?.('.tb-workspace-pane.open');
      if(modal&&windowOwned(modal)&&!document.body.classList.contains('tb-workspace-blocked'))raiseReference(modal.id);
    },true);
    document.addEventListener('pointermove',event=>{
      if(!reportDrag||event.pointerId!==reportDrag.pointerId)return;
      const {modal,rect,x,y,resize}=reportDrag;
      if(!canMove(modal)){endReportDrag();return;}
      manualAdjustment(modal,rect,event.clientX-x,event.clientY-y,resize);
    });
    document.addEventListener('pointerup',endReportDrag);
    document.addEventListener('pointercancel',endReportDrag);
    window.addEventListener('blur',()=>endReportDrag());
  }
  function windowButton(container,css,text,label,click){
    const button=document.createElement('button');button.type='button';button.className=css;
    button.textContent=text;button.title=label;button.setAttribute('aria-label',label);
    if(click)button.addEventListener('click',click);
    container.append(button);return button;
  }
  function ensureReportWindowBar(modal){
    const sheet=modal.querySelector('.modal-sheet');if(!sheet||sheet.querySelector('.tb-report-windowbar'))return;
    const bar=document.createElement('div');bar.className='tb-report-windowbar';
    const label=WINDOW_LABELS[modal.id];
    const move=windowButton(bar,'tb-report-move',label,'Mover '+label+'. Arraste ou use as setas do teclado.');
    bindHandle(move,modal,false);
    if(modal.id==='modal-feedback')windowButton(bar,'tb-workspace-reports','Relatórios','Consultar relatórios e fotos',openQuickReports);
    windowButton(bar,'tb-workspace-minimize','−','Minimizar '+label,()=>{
      if(!windowOwned(modal))return;
      modal.classList.add('tb-workspace-minimized');
      syncDock();window.TeamBullsModalStackStability?.refresh?.();
      document.getElementById('tb-restore-'+modal.id)?.focus({preventScroll:true});
    });
    windowButton(bar,'tb-workspace-expand','□','Maximizar '+label,()=>{
      const state=reportPositions.get(modal);if(!state||!windowOwned(modal))return;
      state.expanded=!state.expanded;syncDock();
    });
    windowButton(bar,'tb-workspace-close','×','Fechar '+label,()=>closeModal(modal.id));
    sheet.prepend(bar);
    const resize=windowButton(modal,'tb-report-resize','◢','Redimensionar '+label+'. Arraste ou use as setas do teclado.');
    bindHandle(resize,modal,true);
  }
  function restoreWindow(id){
    const modal=document.getElementById(id);
    if(!windowOwned(modal)||!REFERENCE_MODALS.has(id)||document.body.classList.contains('tb-workspace-blocked'))return false;
    modal.classList.remove('tb-workspace-minimized');
    raiseReference(id);syncDock();
    modal.querySelector('.tb-workspace-minimize')?.focus({preventScroll:true});
    return true;
  }
  function syncTray(windows){
    let tray=document.getElementById('tb-workspace-tray');
    const items=windows.filter(minimized);
    if(!tray&&!items.length)return;
    if(!tray){
      tray=document.createElement('div');tray.id='tb-workspace-tray';tray.setAttribute('role','group');
      tray.setAttribute('aria-label','Janelas minimizadas');document.body.append(tray);
    }
    for(const child of [...tray.children])if(!items.some(m=>child.id==='tb-restore-'+m.id))child.remove();
    for(const modal of items){
      if(document.getElementById('tb-restore-'+modal.id))continue;
      const label=WINDOW_LABELS[modal.id];
      windowButton(tray,'tb-restore','↗ '+label,'Restaurar '+label,()=>restoreWindow(modal.id)).id='tb-restore-'+modal.id;
    }
    tray.hidden=!items.length;
  }
  function syncWorkspaceLayout(){
    const student=trainerStudent(),wide=wideWorkspace();
    const actor=typeof CURRENT_USER!=='undefined'&&CURRENT_USER?.role==='trainer'?CURRENT_USER.uid:'';
    if(workspaceActor!==actor){
      workspaceActor=actor;reportCache.clear();reportLoadToken++;
      const text=document.getElementById('tb-private-note-text');
      if(text){text.value='';text.dataset.loaded='0';text.dataset.dirty='0';delete text.dataset.trainerUid;delete text.dataset.studentUid;}
    }
    const owned=[];
    for(const id of REFERENCE_MODALS){
      const modal=document.getElementById(id);if(!modal)continue;
      if(modal.classList.contains('open')&&modal.dataset.tbWorkspaceActor&&!windowOwned(modal)){
        // A hidden window must never carry a previous student's feedback
        // or note into the next account. Existing drafts remain scoped.
        if(id==='modal-feedback'){
          window.TeamBullsWorkflowDrafts?.flush?.();
          for(const name of ['input-feedback','input-feedback-title']){const field=document.getElementById(name);if(field)field.value='';}
        }
        (window.__TB_HISTORY_BASE_CLOSE__||window.closeModal)?.(id);
      }
      const active=!!student&&modal.classList.contains('open');
      if(active){
        if(!windowOwned(modal)){
          modal.dataset.tbWorkspaceStudentUid=student.uid;modal.dataset.tbWorkspaceActor=actor;
        }
        if(!reportPositions.has(modal))prepareReportWindow(modal);
        modal.dataset.tbBackdropClose='block';modal.dataset.tbWorkspacePersistent='1';
        ensureReportWindowBar(modal);owned.push(modal);
        const expanded=reportPositions.get(modal).expanded;
        const button=modal.querySelector('.tb-workspace-expand');
        if(button){
          const label=(expanded?'Restaurar tamanho de ':'Maximizar ')+WINDOW_LABELS[id];
          if(button.title!==label){button.textContent=expanded?'❐':'□';button.title=label;button.setAttribute('aria-label',label);}
        }
        modal.classList.toggle('tb-workspace-expanded',expanded);
        modal.setAttribute('aria-modal',wide||minimized(modal)?'false':'true');
      }else if(modal.dataset.tbWorkspaceActor){
        delete modal.dataset.tbWorkspaceStudentUid;delete modal.dataset.tbWorkspaceActor;
        delete modal.dataset.tbWorkspacePersistent;delete modal.dataset.tbBackdropClose;
        modal.classList.remove('tb-workspace-minimized','tb-workspace-expanded');
        reportPositions.delete(modal);
      }
      modal.classList.toggle('tb-workspace-window',active);
      modal.classList.toggle('tb-workspace-pane',wide&&active);
      modal.classList.toggle('tb-workspace-report-window',wide&&active);
    }
    syncTray(owned);
    const open=[...document.querySelectorAll('.modal-backdrop.open:not(.tb-workspace-minimized)')];
    const top=open.sort((a,b)=>(Number(a.dataset.tbModalOpenSeq)||0)-(Number(b.dataset.tbModalOpenSeq)||0)).at(-1);
    const blocked=!!top&&!owned.includes(top)&&!(wide&&EDITOR_MODALS.has(top.id));
    const visible=owned.filter(m=>!minimized(m));
    const layersChanged=document.body.classList.contains('tb-workspace-wide')!==wide||
      document.body.classList.contains('tb-workspace-has-reference')!==(wide&&!!visible.length)||
      document.body.classList.contains('tb-workspace-blocked')!==blocked;
    document.body.classList.toggle('tb-workspace-wide',wide);
    document.body.classList.toggle('tb-workspace-has-reference',wide&&!!visible.length);
    document.body.classList.toggle('tb-workspace-blocked',blocked);
    if(layersChanged)window.TeamBullsModalStackStability?.refresh?.();
    for(const modal of open)if(EDITOR_MODALS.has(modal.id)){
      modal.classList.toggle('tb-workspace-editor',wide);
      modal.setAttribute('aria-modal',wide&&visible.length&&!blocked?'false':'true');
    }
    if(wide){
      const paired=visible.some(m=>WRITING_WINDOWS.has(m.id))&&visible.some(m=>!WRITING_WINDOWS.has(m.id));
      for(const modal of visible)syncReportPosition(modal,paired);
    }
    if(reportDrag&&!canMove(reportDrag.modal))endReportDrag();
  }

  function ensureStyles(){
    if(document.getElementById('tb-trainer-workspace-style'))return;
    const style=document.createElement('style');style.id='tb-trainer-workspace-style';style.textContent=`
      .tb-trainer-tools{position:fixed;right:14px;bottom:18px;z-index:4200;display:none;gap:8px;align-items:center;padding:7px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(12,12,12,.94);box-shadow:0 12px 36px rgba(0,0,0,.45);backdrop-filter:blur(10px)}
      .tb-trainer-tools.visible{display:flex}.tb-trainer-tool{min-height:40px;border:1px solid rgba(198,61,61,.42);border-radius:10px;background:#211313;color:#fff;padding:0 11px;font:800 10px/1 'DM Mono',monospace;letter-spacing:.04em;cursor:pointer;white-space:nowrap}.tb-trainer-tool.secondary{background:#171717;border-color:rgba(255,255,255,.14)}
      .tb-workspace-sheet{max-width:720px}.tb-workspace-title-sub{margin:-5px 0 14px;color:#888;font:500 10px/1.4 'DM Mono',monospace}.tb-workspace-list{display:grid;gap:8px;max-height:min(58vh,560px);overflow:auto;padding-right:3px}.tb-workspace-section{margin:13px 0 7px;color:#aaa;font:800 10px/1.2 'DM Mono',monospace;letter-spacing:.07em}.tb-workspace-report{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;border:1px solid rgba(255,255,255,.09);border-radius:11px;background:#171717;color:#eee;padding:11px 12px}.tb-workspace-report[disabled]{opacity:.55}.tb-workspace-report strong{display:block;font-size:12px}.tb-workspace-report small{display:block;margin-top:4px;color:#888;font:500 9px/1.35 'DM Mono',monospace}.tb-workspace-status{flex:0 0 auto;color:#c7c7c7;font:800 9px/1 'DM Mono',monospace}.tb-workspace-empty{padding:16px;border:1px dashed rgba(255,255,255,.12);border-radius:10px;color:#777;font:500 10px/1.5 'DM Mono',monospace}.tb-private-note{width:100%;min-height:250px;resize:vertical}.tb-private-note-hint{margin:8px 0 14px;color:#777;font:500 9px/1.45 'DM Mono',monospace}.tb-note-status{min-height:18px;margin-top:8px;color:#888;font:600 9px/1.35 'DM Mono',monospace}

      .tb-report-windowbar,.tb-report-resize,.tb-workspace-blocked #tb-workspace-tray,#tb-workspace-tray[hidden]{display:none}
      .modal-backdrop.open.tb-workspace-minimized,.tb-workspace-window .tb-feedback-window-actions,.tb-workspace-window>.modal-sheet>.modal-handle{display:none!important}
      .tb-workspace-window .tb-report-windowbar{display:flex;align-items:center;gap:5px;position:sticky;top:-16px;z-index:30;margin:-16px -16px 14px;padding:7px 10px;background:var(--surface);border-bottom:1px solid var(--border-l)}
      .tb-report-windowbar button,#tb-workspace-tray button,.tb-workspace-pane>.tb-report-resize{border:1px solid var(--border-l);border-radius:7px;background:var(--surface);color:var(--text);font:700 18px/1 'DM Mono',monospace;cursor:pointer;min-height:34px;min-width:34px;padding:4px}
      .tb-report-windowbar button:hover,#tb-workspace-tray button:hover,.tb-report-windowbar button:focus-visible,.tb-workspace-pane>.tb-report-resize:focus-visible{border-color:var(--accent,#e11d48);color:var(--accent,#e11d48)}
      .tb-report-windowbar .tb-report-move{flex:1;min-width:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:0;font-size:11px;text-transform:uppercase;letter-spacing:.04em;cursor:default;user-select:none}
      .tb-report-windowbar .tb-workspace-expand{display:none}
      .tb-report-windowbar .tb-workspace-reports,#tb-workspace-tray button{font-size:10px;padding:0 9px;white-space:nowrap}
      #tb-workspace-tray{position:fixed;display:flex;gap:6px;z-index:4201;left:14px;bottom:22px;max-width:calc(100vw - 28px);overflow-x:auto;padding:4px;background:var(--surface);border-radius:10px;border:1px solid var(--border-l);box-shadow:0 6px 22px #0005}
      #tb-workspace-tray button{color:var(--text);border-color:var(--accent,#e11d48)}
      .tb-trainer-tools.visible~#tb-workspace-tray{max-width:calc(100vw - 520px)}
      .tb-workspace-window>.modal-sheet{padding:16px;overflow-wrap:anywhere;overscroll-behavior:contain;animation:none}
      .tb-workspace-window .checkin-view-photo-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr))}
      .tb-workspace-window .checkin-view-photo-grid>*{min-width:0}
      .tb-workspace-window .checkin-view-photo-grid img,.tb-workspace-window #compare-result img,.tb-workspace-window #photo-view-img{max-width:100%;object-fit:contain}
      .tb-workspace-window #photo-view-img{max-height:calc(var(--tb-report-height,85dvh) - 130px)}
      @media(min-width:900px) and (pointer:fine){
        body.tb-workspace-wide .modal-backdrop.tb-workspace-pane,body.tb-workspace-wide #modal-feedback.tb-workspace-pane{
          left:var(--tb-report-left);top:var(--tb-report-top);right:auto;bottom:auto;width:var(--tb-report-width);height:var(--tb-report-height);
          padding:0;max-height:none;align-items:stretch;pointer-events:auto!important;background:transparent;backdrop-filter:none;-webkit-backdrop-filter:none}
        body.tb-workspace-wide .modal-backdrop.tb-workspace-pane>.modal-sheet,body.tb-workspace-wide #modal-feedback.tb-workspace-pane>.modal-sheet{
          width:100%;max-width:100%;height:100%;max-height:100%;overflow-y:auto;border-radius:14px;box-shadow:0 12px 36px #0009;border:1px solid var(--border-l);padding-bottom:32px}
        body.tb-workspace-wide .modal-backdrop.tb-workspace-pane:focus-within>.modal-sheet{border-color:var(--accent,#e11d48)}
        .tb-workspace-pane .tb-workspace-list{max-height:none;overflow:visible}
        .tb-workspace-pane .tb-workspace-expand{display:block}
        .tb-workspace-pane:not(.tb-workspace-expanded) .tb-report-move{cursor:grab;touch-action:none}
        .tb-workspace-pane:not(.tb-workspace-expanded) .tb-report-move:before{content:'⠿ ';color:var(--text-dim);font-size:16px}
        .tb-workspace-pane .tb-report-move:active{cursor:grabbing}
        .tb-workspace-pane:not(.tb-workspace-expanded)>.tb-report-resize{display:block;position:absolute;right:2px;bottom:2px;z-index:32;min-width:26px;min-height:26px;color:var(--text-dim);border:0;border-radius:10px 0;cursor:nwse-resize;touch-action:none;user-select:none}
        body.tb-workspace-wide.tb-workspace-has-reference:not(.tb-workspace-blocked) .modal-backdrop.tb-workspace-editor{background:transparent;backdrop-filter:none;-webkit-backdrop-filter:none}
        body.tb-workspace-wide.tb-workspace-has-reference:not(.tb-workspace-blocked) .modal-backdrop.tb-workspace-editor>.modal-sheet{pointer-events:auto}
        body.tb-workspace-wide.tb-workspace-blocked .modal-backdrop.tb-workspace-pane,body.tb-workspace-wide.tb-workspace-blocked #modal-feedback.tb-workspace-pane{pointer-events:none!important}
        body.tb-workspace-wide.tb-workspace-blocked .tb-workspace-pane .modal-sheet{pointer-events:none!important}
      }
      @media(max-width:899px),(pointer:coarse){
        .tb-trainer-tools{right:10px;bottom:74px;left:10px;justify-content:center}.tb-trainer-tool{flex:1;padding:0 7px}.tb-workspace-sheet{max-height:88vh}.tb-workspace-list{max-height:52vh}
        #tb-workspace-tray,.tb-trainer-tools.visible~#tb-workspace-tray{max-width:calc(100vw - 20px);left:10px;bottom:calc(74px + env(safe-area-inset-bottom))}
        .tb-trainer-tools.visible~#tb-workspace-tray{bottom:calc(138px + env(safe-area-inset-bottom))}
        body:has(.tb-workspace-window.open:not(.tb-workspace-minimized)) #tb-workspace-tray{display:none}
        .tb-workspace-window>.modal-sheet{padding-bottom:max(22px,var(--safe-bottom,0px))}
        .tb-workspace-window .tb-report-windowbar{gap:4px;padding:6px 9px}
        .tb-workspace-window .tb-report-windowbar button{min-height:40px}
      }
    `;document.head.appendChild(style);
  }

  function ensureDock(){
    ensureStyles();let dock=document.getElementById('tb-trainer-tools');if(dock)return dock;
    dock=document.createElement('div');dock.id='tb-trainer-tools';dock.className='tb-trainer-tools';dock.setAttribute('aria-label','Ferramentas privadas do treinador');
    dock.innerHTML='<button type="button" class="tb-trainer-tool" id="tb-open-student-reports">📋 RELATÓRIOS / FOTOS</button><button type="button" class="tb-trainer-tool secondary" id="tb-open-private-note">✎ RASCUNHO</button><button type="button" class="tb-trainer-tool secondary" id="tb-open-previous-workout">TREINO ANTERIOR</button>';
    document.body.appendChild(dock);
    dock.querySelector('#tb-open-student-reports').addEventListener('click',openQuickReports);
    dock.querySelector('#tb-open-private-note').addEventListener('click',openPrivateNote);
    dock.querySelector('#tb-open-previous-workout').addEventListener('click',openPreviousWorkout);
    return dock;
  }
  function syncDock(){
    const dock=ensureDock(),student=trainerStudent();syncWorkspaceLayout();
    const visible=!!student&&PRESCRIPTION_SCREENS.has(activeScreenId())&&!reportViewerTransition&&(!anyOpenModal()||wideWorkspace()&&!document.body.classList.contains('tb-workspace-blocked'));
    dock.classList.toggle('visible',visible);
    if(visible){
      const previous=dock.querySelector('#tb-open-previous-workout');
      previous.hidden=typeof VIEW_STUDENT_WORKOUT==='undefined'||!VIEW_STUDENT_WORKOUT||!(student.workouts||[]).some(workout=>workout.id===VIEW_STUDENT_WORKOUT.id);
      dock.querySelector('#tb-open-private-note').title='Rascunho privado de '+studentName();dock.querySelector('#tb-open-student-reports').title='Relatórios e fotos de '+studentName();}
  }
  function scheduleDockSync(){
    if(dockSyncFrame)cancelAnimationFrame(dockSyncFrame);
    dockSyncFrame=requestAnimationFrame(()=>{dockSyncFrame=0;syncDock();});
  }

  function ensureReportsModal(){
    let modal=document.getElementById('tb-trainer-reports-modal');if(modal)return modal;
    modal=document.createElement('div');modal.id='tb-trainer-reports-modal';modal.className='modal-backdrop';modal.dataset.tbBackdropClose='allow';modal.innerHTML=`<div class="modal-sheet tb-workspace-sheet"><div class="modal-handle"></div><div class="modal-title" id="tb-trainer-reports-title">Relatórios e fotos</div><div class="tb-workspace-title-sub" id="tb-trainer-reports-sub"></div><div id="tb-trainer-reports-content" class="tb-workspace-list"></div><button type="button" class="btn-ghost" id="tb-trainer-reports-refresh">ATUALIZAR</button><button type="button" class="btn-ghost" onclick="closeModal('tb-trainer-reports-modal')">FECHAR</button></div>`;
    document.body.appendChild(modal);modal.querySelector('#tb-trainer-reports-refresh').addEventListener('click',()=>loadQuickReports(true));return modal;
  }
  function questionnaireLabel(q){
    try{if(typeof v109ReportModeLabel==='function'&&typeof v109ReportMode==='function')return v109ReportModeLabel(v109ReportMode(q));}catch(error){}
    return q?.reportType==='photo-only'?'Somente fotos':q?.reportType==='written-only'?'Relatório escrito':'Relatório solicitado';
  }
  function syncReportViewerCaches(weekly,questionnaires){
    const safeWeekly=Array.isArray(weekly)?weekly:[],safeQuestionnaires=Array.isArray(questionnaires)?questionnaires:[];
    try{if(typeof WEEKLY_CHECKINS!=='undefined')WEEKLY_CHECKINS=safeWeekly;}catch(error){console.warn('[Team Bulls] Não foi possível sincronizar relatórios semanais do visualizador.',error);}
    try{if(typeof TS_QUEST_CACHE!=='undefined')TS_QUEST_CACHE=safeQuestionnaires;}catch(error){console.warn('[Team Bulls] Não foi possível sincronizar relatórios solicitados do visualizador.',error);}
  }
  function reportViewerIsOpen(id){return !!document.getElementById(String(id||''))?.classList.contains('open');}
  function reportViewerError(error){
    console.error('[Team Bulls] Falha ao abrir relatório rápido',error);
    if(typeof showToast==='function')showToast('Não foi possível abrir o relatório. Tente novamente.',true);
  }
  async function openExistingReport(viewer,targetModalId){
    if(typeof viewer!=='function'||!targetModalId)return false;
    reportViewerTransition=true;syncDock();
    let result;
    try{
      result=viewer();
      await Promise.resolve();
      if(!reportViewerIsOpen(targetModalId))await Promise.resolve(result);
      else if(result&&typeof result.then==='function')result.catch(error=>console.error('[Team Bulls] Falha ao carregar conteúdo do relatório',error));
      if(!reportViewerIsOpen(targetModalId))throw new Error('Visualizador não abriu: '+targetModalId);
      return true;
    }catch(error){reportViewerError(error);return false;}
    finally{requestAnimationFrame(()=>{reportViewerTransition=false;syncDock();});}
  }
  function renderQuickReports(weekly,questionnaires){
    const host=document.getElementById('tb-trainer-reports-content');if(!host)return;
    weekly=Array.isArray(weekly)?weekly:[];questionnaires=Array.isArray(questionnaires)?questionnaires:[];
    syncReportViewerCaches(weekly,questionnaires);
    const parts=[];
    parts.push('<div class="tb-workspace-section">RELATÓRIOS SEMANAIS</div>');
    if(weekly.length)parts.push(...weekly.slice(0,12).map(item=>{const photos=Array.isArray(item.photoIds)?item.photoIds.length:6;return`<button type="button" class="tb-workspace-report" data-tb-weekly="${safe(item.id)}"><span><strong>${safe(item.requestKind==='manual'?'Relatório extra':'Relatório semanal')}</strong><small>${safe(reportDateCaption(item,'weekly'))} · ${Number(item.weight||0)>0?safe(Number(item.weight).toLocaleString('pt-BR',{maximumFractionDigits:1}))+' kg · ':''}${photos} foto(s)</small></span><span class="tb-workspace-status">ABRIR ›</span></button>`;}));
    else parts.push('<div class="tb-workspace-empty">Nenhum relatório semanal enviado por este aluno.</div>');
    parts.push('<div class="tb-workspace-section">RELATÓRIOS SOLICITADOS</div>');
    if(questionnaires.length)parts.push(...questionnaires.slice(0,12).map(q=>{const answered=!!q.answered,photos=Array.isArray(q.photoIds)?q.photoIds.length:0;return`<button type="button" class="tb-workspace-report" data-tb-questionnaire="${safe(q.id)}" ${answered?'':'disabled'}><span><strong>${safe(questionnaireLabel(q))}</strong><small>${safe(reportDateCaption(q,'questionnaire'))}${answered?` · ${photos} foto(s)`:''}</small></span><span class="tb-workspace-status">${answered?'ABRIR ›':safe(trainerRequestStatusLabel(q._requestState))}</span></button>`;}));
    else parts.push('<div class="tb-workspace-empty">Nenhuma solicitação de relatório encontrada.</div>');
    host.innerHTML=parts.join('');
    host.querySelectorAll('[data-tb-weekly]').forEach(button=>button.addEventListener('click',()=>{const id=button.dataset.tbWeekly;if(typeof viewWeeklyCheckin==='function')openExistingReport(()=>viewWeeklyCheckin(id),'modal-weekly-checkin-view');}));
    host.querySelectorAll('[data-tb-questionnaire]').forEach(button=>button.addEventListener('click',()=>{const id=button.dataset.tbQuestionnaire;if(typeof viewQuestionnaire==='function')openExistingReport(()=>viewQuestionnaire(id,true),'modal-view-quest');}));
  }
  function cachedReports(studentUid){
    const entry=reportCache.get(String(studentUid||''));
    if(!entry||Date.now()-entry.savedAt>REPORT_CACHE_TTL)return null;
    return entry;
  }
  function storeReports(studentUid,weekly,questionnaires){
    const key=String(studentUid||'');if(!key)return;
    reportCache.delete(key);
    reportCache.set(key,{savedAt:Date.now(),weekly,questionnaires});
    while(reportCache.size>REPORT_CACHE_MAX_STUDENTS)reportCache.delete(reportCache.keys().next().value);
  }
  async function loadQuickReports(force=false){
    const student=trainerStudent(),host=document.getElementById('tb-trainer-reports-content');if(!student||!host)return;
    if(!force){const cached=cachedReports(student.uid);if(cached){renderQuickReports(cached.weekly,cached.questionnaires);return;}}
    const token=++reportLoadToken,actor=CURRENT_USER.uid;
    const current=()=>token===reportLoadToken&&trainerStudent()?.uid===student.uid&&CURRENT_USER.uid===actor;
    host.innerHTML='<div class="tb-workspace-empty">Carregando relatórios e referências fotográficas…</div>';
    try{
      const weeklyPromise=typeof fetchWeeklyCheckins==='function'?fetchWeeklyCheckins(student.uid):cloudGet(db.collection('weeklyCheckins').where('studentId','==',student.uid),'relatórios semanais rápidos').then(s=>s.docs.map(d=>({...d.data(),id:d.id})));
      const questionnairePromise=cloudGet(db.collection('questionnaires').where('studentId','==',student.uid),'relatórios rápidos').then(s=>s.docs.map(d=>({...d.data(),id:d.id})));
      const [weeklyRaw,questionnairesRaw]=await Promise.all([weeklyPromise,questionnairePromise]);if(!current())return;
      const weekly=(Array.isArray(weeklyRaw)?weeklyRaw:[]).filter(row=>row.studentId===student.uid).sort((a,b)=>reportTimelineDate(b,'weekly').localeCompare(reportTimelineDate(a,'weekly')));
      const raw=(Array.isArray(questionnairesRaw)?questionnairesRaw:[]).filter(q=>q.studentId===student.uid&&(!q.trainerId||q.trainerId===CURRENT_USER.uid));
      if(raw.some(q=>q.reportType==='monthly'&&!q.answered&&!q.cancelledAt)){
        const answered=raw.filter(q=>q.answered&&!q.cancelledAt)
          .sort((a,b)=>reportTimelineDate(b,'questionnaire').localeCompare(reportTimelineDate(a,'questionnaire')));
        renderQuickReports(weekly,answered);
      }
      const states=await classifyTrainerRequests(raw);
      if(!current())return;
      const questionnaires=raw.filter(q=>!['superseded','cancelled'].includes(states.get(q.id))).map(q=>q.answered?q:{...q,_requestState:states.get(q.id)}).sort((a,b)=>reportTimelineDate(b,'questionnaire').localeCompare(reportTimelineDate(a,'questionnaire'))||
        (b.answeredAt?.seconds||b.createdAt?.seconds||0)-(a.answeredAt?.seconds||a.createdAt?.seconds||0));
      storeReports(student.uid,weekly,questionnaires);
      renderQuickReports(weekly,questionnaires);
    }catch(error){if(token!==reportLoadToken)return;host.innerHTML='<div class="tb-workspace-empty">Não foi possível carregar os relatórios agora. Verifique a conexão e tente novamente.</div>';}
  }
  function raiseReference(id){
    const modal=document.getElementById(id);if(!modal?.classList.contains('open'))return;
    if(window.TeamBullsModalStackStability?.bringToFront){window.TeamBullsModalStackStability.bringToFront(modal);return;}
    const latest=Math.max(0,...[...document.querySelectorAll('.modal-backdrop.open')].map(item=>Number(item.dataset.tbModalOpenSeq)||0));
    modal.dataset.tbModalOpenSeq=String(latest+1);
    window.TeamBullsModalStackStability?.refresh?.();
  }
  function openQuickReports(){
    const student=trainerStudent();if(!student)return;ensureReportsModal();document.getElementById('tb-trainer-reports-title').textContent='Relatórios e fotos';document.getElementById('tb-trainer-reports-sub').textContent=studentName()+' · consulta rápida sem sair da prescrição';openModal('tb-trainer-reports-modal');raiseReference('tb-trainer-reports-modal');syncDock();loadQuickReports(false);
  }


  let previousWorkoutContext=null;
  function previousWorkoutOptions(){
    const student=trainerStudent(),current=typeof VIEW_STUDENT_WORKOUT!=='undefined'?VIEW_STUDENT_WORKOUT:null;
    if(!student||!current||!(student.workouts||[]).some(workout=>workout.id===current.id))return[];
    return(student.workouts||[]).filter(workout=>workout.id!==current.id&&(!current.startDate||!workout.startDate||workout.startDate<=current.startDate))
      .slice().sort((a,b)=>String(b.startDate||'').localeCompare(String(a.startDate||''))||(Number(b.createdAt?.seconds)||0)-(Number(a.createdAt?.seconds)||0));
  }
  function renderPreviousWorkout(){
    const context=previousWorkoutContext,student=trainerStudent();
    if(!context||!student||context.studentUid!==student.uid||context.trainerUid!==CURRENT_USER.uid)return false;
    const select=document.getElementById('tb-previous-workout-select'),week=Number(document.getElementById('tb-previous-workout-week')?.value)||1;
    const workout=(student.workouts||[]).find(item=>String(item.id)===String(select.value));
    const host=document.getElementById('tb-previous-workout-content');
    if(!workout){host.innerHTML='<div class="tb-workspace-empty">Este aluno ainda não tem outro protocolo anterior salvo.</div>';return false;}
    const days=getWorkoutDays(workout);
    host.innerHTML='<div class="plan-help form-group">'+safe(workout.name)+' · início '+safe(dateLabel(workout.startDate))+' · atualização '+safe(dateLabel(workout.updateDate))+'</div>'+
      days.map(day=>'<section class="form-group"><h3 class="modal-title">'+safe(day.name)+'</h3>'+exercisesForDay(workout,day.name).map(exercise=>{
        const summary=prescriptionCompactSummary(exercise,week),techniques=resolveWeekTechniqueConfig(exercise,week).techniqueIds;
        const names=techniques.map(id=>TECHNIQUE_CATALOG.items.find(item=>item.id===id)).filter(Boolean).map(item=>item.code+' · '+item.name);
        return'<article class="tb-workspace-empty"><strong>'+safe(exercise.name)+'</strong><p>'+safe(summary.reps)+(summary.ger?' · '+safe(summary.ger):'')+'</p>'+
          (names.length?'<p>'+safe(names.join(' / '))+'</p>':'')+
          (exercise.instructions?'<p>'+safe(exercise.instructions).replace(/\n/g,'<br>')+'</p>':'')+'</article>';
      }).join('')+'</section>').join('');
    return true;
  }
  function openPreviousWorkout(){
    const student=trainerStudent();if(!student||typeof VIEW_STUDENT_WORKOUT==='undefined'||!VIEW_STUDENT_WORKOUT||!(student.workouts||[]).some(workout=>workout.id===VIEW_STUDENT_WORKOUT.id))return false;
    previousWorkoutContext={studentUid:student.uid,trainerUid:CURRENT_USER.uid};
    let modal=document.getElementById('tb-trainer-previous-workout-modal');
    if(!modal){
      modal=document.createElement('div');modal.id='tb-trainer-previous-workout-modal';modal.className='modal-backdrop';
      modal.innerHTML='<div class="modal-sheet tb-workspace-sheet"><div class="modal-handle"></div><div class="modal-title">Treino anterior</div><div class="tb-workspace-title-sub" id="tb-previous-workout-student"></div><div class="form-group"><label class="form-label" for="tb-previous-workout-select">Protocolo para consultar</label><select class="form-input" id="tb-previous-workout-select"></select></div><div class="form-group"><label class="form-label" for="tb-previous-workout-week">Semana da prescrição</label><select class="form-input" id="tb-previous-workout-week"></select></div><div id="tb-previous-workout-content"></div><button type="button" class="btn-ghost" onclick="closeModal(\'tb-trainer-previous-workout-modal\')">FECHAR</button></div>';
      document.body.appendChild(modal);
      modal.querySelector('#tb-previous-workout-select').addEventListener('change',renderPreviousWorkout);
      const weeks=modal.querySelector('#tb-previous-workout-week');
      for(let week=1;week<=8;week++){const option=document.createElement('option');option.value=String(week);option.textContent='Semana '+week;weeks.appendChild(option);}
      weeks.addEventListener('change',renderPreviousWorkout);
    }
    document.getElementById('tb-previous-workout-student').textContent=studentName()+' · comparação com '+VIEW_STUDENT_WORKOUT.name;
    const select=document.getElementById('tb-previous-workout-select');select.replaceChildren();
    for(const workout of previousWorkoutOptions()){
      const option=document.createElement('option');option.value=String(workout.id);option.textContent=workout.name+(workout.startDate?' · '+dateLabel(workout.startDate):'');select.appendChild(option);
    }
    document.getElementById('tb-previous-workout-week').value='1';
    renderPreviousWorkout();openModal(modal.id);raiseReference(modal.id);syncDock();return true;
  }

  function ensureNoteModal(){
    let modal=document.getElementById('tb-trainer-note-modal');if(modal)return modal;
    modal=document.createElement('div');modal.id='tb-trainer-note-modal';modal.className='modal-backdrop';modal.dataset.tbBackdropClose='block';modal.innerHTML=`<div class="modal-sheet tb-workspace-sheet"><div class="modal-handle"></div><div class="modal-title">Rascunho privado</div><div class="tb-workspace-title-sub" id="tb-private-note-student"></div><textarea id="tb-private-note-text" class="form-input tb-private-note" maxlength="${NOTE_MAX}" rows="10" placeholder="Ex.: pontos observados nas fotos, ajustes para próximo treino, estratégia da dieta, lembretes para a próxima revisão…"></textarea><div class="tb-private-note-hint">Somente sua conta de treinador pode acessar este rascunho. O aluno não recebe nem consegue consultar este conteúdo.</div><button type="button" class="btn-primary" id="tb-private-note-save">SALVAR RASCUNHO</button><button type="button" class="btn-ghost" onclick="closeModal('tb-trainer-note-modal')">FECHAR</button><div class="tb-note-status" id="tb-private-note-status"></div></div>`;
    document.body.appendChild(modal);modal.querySelector('#tb-private-note-save').addEventListener('click',savePrivateNote);return modal;
  }
  function trainerPrivateRef(){const user=typeof CURRENT_USER!=='undefined'?CURRENT_USER:null;if(user?.role!=='trainer'||!db)return null;return db.collection('trainerSupplementCatalog').doc(user.uid);}
  async function readPrivateNote(studentUid){
    const ref=trainerPrivateRef();if(!ref)return'';const snap=await cloudGet(ref,'rascunho privado do treinador');if(!snap.exists)return'';const data=snap.data()||{},entry=data.studentNotes&&typeof data.studentNotes==='object'?data.studentNotes[studentUid]:null;return String(typeof entry==='string'?entry:entry?.text||'').slice(0,NOTE_MAX);
  }
  async function openPrivateNote(){
    const student=trainerStudent();if(!student)return;ensureNoteModal();const text=document.getElementById('tb-private-note-text'),status=document.getElementById('tb-private-note-status');if(text.dataset.trainerUid===CURRENT_USER.uid&&text.dataset.studentUid===student.uid&&(text.dataset.loaded==='1'||text.dataset.dirty==='1')){openModal('tb-trainer-note-modal');raiseReference('tb-trainer-note-modal');syncDock();return;}const actor=CURRENT_USER.uid;document.getElementById('tb-private-note-student').textContent=studentName()+' · rascunho individual deste aluno';text.value='';text.dataset.trainerUid=actor;text.dataset.studentUid=student.uid;text.dataset.loaded='0';text.dataset.dirty='0';text.oninput=()=>{text.dataset.dirty='1';};status.textContent='Carregando…';openModal('tb-trainer-note-modal');raiseReference('tb-trainer-note-modal');syncDock();
    try{const value=await readPrivateNote(student.uid);if(text.dataset.studentUid!==student.uid||trainerStudent()?.uid!==student.uid||CURRENT_USER?.uid!==actor)return;text.dataset.loaded='1';if(text.dataset.dirty!=='1')text.value=value;status.textContent=value?'Rascunho carregado.':'Nenhuma anotação salva ainda.';}catch(error){status.textContent='Não foi possível carregar agora.';}
  }
  async function savePrivateNote(){
    const student=trainerStudent(),text=document.getElementById('tb-private-note-text'),status=document.getElementById('tb-private-note-status'),ref=trainerPrivateRef();if(!student||!text||!ref)return;const actor=CURRENT_USER.uid,targetUid=String(text.dataset.studentUid||'');if(targetUid!==student.uid||text.dataset.trainerUid!==actor){status.textContent='O aluno ativo mudou. Feche e abra o rascunho novamente.';return;}const value=String(text.value||'').normalize('NFKC').trim().slice(0,NOTE_MAX);
    if(typeof beginAction==='function'&&!beginAction('trainer-private-note','tb-trainer-note-modal'))return;status.textContent='Salvando…';
    try{
      const snap=await cloudGet(ref,'verificar rascunhos privados'),now=new Date().toISOString();
      if(CURRENT_USER?.uid!==actor||trainerStudent()?.uid!==targetUid||text.dataset.trainerUid!==actor)return;
      if(snap.exists){const data=snap.data()||{},notes=data.studentNotes&&typeof data.studentNotes==='object'?{...data.studentNotes}:{},previous=notes[targetUid]&&typeof notes[targetUid]==='object'?notes[targetUid]:{};notes[targetUid]={...previous,text:value,updatedAt:now};await cloudWrite(ref.set({trainerId:CURRENT_USER.uid,studentNotes:notes,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}),'salvar rascunho privado');}
      else{await cloudWrite(ref.set({trainerId:CURRENT_USER.uid,items:[],studentNotes:{[targetUid]:{text:value,updatedAt:now}},updatedAt:firebase.firestore.FieldValue.serverTimestamp()}),'criar rascunho privado');}
      status.textContent='✓ Rascunho salvo. Apenas você pode acessá-lo.';if(typeof showToast==='function')showToast('✓ Rascunho privado salvo');
    }catch(error){status.textContent=typeof cloudWriteError==='function'?cloudWriteError(error,'salvar o rascunho'):'Não foi possível salvar o rascunho.';}
    finally{if(typeof endAction==='function')endAction('trainer-private-note','tb-trainer-note-modal');}
  }

  function wrapUiFunction(name){
    const base=window[name];if(typeof base!=='function'||base.__tbTrainerWorkspace)return;
    const wrapped=function(){
      if(name==='openSendQuestionnaireModal'&&windowOwned(document.getElementById('modal-send-quest')))return restoreWindow('modal-send-quest');
      if(name==='openModal'){
        const modal=document.getElementById(String(arguments[0]||''));
        if(modal&&REFERENCE_MODALS.has(modal.id)&&trainerStudent()){
          if(!modal.classList.contains('open')){
            modal.dataset.tbWorkspaceStudentUid=trainerStudent().uid;
            modal.dataset.tbWorkspaceActor=CURRENT_USER.uid;
            prepareReportWindow(modal);
          }else if(windowOwned(modal)){
            modal.classList.remove('tb-workspace-minimized');raiseReference(modal.id);
          }
        }
      }
      const result=base.apply(this,arguments);
      if(name==='openModal'&&REFERENCE_MODALS.has(String(arguments[0]||'')))syncDock();
      else scheduleDockSync();
      return result;
    };
    wrapped.__tbTrainerWorkspace=true;window[name]=wrapped;
  }
  function observeModal(modal){
    if(!(modal instanceof HTMLElement)||!modal.classList.contains('modal-backdrop')||observedModals.has(modal))return;
    observedModals.add(modal);
    const observer=new MutationObserver(scheduleDockSync);
    observer.observe(modal,{attributes:true,attributeFilter:['class']});
  }
  function bindModalObservers(root=document){
    if(root instanceof HTMLElement&&root.classList.contains('modal-backdrop'))observeModal(root);
    root.querySelectorAll?.('.modal-backdrop').forEach(observeModal);
  }
  function watchModalState(){
    bindModalObservers(document);
    const additionsObserver=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node instanceof HTMLElement)bindModalObservers(node);}))); 
    additionsObserver.observe(document.body,{subtree:true,childList:true});
  }
  function install(){
    ensureStyles();ensureDock();ensureReportsModal();ensureNoteModal();
    ['showScreen','openModal','closeModal','openSendQuestionnaireModal'].forEach(wrapUiFunction);
    watchModalState();bindReportDragging();syncDock();
    window.addEventListener('pageshow',scheduleDockSync,{passive:true});
    window.addEventListener('resize',scheduleDockSync,{passive:true});
    window.addEventListener('team-bulls-runtime-state',scheduleDockSync);
    window.TeamBullsTrainerWorkspace=Object.freeze({version:'10.10.9-workspace9',sync:syncDock,restore:restoreWindow,openReports:openQuickReports,openNote:openPrivateNote,openPreviousWorkout,refreshReports:()=>loadQuickReports(true)});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
