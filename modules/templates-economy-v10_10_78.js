/* Modelos do treinador e controle de mídia sob demanda. */
(()=>{
  'use strict';
  if(window.TeamBullsCareTools)return;
  const version='10.10.78-tools1',preference='team_bulls_media_mode_v1';
  const modes={auto:'Automático',on:'Ligado',off:'Desligado'};
  const presets=[
    {id:'weekly_report',title:'Acompanhamento semanal',body:'Olá, {nome}! Obrigado por enviar a atualização da semana.\n\nO que funcionou melhor na sua rotina? Me conte também o que mais dificultou seguir o plano.'},
    {id:'monthly_full',title:'Revisão mensal',body:'Olá, {nome}! Vamos revisar o último mês.\n\nQual mudança você mais percebeu desde a última avaliação? Vamos usar essa resposta para definir a prioridade do próximo ciclo.'},
    {id:'weekly_training',title:'Retorno sobre os treinos',body:'Oi, {nome}! Como ficaram as últimas séries do treino? Se algum exercício trouxe desconforto ou dúvida na execução, me diga qual foi e em que momento aconteceu.'},
    {id:'weekly_diet',title:'Organização das refeições',body:'Oi, {nome}! Qual refeição foi mais difícil de organizar nesta semana? Me conte os horários e as opções que você teve à disposição para avaliarmos juntos.'}
  ];
  let mode='auto',editor=null;
  function readMode(){
    try{const saved=localStorage.getItem(preference);return saved==='on'||saved==='off'?saved:'auto';}
    catch{return 'auto';}
  }
  function economy(){
    if(mode!=='auto')return mode==='on';
    const connection=navigator.connection||navigator.mozConnection||navigator.webkitConnection;
    return !!(connection?.saveData||connection?.type==='cellular'||/^(slow-)?2g$/.test(connection?.effectiveType));
  }
  function showMode(temporary=false){
    const host=document.getElementById('tb-care-economy');
    if(!host)return;
    for(const button of host.querySelectorAll('button[data-mode]')){
      const selected=button.dataset.mode===mode;
      button.setAttribute('aria-pressed',String(selected));button.classList.toggle('active',selected);
    }
    const info=host.querySelector('[role=status]');
    info.textContent=(economy()?'Economia ativa':'Carregamento normal')+
      (temporary?' · preferência temporária, sem acesso ao armazenamento':' · preferência deste aparelho');
  }
  function setMode(next){
    mode=next;
    try{localStorage.setItem(preference,mode);showMode();}
    catch{showMode(true);}
  }
  function settings(){
    const grid=document.querySelector('#screen-settings .settings-grid');
    if(!grid||grid.querySelector('#tb-care-economy'))return;
    const host=document.createElement('section');
    host.id='tb-care-economy';host.className='settings-card';
    host.innerHTML='<h3>Conexão econômica</h3><div class="setting-switch" role="group" aria-label="Modo de conexão econômica"></div>'+
      '<p class="setting-value" role="status"></p><p class="pdf-note">As fotos das galerias e os vídeos de exercícios abrem ao toque. A confirmação das entregas e os backups continuam funcionando.</p>'+
      '<p class="pdf-note">O automático usa a economia de dados, a rede móvel ou o sinal 2G quando identificados pelo navegador. Se o aparelho não informar a rede, use Ligado para economizar.</p>';
    for(const [key,label] of Object.entries(modes)){
      const button=document.createElement('button');
      button.type='button';button.dataset.mode=key;button.textContent=label;
      button.addEventListener('click',()=>setMode(key));host.querySelector('.setting-switch').append(button);
    }
    grid.insertBefore(host,grid.children[1]||null);showMode();
  }

  // The gallery's original controls still open the selected photo with their
  // own authorization checks. Do not retain URLs, records or user data here.
  function deferImage(image){
    if(!image?.isConnected)return false;
    const holder=image.closest('.photo-thumb,.free-meal-log-card,.tb-report-photo-button');
    if(!holder||!economy())return false;
    if(image.hasAttribute('src')||holder.hasAttribute('data-care-deferred'))return true;
    holder.dataset.careDeferred='1';
    const label=document.createElement(holder.tagName==='BUTTON'?'span':'button');
    if(label.tagName==='BUTTON'){
      label.type='button';
      label.setAttribute('aria-label','Abrir foto · '+image.alt);
    }
    label.className='tb-care-photo';label.textContent='Ver foto';
    image.before(label);
    return true;
  }

  function context(){
    try{
      const workspace=document.getElementById('modal-feedback')?.dataset;
      if(MODE!=='cloud'||CURRENT_USER?.role!=='trainer'||!CURRENT_USER.uid||
         auth?.currentUser?.uid!==CURRENT_USER.uid||!VIEW_STUDENT?.uid||
         (CURRENT_USER.status&&CURRENT_USER.status!=='active')||
         (workspace?.tbWorkspaceActor&&workspace.tbWorkspaceActor!==CURRENT_USER.uid)||
         (workspace?.tbWorkspaceStudentUid&&workspace.tbWorkspaceStudentUid!==VIEW_STUDENT.uid)||
         (VIEW_STUDENT.trainerId&&VIEW_STUDENT.trainerId!==CURRENT_USER.uid))return null;
      return {owner:CURRENT_USER.uid,subject:VIEW_STUDENT.uid};
    }catch{return null;}
  }
  const modal=()=>document.getElementById('modal-feedback');
  function current(state){
    const active=context();
    return state===editor&&active?.owner===state.owner&&active?.subject===state.subject&&
      state.root.isConnected&&modal()?.classList.contains('open');
  }

  // Keep user templates separate from student drafts and their backup queue.
  // Use an atomic compare-and-set to avoid overwriting another open tab.
  function database(state,change){
    return new Promise((resolve,reject)=>{
      const opening=indexedDB.open('team-bulls-feedback-templates',1);
      let settled=false,db,tx;
      const stop=reason=>{
        if(settled)return;settled=true;
        clearTimeout(timeout);try{tx?.abort();}catch{}db?.close();reject(new Error(reason));
      };
      const timeout=setTimeout(()=>stop('storage'),5000);
      opening.onerror=opening.onblocked=()=>stop('storage');
      opening.onupgradeneeded=()=>{
        const data=opening.result.createObjectStore('templates',{keyPath:['owner','id']});
        data.createIndex('owner','owner');
      };
      opening.onsuccess=()=>{
        db=opening.result;
        if(settled||!current(state)){db.close();stop('closed');return;}
        try{
          tx=db.transaction('templates',change?'readwrite':'readonly');
          const data=tx.objectStore('templates');
          let rows;
          tx.onerror=tx.onabort=()=>stop('storage');
          tx.oncomplete=()=>{
            if(settled)return;
            db.close();settled=true;clearTimeout(timeout);resolve(rows);
          };
          const list=()=>{
            const result=data.index('owner').getAll(state.owner);
            result.onsuccess=()=>{rows=result.result.filter(row=>row.owner===state.owner&&
              typeof row.title==='string'&&typeof row.body==='string'&&typeof row.id==='string'&&row.id.startsWith('custom-'));};
          };
          if(!change){list();return;}
          const key=[state.owner,change.id],previous=data.get(key);
          previous.onsuccess=()=>{
            if(!current(state)){stop('closed');return;}
            if((previous.result?.revision||0)!==change.revision){stop('conflict');return;}
            if(change.remove)data.delete(key);
            else data.put({owner:state.owner,id:change.id,title:change.title,body:change.body,revision:change.revision+1});
            list();
          };
        }catch{stop('storage');}
      };
    });
  }

  function buildLibrary(scope){
    const input=document.getElementById('input-feedback');
    if(!input||!modal()?.contains(input))return;
    const root=document.createElement('details');
    root.id='tb-care-library';
    // The workflow draft collector skips all controls in an auxiliary draft bar.
    root.dataset.workflowDraftBar='templates';
    root.innerHTML='<summary>Modelos de feedback</summary><div class="tb-care-content">'+
      '<div class="tb-care-actions"><select class="form-input" aria-label="Escolher modelo" data-template-list></select><button type="button" data-template-new>Novo modelo</button></div>'+
      '<label><span class="form-label">Nome do modelo</span><input class="form-input" autocomplete="off" maxlength="80" data-template-title></label>'+
      '<label><span class="form-label">Mensagem do modelo</span><textarea class="form-input" rows="5" maxlength="30000" data-template-body></textarea></label>'+
      '<p>Use <strong>{nome}</strong> para inserir o primeiro nome do aluno. Os modelos ficam nesta conta, neste aparelho. Evite incluir dados pessoais.</p>'+
      '<div class="tb-care-actions"><button type="button" data-template-apply>Inserir no final do feedback</button>'+
      '<button type="button" data-template-save>Salvar modelo</button><button type="button" data-template-delete>Excluir</button></div>'+
      '<p role="status"></p></div>';
    const get=selector=>root.querySelector(selector);
    const list=get('select'),title=get('input'),body=get('textarea'),save=get('[data-template-save]'),remove=get('[data-template-delete]');
    const state=editor={...scope,root};
    const notify=message=>{get('[role=status]').textContent=message;};
    const type=document.getElementById('input-feedback-type')?.value;
    let rows=[],item=null,busy=false,loaded=false;
    const dirty=()=>title.value!==(item?.title||'')||body.value!==(item?.body||'');
    const abandon=()=>!dirty()||confirm('Descartar as alterações do modelo? O texto do feedback será mantido.');
    function choose(next){
      item=next;
      list.value=next?.id||'';
      title.value=next?.title||'';body.value=next?.body||'';
      remove.hidden=!item?.revision;
      save.textContent=item?.revision?'Salvar alterações':item?'Salvar como novo':'Salvar modelo';
      notify('');
    }
    function render(id){
      list.replaceChildren();
      const option=(value,label)=>{const node=document.createElement('option');node.value=value;node.textContent=label;list.append(node);};
      option('','Novo modelo');
      for(const model of rows)option(model.id,model.title);
      for(const model of presets)option(model.id,'Sugestão · '+model.title);
      choose([...rows,...presets].find(model=>model.id===id));
    }
    function lock(value){
      busy=value;
      root.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=value);
    }
    async function refresh(change){
      if(!current(state)||busy)return;
      lock(true);
      try{
        const result=await database(state,change);
        if(!current(state))return;
        loaded=true;rows=result.sort((a,b)=>a.title.localeCompare(b.title,'pt-BR'));
        render(change?.remove?presets[0].id:change?.id||type);
        if(change)notify(change.remove?'Modelo excluído.':'Modelo salvo neste aparelho.');
      }catch(error){
        if(!current(state))return;
        if(!change)render(type);
        notify(error.message==='conflict'?'Este modelo mudou em outra aba. Copie seu texto e reabra o feedback antes de editar.':
          'Não foi possível acessar a biblioteca neste aparelho. Você ainda pode inserir o texto no feedback.');
      }finally{lock(false);}
    }
    root.addEventListener('toggle',()=>{
      if(root.open&&!loaded&&!item&&!dirty())void refresh();
    });
    list.addEventListener('change',()=>{
      if(!current(state)||busy)return;
      if(!abandon()){list.value=item?.id||'';return;}
      choose([...rows,...presets].find(model=>model.id===list.value));
    });
    get('[data-template-new]').addEventListener('click',()=>{
      if(!current(state)||busy||!abandon())return;
      choose();title.focus();
    });
    save.addEventListener('click',()=>{
      if(!current(state)||busy)return;
      if(!title.value.trim()||!body.value.trim()){notify('Preencha o nome e a mensagem para salvar o modelo.');return;}
      const id=item?.revision?item.id:'custom-'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      void refresh({id,revision:item?.revision||0,title:title.value.trim(),body:body.value.trim()});
    });
    remove.addEventListener('click',()=>{
      if(!current(state)||busy||!item?.revision||!confirm('Excluir o modelo “'+item.title+'” deste aparelho?'))return;
      void refresh({id:item.id,revision:item.revision,remove:true});
    });
    get('[data-template-apply]').addEventListener('click',()=>{
      if(!current(state)||busy||!input.isConnected)return;
      if(input.disabled||input.readOnly||modal().querySelector('button.btn-primary:disabled')||
         window.TeamBullsFeedbackMedia?.state?.().uploading){notify('Aguarde a conclusão do envio em andamento.');return;}
      const text=body.value.trim();
      if(!text){notify('Escreva a mensagem do modelo.');return;}
      const name=String(VIEW_STUDENT.name||'').trim().split(/\s+/)[0];
      if(text.includes('{nome}')&&!name){notify('O primeiro nome não está disponível. Ajuste a saudação antes de inserir.');return;}
      const next=input.value+(input.value?'\n\n':'')+text.replaceAll('{nome}',()=>name);
      const limit=input.maxLength>0?Math.min(input.maxLength,30000):30000;
      if(next.length>limit){notify('O feedback ultrapassaria o limite de '+limit.toLocaleString('pt-BR')+' caracteres. Encurte o modelo.');return;}
      input.value=next;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      root.open=false;input.focus();input.setSelectionRange(next.length,next.length);input.scrollTop=input.scrollHeight;
    });
    (input.closest('.form-group')||input).before(root);
  }
  function syncEditor(){
    const scope=context(),open=modal()?.classList.contains('open');
    if(editor&&current(editor))return;
    editor?.root.remove();editor=null;
    if(open&&scope)buildLibrary(scope);
  }
  const style=document.createElement('style');
  style.textContent=`
    #tb-care-economy .setting-switch{display:flex;gap:6px;flex-wrap:wrap}
    #tb-care-economy [data-mode]{font-size:11px;min-height:44px;flex:1 1 auto}
    #tb-care-economy .setting-value{margin:10px 0;font-size:12px}
    #tb-care-library{margin:0 0 16px;max-width:100%;padding:0 12px;border:1px solid var(--border-l);border-left:3px solid var(--accent);border-radius:8px}
    #tb-care-library summary{cursor:pointer;padding:12px 0;min-height:44px;font:700 17px/1.2 'Barlow Condensed',sans-serif}
    #tb-care-library .tb-care-content{padding:0 0 12px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
    #tb-care-library .tb-care-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
    #tb-care-library select{flex:1 1 160px}
    #tb-care-library .form-input{width:100%;max-width:100%;min-width:0;margin:0}
    #tb-care-library textarea{resize:vertical;font-size:16px;line-height:1.35}
    #tb-care-library button{padding:9px 12px;min-height:44px;border-radius:6px;cursor:pointer;color:inherit;background:transparent;border:1px solid var(--border-l);font:700 14px/1.2 'Barlow',sans-serif}
    #tb-care-library button[data-template-apply]{background:#94192a;color:#fff;border-color:#bd354b;flex:1}
    #tb-care-library button[data-template-delete]{border-color:var(--accent)}
    #tb-care-library button[hidden],#tb-care-library p:empty{display:none!important}
    #tb-care-library p{margin:0;line-height:1.45;font-size:13px}
    [data-care-deferred] img[data-photo-record]{display:none!important}
    [data-care-deferred] .tb-care-photo{display:flex;align-items:center;justify-content:center;min-height:64px;font:700 13px/1.2 'Barlow',sans-serif;color:inherit;background:transparent;border:0;cursor:pointer}
    .photo-thumb[data-care-deferred] .tb-care-photo{color:#fff;width:100%;height:100%;padding-bottom:30px}
    .tb-report-photo-button[data-care-deferred] .tb-care-photo{color:#fff}
    .free-meal-log-card[data-care-deferred] .tb-care-photo{border:1px dashed var(--border-l);border-radius:6px}
  `;
  document.head.append(style);
  mode=readMode();
  window.TeamBullsCareTools=Object.freeze({version,economy,deferImage,resetEconomy:()=>setMode('auto')});
  const observer=new MutationObserver(syncEditor);
  let watched=null;
  function install(){
    settings();
    if(modal()!==watched){
      observer.disconnect();watched=modal();
      if(watched)observer.observe(watched,{attributes:true,attributeFilter:['class']});
    }
    syncEditor();
  }
  for(const event of ['team-bulls-runtime-ready','team-bulls-student-runtime-ready','team-bulls-runtime-state','team-bulls-intelligence-ready','pageshow'])window.addEventListener(event,install);
  window.addEventListener('storage',event=>{
    if(event.key===preference||event.key===null){mode=readMode();showMode();}
  });
  navigator.connection?.addEventListener?.('change',()=>showMode());
  install();
})();
