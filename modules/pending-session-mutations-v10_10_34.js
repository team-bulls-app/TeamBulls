/* Team Bulls v10.10.34 — edição/exclusão segura de registros ainda pendentes de sincronização. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_PENDING_SESSION_MUTATIONS_101034__)return;
  window.__TEAM_BULLS_PENDING_SESSION_MUTATIONS_101034__=true;

  const VERSION='10.10.63-pendingsession5';

  const perf=()=>window.TeamBullsSessionPerformance||null;
  const studentCloud=()=>{
    try{return CURRENT_USER?.role==='student'&&!!CURRENT_USER.uid&&(MODE==='cloud'||(MODE==='local'&&CURRENT_USER.offlineRegistered===true));}catch(error){return false;}
  };
  const pending=id=>studentCloud()&&!!perf()?.hasPending?.(String(id||''));
  const permissionLike=error=>{
    const code=String(error?.code||'').toLowerCase(),message=String(error?.message||'').toLowerCase();
    return code.includes('permission-denied')||code.includes('not-found')||message.includes('missing or insufficient permissions')||message.includes('not found');
  };

  function installEditPatch(){
    if(typeof saveEditSession!=='function'||saveEditSession.__tbPendingSessionMutation)return false;
    const base=saveEditSession;
    const wrapped=async function(){
      const sessionId=String(typeof EDIT_SESSION_ID!=='undefined'&&EDIT_SESSION_ID||'');
      if(!sessionId||!pending(sessionId))return base.apply(this,arguments);

      const date=String(document.getElementById('edit-session-date')?.value||'');
      if(!date){alert('Selecione a data!');return;}
      const week=parseInt(document.getElementById('edit-session-week')?.value,10);
      if(!week||week<1||week>8){alert('Selecione a semana de treino!');return;}
      const note=String(document.getElementById('edit-session-note')?.value||'').trim();
      const sets=readSessionSetRows('edit-sets-editor');if(!sets)return;
      if(!sets.length){if(typeof deleteEditedSession==='function')deleteEditedSession();return;}

      const ownerUid=CURRENT_USER.uid,wid=EDIT_SESSION_WID||CUR_WORKOUT,eid=EDIT_SESSION_EID||CUR_EX,e=getE(wid,eid);
      const current=()=>CURRENT_USER?.uid===ownerUid&&EDIT_SESSION_ID===sessionId&&studentCloud();
      if(!e){showToast('O exercício ainda está carregando. Os campos foram mantidos.',true);return false;}
      if(sets.length>60){alert('Registre no máximo 60 séries por sessão. Os campos foram mantidos.');return false;}
      const variant=selectedVariantData(e,'edit-session-variant');
      const performedTechniqueMode=selectedEditPerformedTechniqueMode(e);
      if(!beginAction('edit-session','modal-edit-session'))return;
      try{
        const queued=await perf()?.updatePending?.(sessionId,{date,week,note,sets,exerciseName:e.name,performedTechniqueMode,...variant});
        if(!current())return false;
        // Se a fila desapareceu entre o toque e a edição, a sincronização terminou:
        // nesse caso o fluxo canônico remoto já pode editar o documento existente.
        if(!queued){
          endAction('edit-session','modal-edit-session');
          if(perf()?.isDeleted?.(sessionId)){showToast('Este registro foi excluído. Abra o exercício novamente.',true);return false;}
          return base.apply(this,arguments);
        }
        // updatePending projects and re-sorts by date before returning. Never
        // reapply a patch by the previous array position or rewrite the archive.
        const edited=getE(wid,eid)?.sessions?.find(session=>String(session.id)===sessionId);
        if(edited&&perf()?.hasPending(sessionId))Object.assign(edited,{pendingSync:true});
        void window.TeamBullsWorkflowDrafts?.confirmed?.('modal-edit-session');
        closeModal('modal-edit-session');
        if(CUR_WORKOUT===wid&&CUR_EX===eid)renderExercise();
        showToast('✓ Registro atualizado. A sincronização continuará em segundo plano.');
        return true;
      }catch(error){
        console.error('[Team Bulls] edição de registro pendente',error);
        alert('Erro ao editar: '+(error?.message||error));
      }finally{
        endAction('edit-session','modal-edit-session');
      }
    };
    wrapped.__tbPendingSessionMutation=true;wrapped.__tbBase=base;saveEditSession=wrapped;return true;
  }

  function installDeletePatch(){
    if(typeof performDeleteSession!=='function')return false;
    if(performDeleteSession.__tbDurableSessionDelete)return true;
    // The core entry point now persists the deletion intent through the same
    // runtime for both synced and unsynced records, including registered offline.
    const base=performDeleteSession;
    const wrapped=function(){return base.apply(this,arguments);};
    wrapped.__tbPendingSessionMutation=true;wrapped.__tbDurableSessionDelete=true;wrapped.__tbBase=base;performDeleteSession=wrapped;return true;
  }

  function install(){
    if(!perf())return false;
    return installEditPatch()&&installDeletePatch();
  }
  if(!install()){
    window.addEventListener('team-bulls-runtime-state',install);
    [300,900,1800,3600].forEach(delay=>setTimeout(install,delay));
  }
  window.TeamBullsPendingSessionMutations=Object.freeze({version:VERSION,install,isPending:pending});
})();
