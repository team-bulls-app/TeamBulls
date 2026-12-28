/* Team Bulls · Anamnese inicial. O envio e as leituras remotas pertencem ao adaptador autenticado. */
(()=>{
  'use strict';
  if(window.TeamBullsAnamnese)return;
  const version=1,sizeLimit=5*1024*1024;
  const types=['image/jpeg','image/png','image/webp','image/heic','image/heif'];
  const labels=[
    'E-mail','Nome completo','Idade','Peso em jejum (kg)','Altura (cm)',
    'Em qual físico você se inspira?',
    'Qual objetivo levou você a assinar a consultoria?',
    'Faz ou já fez dieta ou treino? Se sim, por quanto tempo?',
    'Se já treina, descreva sua divisão e os exercícios que faz em cada treino.',
    'Quantos dias por semana você pode treinar? Há dias específicos em que não pode?',
    'Se faz dieta, descreva sua alimentação em detalhes.',
    'Tem alguma lesão, dor ou desconforto durante o treino ou no dia a dia?',
    'De 1 a 10, como você avalia sua força no treino?',
    'Pratica outra atividade física? Se sim, qual?',
    'Tem alguma contraindicação médica relacionada a exercícios ou alimentos? Se sim, qual?',
    'Tem alguma alergia? Se sim, qual?',
    'Consegue fazer pelo menos três refeições sólidas?',
    'Em qual horário costuma sentir mais fome?',
    'Como está o funcionamento do intestino? Quantas vezes por dia você evacua?',
    'Descreva sua rotina desde a hora de acordar até a hora de dormir, incluindo horários.',
    'Como está a qualidade do sono? Se estiver ruim, conhece a causa?',
    'Usa algum medicamento? Se sim, qual?',
    'Usa ou já usou recursos ergogênicos, como hormônios ou peptídeos? Se sim, quais e em que quantidade?',
    'Está ciente de que sua evolução também depende de seguir corretamente o que foi prescrito?',
    'Envie as fotos de evolução conforme o guia da aba Relatórios. Escreva “OK” se entendeu.'
  ];
  const stages=[
    ['Seus dados',1,5],['Objetivo e referências',6,7],['Histórico e treinos',8,14],
    ['Alimentação e saúde',15,19],['Rotina e sono',20,23],['Confirmações',24,25]
  ];
  const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
  const makeId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  const validUid=value=>typeof value==='string'&&value.length>0&&value.length<=128&&!value.includes('/');
  const validFile=file=>file instanceof Blob&&types.includes(file.type)&&file.size>0&&file.size<=sizeLimit;
  const long=n=>n>=7&&n<=23&&![13,16,17].includes(n);
  const limit=n=>long(n)?4000:n===1?254:240;
  function issue(n,raw,count){
    if(typeof raw!=='string'||!raw.trim())return n===6?'Anexe pelo menos uma referência.':n===24?'Marque a confirmação.':'Preencha esta resposta.';
    const value=raw.trim();
    if(raw.length>limit(n))return 'Reduza esta resposta.';
    if(n===1&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))return 'Confira o endereço de e-mail.';
    if(n===3&&!/^[1-9]\d{0,2}$/.test(value))return 'Informe a idade em anos.';
    if((n===4||n===5)&&(!/^\d+(?:[,.]\d+)?$/.test(value)||!(Number(value.replace(',','.'))>0)))return 'Use um número positivo. Pode usar vírgula ou ponto.';
    if(n===6&&(!Number.isInteger(count)||count<1||count>5||value!==String(count)))return 'Anexe de uma a cinco referências.';
    if(n===13&&!/^([1-9]|10)$/.test(value))return 'Escolha uma nota entre 1 e 10.';
    if(n===24&&value!=='Sim!')return 'Marque a confirmação.';
    if(n===25&&value.toUpperCase()!=='OK')return 'Escreva OK para confirmar.';
    return '';
  }
  const validRecord=row=>!!row&&row.version===version&&validUid(row.studentId)&&validUid(row.trainerId)&&row.studentId!==row.trainerId&&
    validId(row.submissionId)&&Array.isArray(row.answers)&&row.answers.length===25&&labels.every((_,i)=>!issue(i+1,row.answers[i],row.fileCount));

  // Separate from the generic drafts: no sensitive answers in shared summaries or localStorage.
  // Persist attachments and changes of the draft revision in a single transaction.
  function openDatabase(){
    return new Promise((resolve,reject)=>{
      let done=false;
      const bad=()=>{done=true;clearTimeout(timer);reject(Error('unavailable'));};
      const timer=setTimeout(bad,4000);
      let req;
      try{req=indexedDB.open('team-bulls-anamnese-v1',1);}catch{bad();return;}
      req.onupgradeneeded=()=>{req.result.createObjectStore('forms');req.result.createObjectStore('images');};
      req.onerror=req.onblocked=bad;
      req.onsuccess=()=>{
        if(done){req.result.close();return;}
        clearTimeout(timer);
        req.result.onversionchange=()=>req.result.close();
        resolve(req.result);
      };
    });
  }
  async function local(key,active,update){
    const db=await openDatabase();
    try{
      if(!active())throw Error('session');
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(['forms','images'],update?'readwrite':'readonly');
        const forms=tx.objectStore('forms'),images=tx.objectStore('images');
        const req=forms.get(key);
        let answer=null,fault='storage';
        const timer=setTimeout(()=>{try{tx.abort();}catch{}reject(Error('storage'));},5500);
        tx.onabort=()=>{clearTimeout(timer);reject(Error(fault));};
        tx.oncomplete=()=>{clearTimeout(timer);resolve(answer);};
        req.onsuccess=()=>{
          const old=req.result;
          if(!active()){tx.abort();return;}
          if(!update){
            if(!old)return;
            if(!Array.isArray(old.imageIds)||old.imageIds.length>5||!old.imageIds.every(validId)){tx.abort();return;}
            const refs=[];
            answer={...old,refs};
            old.imageIds.forEach((id,i)=>{
              const get=images.get([...key,id]);
              get.onsuccess=()=>{
                const {bytes,type}=get.result||{};
                if(!(bytes instanceof ArrayBuffer)){tx.abort();return;}
                const blob=new Blob([bytes],{type});
                if(!validFile(blob)){tx.abort();return;}
                refs[i]={id,blob};
              };
            });
            return;
          }
          if((old?.revision??null)!==update.expected){fault='conflict';tx.abort();return;}
          const keep=update.row?.imageIds||[];
          for(const id of old?.imageIds||[])if(!keep.includes(id))images.delete([...key,id]);
          if(update.row){
            for(const entry of update.news)images.put(entry.data,[...key,entry.id]);
            forms.put(update.row,key);
          }else forms.delete(key);
          answer=true;
        };
      });
    }finally{db.close();}
  }

  function style(){
    if(document.getElementById('tb-anamnese-ui'))return;
    const node=document.createElement('style');
    node.id='tb-anamnese-ui';
    node.textContent=`
.tb-anamnese{--ta-accent:#ed7779;--ta-ink:#f0e8de;--ta-muted:#cbbdb2;--ta-bd:#867669;--ta-base:#171513;--ta-panel:#100f0e;--ta-focus:#fff3c9;display:block;box-sizing:border-box;width:100%;max-width:44rem;margin:0 auto;padding:12px 0 max(20px,env(safe-area-inset-bottom));color:var(--ta-ink);font:500 16px/1.45 Barlow,system-ui,sans-serif;overflow-wrap:anywhere}
.tb-anamnese *, .tb-anamnese *::before,.tb-anamnese *::after{box-sizing:border-box;min-width:0}
html[data-theme=light] .tb-anamnese{--ta-accent:var(--tb-light-brand-on-panel,#ed7779);--ta-ink:var(--tb-light-panel-ink,#f0e8de);--ta-muted:var(--tb-light-panel-muted,#d0c7bc);--ta-base:var(--tb-light-panel,#262422);--ta-panel:#181715;--ta-bd:#988b7e}
.tb-anamnese header,.tb-anamnese .ta-card,.tb-anamnese .ta-state,.tb-anamnese .ta-alert{background:var(--ta-base);color:var(--ta-ink);padding:16px clamp(12px,4vw,24px)}
.tb-anamnese header{border-top:3px solid var(--ta-accent);border-radius:var(--radius-sm,8px) var(--radius-sm,8px) 0 0}
.tb-anamnese .ta-card{border-radius:0 0 var(--radius-sm,8px) var(--radius-sm,8px)}
.tb-anamnese .ta-state,.tb-anamnese .ta-alert{padding-block:7px;font-size:15px}
.tb-anamnese :is(.ta-state,.ta-alert,.ta-error):empty{display:none}
.tb-anamnese .ta-error,.tb-anamnese .ta-alert{color:#ffbbb4}
.tb-anamnese h2,.tb-anamnese h3{font:800 28px/1.12 "Barlow Condensed",system-ui,sans-serif;color:var(--ta-ink);margin:4px 0 0;text-transform:none;scroll-margin-top:84px}
.tb-anamnese .ta-kicker,.tb-anamnese .ta-no{color:var(--ta-accent);font:500 12px/1.5 "DM Mono",monospace;text-transform:uppercase;letter-spacing:.06em}
.tb-anamnese progress{display:block;appearance:none;-webkit-appearance:none;accent-color:var(--ta-accent);height:5px;width:100%;margin:12px 0 0;background:#574b40;border:none}
.tb-anamnese progress::-webkit-progress-bar{background:#574b40}
.tb-anamnese progress::-webkit-progress-value{background:var(--ta-accent)}
.tb-anamnese .ta-help,.tb-anamnese .ta-preview{font:500 15px/1.5 Barlow,system-ui,sans-serif;color:var(--ta-muted)}
.tb-anamnese :is(.ta-fields,.ta-field,.ta-files,.ta-refs){display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.tb-anamnese .ta-fields{gap:22px}
.tb-anamnese .ta-label,.tb-anamnese h4{display:block;color:var(--ta-ink);font:600 17px/1.37 Barlow,system-ui,sans-serif;text-transform:none;letter-spacing:normal}
.tb-anamnese .ta-no{margin-right:8px}
.tb-anamnese .ta-field :is(input:not([type=checkbox],[type=file]),textarea){display:block;width:100%;background:var(--ta-panel);color:var(--ta-ink);border:1px solid var(--ta-bd);border-radius:7px;font:500 16px/1.4 Barlow,system-ui,sans-serif;padding:12px;resize:vertical;min-height:48px;scroll-margin-block:84px}
.tb-anamnese input[aria-invalid=true],.tb-anamnese textarea[aria-invalid=true]{outline:2px solid var(--ta-accent)}
.tb-anamnese :is(input,textarea,button):focus-visible,.tb-anamnese .ta-picker:focus-within{outline:2px solid var(--ta-focus);outline-offset:2px}
.tb-anamnese .ta-check{display:flex;align-items:center;gap:10px;min-height:46px;font-size:17px;color:var(--ta-ink)}
.tb-anamnese .ta-check input{width:24px;height:24px;accent-color:#a51e20}
.tb-anamnese :is(.ta-actions,.ta-file){display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.tb-anamnese .ta-actions{border-top:1px solid var(--ta-bd);padding-top:16px;margin-top:22px}
.tb-anamnese button,.tb-anamnese .ta-picker{display:flex;align-items:center;justify-content:center;text-align:center;background:var(--ta-panel);color:var(--ta-ink);border:1px solid var(--ta-bd);border-radius:7px;cursor:pointer;max-width:100%;min-height:46px;font:700 17px/1.25 "Barlow Condensed",system-ui,sans-serif;letter-spacing:normal;text-transform:none;white-space:normal;padding:10px 12px}
.tb-anamnese button:disabled{opacity:.6;cursor:wait}
.tb-anamnese .ta-picker{position:relative;overflow:hidden}
.tb-anamnese input[type=file]{display:block;position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.tb-anamnese .ta-primary{background:var(--tb-light-brand,#a51e20);color:#fff;border-color:#ca5c54;text-transform:uppercase;flex:1 0 8rem}
.tb-anamnese .ta-preview{width:100%}
.tb-anamnese .ta-preview img{display:block;max-width:100%;max-height:48vh;object-fit:contain}
.tb-anamnese .ta-summary{border-left:2px solid var(--ta-bd);padding-left:14px;overflow-wrap:anywhere}
.tb-anamnese h3{font-size:23px;color:var(--ta-accent)}
.tb-anamnese h4{margin:16px 0 4px}
.tb-anamnese .ta-summary p{color:var(--ta-muted);white-space:pre-wrap}
.tb-anamnese .ta-summary button{margin-top:10px}
@media(max-width:480px){.tb-anamnese .ta-actions button{flex:1 1 5rem}.tb-anamnese .ta-actions .ta-primary{flex-basis:100%}}
`;
    document.head.append(node);
  }
  function el(tag,cls,text){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!=null)node.textContent=text;
    return node;
  }
  function button(label,fn,primary=false){
    const control=el('button',primary?'ta-primary':'',label);
    control.type='button';control.addEventListener('click',fn);return control;
  }
  const revision=()=>typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:0;
  const user=()=>typeof CURRENT_USER!=='undefined'?CURRENT_USER:null;
  const target=()=>typeof VIEW_STUDENT!=='undefined'?VIEW_STUDENT:null;
  const mounts=new WeakMap();
  function mount(root,options){
    if(!root?.isConnected)throw Error('host');
    const existing=mounts.get(root);
    if(existing?.current())return existing;
    const {studentId,trainerId}=options;
    const session=revision(),coach=user()?.role==='trainer';
    const who=Object.freeze({studentId,trainerId,version});
    const key=[studentId,trainerId,version];
    const uid=coach?trainerId:studentId;
    const validSession=()=>validUid(studentId)&&validUid(trainerId)&&studentId!==trainerId&&
      revision()===session&&typeof MODE!=='undefined'&&MODE==='cloud'&&typeof auth!=='undefined'&&auth?.currentUser?.uid===uid&&user()?.uid===uid&&
      (coach?user().role==='trainer'&&target()?.uid===studentId&&(!target().trainerId||target().trainerId===trainerId):
        user().role==='student'&&user().status==='active'&&user().trainerId===trainerId);
    const owned=data=>data?.studentId===studentId&&data?.trainerId===trainerId&&data?.version===version;
    const validView=()=>root.isConnected&&validSession()&&(!options.current||options.current());
    let dead=false,busy=false,stage=0,dirty=false,saved=null,writing=null,timer,confirmed=null,hasAttempt=false,submitted=false,editing=false;
    let answers=Array(25).fill(''),refs=[],submissionId=makeId(),failure='',request=0,previewUrl='',attached=false;
    const shell=el('section','tb-anamnese'),head=el('header'),body=el('div','ta-card'),panel=el('div','ta-fields');
    const state=el('p','ta-state'),alert=el('p','ta-alert'),actions=el('div','ta-actions');
    state.setAttribute('role','status');alert.setAttribute('role','alert');
    shell.setAttribute('aria-label','Anamnese inicial');
    const scopeId='ta-'+makeId().slice(0,10);
    style();root.replaceChildren(shell);shell.append(head,state,alert,body);body.append(panel,actions);
    function release(){
      request++;
      if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl='';}
      shell.querySelectorAll('.ta-preview').forEach(n=>n.remove());
    }
    function dispose(){
      if(dead)return;
      dead=true;clearTimeout(timer);release();shell.remove();mounts.delete(root);
      answers=[];refs=[];confirmed=null;
      for(const name of events)window.removeEventListener(name,guard);
      document.removeEventListener('visibilitychange',guard);
      document.removeEventListener('click',guard,true);
      document.removeEventListener('focusin',guard,true);
      detach?.();
    }
    function active(){
      if(dead)return false;
      if(!validView()){dispose();return false;}
      return true;
    }
    function guard(event){
      if(active()&&(event.type==='pagehide'||document.hidden))void flush();
    }
    const events=['team-bulls-runtime-state','team-bulls-student-runtime-ready','team-bulls-runtime-ready','pageshow','pagehide'];
    let detach;
    for(const name of events)window.addEventListener(name,guard);
    document.addEventListener('visibilitychange',guard);
    document.addEventListener('click',guard,true);
    document.addEventListener('focusin',guard,true);
    if(typeof auth!=='undefined'&&auth?.onAuthStateChanged)detach=auth.onAuthStateChanged(()=>active());
    function warn(text){alert.textContent=text;}
    function status(text){state.textContent=text;}
    function mark(content=true){
      dirty=true;failure='';
      if(content&&hasAttempt){submissionId=makeId();hasAttempt=false;}
      status('Alterações por guardar');
      clearTimeout(timer);timer=setTimeout(()=>void flush(),320);
    }
    async function persist(){
      while(dirty&&active()){
        const row={...who,submissionId,stage,answers:answers.slice(),imageIds:refs.map(f=>f.id),
          revision:makeId(),hasAttempt,updatedAt:Date.now()};
        const news=refs.filter(f=>!saved?.imageIds.includes(f.id)).map(f=>({id:f.id,data:f.data}));
        dirty=false;
        try{
          if(news.some(item=>!item.data))throw Error('image');
          await local(key,active,{expected:saved?.revision??null,row,news});
          if(!active())return false;
          saved=row;
          for(const ref of refs)if(row.imageIds.includes(ref.id))delete ref.data;
          if(!dirty)status('Rascunho salvo neste aparelho');
        }catch(err){
          if(!active())return false;
          dirty=true;failure=err.message==='conflict'?'A anamnese mudou em outra aba. Esta cópia ficou aberta para você conferir.':
            'Não foi possível guardar. Mantenha esta tela aberta e tente de novo.';
          status(failure);
          return false;
        }
      }
      return !dead;
    }
    async function flush(){
      clearTimeout(timer);
      if(writing){
        if(!await writing)return false;
        if(dirty)return flush();
        return active();
      }
      if(!active())return false;
      if(!dirty)return true;
      writing=persist().finally(()=>{writing=null;});
      return writing;
    }
    async function close(){
      if(dead)return true;
      if(busy||attached||!await flush())return false;
      dispose();return true;
    }
    function lock(flag){
      busy=flag;
      if(flag)shell.setAttribute('aria-busy','true');else shell.removeAttribute('aria-busy');
      for(const control of body.querySelectorAll('input,button,textarea'))control.disabled=flag;
    }
    function info(title,text){
      release();panel.replaceChildren();actions.replaceChildren();head.replaceChildren(el('h2','',title));status(text);warn('');
    }
    async function preview(control,index,row){
      if(!active())return;
      const opened=control.parentNode.querySelector('.ta-preview');
      release();
      if(opened)return;
      const token=request;
      const area=el('div','ta-preview','Abrindo referência…');
      control.parentNode.append(area);
      const current=()=>active()&&request===token&&area.isConnected;
      try{
        const file=row?await options.readFile(row,index,current):refs[index]?.blob;
        if(!current())return;
        if(!validFile(file))throw Error('file');
        const img=el('img');img.alt='Referência '+(index+1);
        img.onerror=()=>{if(current())area.textContent='Este aparelho não conseguiu abrir essa imagem.';};
        previewUrl=URL.createObjectURL(file);img.src=previewUrl;
        area.replaceChildren(img);
      }catch{if(current())area.textContent='Referência indisponível. Tente novamente.';}
    }
    function listFiles(count,row,editable){
      const list=el('div','ta-files');
      for(let index=0;index<count;index++){
        const item=el('div','ta-file');
        if(!row||options.readFile)item.append(button('Ver referência '+(index+1),event=>preview(event.currentTarget,index,row)));
        else item.append(el('span','', 'Referência '+(index+1)));
        if(editable){
          const remove=button('Remover',()=>{
            if(busy||attached||!active())return;
            refs.splice(index,1);answers[5]=refs.length?String(refs.length):'';mark();paintFiles();void flush();
          });
          remove.setAttribute('aria-label','Remover referência '+(index+1));item.append(remove);
        }
        list.append(item);
      }
      return list;
    }
    function paintFiles(){
      release();
      const holder=panel.querySelector('.ta-refs');
      holder?.replaceChildren(listFiles(refs.length,null,true));
      const picker=panel.querySelector('input[type=file]');
      if(picker)picker.disabled=refs.length>=5;
    }
    async function addImages(picker){
      const files=Array.from(picker.files||[]);picker.value='';
      if(!active()||busy||attached||!files.length)return;
      const warning=panel.querySelector('[data-error="6"]');
      warning.textContent='';
      if(files.length+refs.length>5||!files.every(validFile)){
        warning.textContent='Escolha até cinco imagens nos formatos e tamanhos indicados.';return;
      }
      attached=true;lock(true);
      try{
        const result=[];
        for(const file of files){
          const bytes=await file.arrayBuffer();
          if(!active())return;
          if(!bytes.byteLength||bytes.byteLength!==file.size)throw Error('image');
          result.push({id:makeId(),data:{bytes,type:file.type},blob:new Blob([bytes],{type:file.type})});
        }
        refs.push(...result);answers[5]=String(refs.length);mark();
        await flush();
      }catch{if(active())warning.textContent='Não foi possível ler as imagens. Selecione novamente.';}
      finally{attached=false;if(active()){lock(false);paintFiles();}}
    }
    function field(n){
      const wrap=el('div','ta-field');
      const id=scopeId+'-'+n;
      const label=el('label','ta-label');
      label.htmlFor=id;
      label.append(el('span','ta-no',String(n).padStart(2,'0')),document.createTextNode(labels[n-1]));
      const error=el('p','ta-error');error.id=id+'-error';error.dataset.error=String(n);error.setAttribute('role','alert');
      const input=el(long(n)?'textarea':'input');input.id=id;input.dataset.field=String(n);
      input.setAttribute('aria-describedby',error.id);input.autocomplete='off';input.required=true;
      if(long(n))input.rows=3;
      if(n===1)input.type='email';
      if([3,13].includes(n))input.inputMode='numeric';
      if([4,5].includes(n))input.inputMode='decimal';
      if(n===6){
        input.type='file';input.accept=types.join(',');input.multiple=true;
        const help=el('p','ta-help','De 1 a 5 imagens de inspiração. JPEG, PNG, WebP, HEIC ou HEIF, até 5 MB por arquivo. O app otimiza as imagens antes do envio. As fotos de evolução ficam em Relatórios.');
        help.id=id+'-help';input.setAttribute('aria-describedby',help.id+' '+error.id);
        input.addEventListener('change',()=>void addImages(input));
        const picker=el('label','ta-picker','Escolher imagens');
        picker.append(input);
        wrap.append(label,help,picker,el('div','ta-refs'),error);
        return wrap;
      }
      if(n===24){
        input.type='checkbox';input.checked=answers[23]==='Sim!';
        const toggle=el('label','ta-check');toggle.append(input,document.createTextNode('Sim!'));
        wrap.append(label,toggle);
      }else{
        input.maxLength=limit(n);input.value=answers[n-1];
        wrap.append(label,input);
      }
      const change=()=>{
        if(!active()||busy||!editing)return;
        const value=n===24?(input.checked?'Sim!':''):input.value;
        if(value===answers[n-1])return;
        answers[n-1]=value;
        input.removeAttribute('aria-invalid');error.textContent='';
        mark();
      };
      input.addEventListener('input',change);input.addEventListener('change',change);
      input.addEventListener('blur',()=>void flush());
      if(n===25){
        const guide=options.openGuide||window.openBuiltInPhotoGuide;
        if(guide)wrap.append(button('Abrir guia de fotos',()=>{if(active())guide();}));
      }
      wrap.append(error);
      return wrap;
    }
    function summary(row,draftOnly=false){
      const values=row?.answers||answers;
      for(const [i,[name,start,end]] of stages.entries()){
        const group=el('section','ta-summary');
        group.append(el('h3','',name));
        for(let n=start;n<=end;n++){
          group.append(el('h4','',labels[n-1]));
          if(n===6)group.append(listFiles(row?row.fileCount:refs.length,row,false));
          else group.append(el('p','',values[n-1]));
        }
        if(!row&&!draftOnly)group.append(button('Revisar '+name.toLowerCase(),()=>void move(i)));
        panel.append(group);
      }
    }
    function draw(focus=false){
      release();panel.replaceChildren();head.replaceChildren();actions.replaceChildren();warn('');
      const here=stages[stage],last=!here;
      const title=el('h2','',last?'Confira antes de enviar':here[0]);title.tabIndex=-1;
      const progress=el('progress');progress.max=7;progress.value=stage+1;progress.setAttribute('aria-label','Progresso da anamnese');
      head.append(el('p','ta-kicker','Anamnese inicial · '+(stage+1)+' de 7'),title,progress);
      if(last)summary(null);
      else{
        panel.append(el('p','ta-help',stage===0?'Todos os campos são obrigatórios. As respostas serão compartilhadas com seu treinador após o envio.':'Todos os campos desta etapa são obrigatórios.'));
        for(let n=here[1];n<=here[2];n++)panel.append(field(n));
        if(here[1]<=6&&here[2]>=6)paintFiles();
      }
      if(stage>0)actions.append(button('Voltar',()=>void move(stage-1)));
      actions.append(button('Guardar',()=>void saveNow()));
      if(!last)actions.append(button(stage===5?'Conferir':'Continuar',()=>void move(stage+1),true));
      else if(options.submit)actions.append(button('Enviar anamnese',()=>void send(),true));
      else panel.append(el('p','ta-help','Envio indisponível. Você pode guardar o rascunho neste aparelho.'));
      if(focus){title.focus({preventScroll:true});title.scrollIntoView({block:'start'});}
    }
    function checkStep(index){
      const [,start,end]=stages[index];
      let first;
      for(let n=start;n<=end;n++){
        const error=issue(n,answers[n-1],refs.length);
        if(error&&!first)first=n;
        if(index===stage){
          const field=panel.querySelector('[data-field="'+n+'"]');
          field.setAttribute('aria-invalid',String(!!error));
          panel.querySelector('[data-error="'+n+'"]').textContent=error;
        }
      }
      if(first&&stage===index)panel.querySelector('[data-field="'+first+'"]')?.focus();
      return !first;
    }
    async function saveNow(){
      if(!active()||!editing||busy||attached)return;
      if(!saved&&!dirty)mark(false);
      if(await flush()&&active())status('Rascunho salvo neste aparelho');
    }
    async function move(index){
      if(!active()||busy||attached||!editing||(index>stage&&!checkStep(stage)))return;
      lock(true);
      const previous=stage;
      stage=index;mark(false);
      const ok=await flush();
      if(!active())return;
      lock(false);
      if(ok)draw(true);
      else{stage=previous;dirty=true;}
    }
    function display(row){
      editing=false;
      info('Anamnese recebida','25 respostas · '+row.fileCount+(row.fileCount===1?' referência':' referências'));
      summary(row);
      if(saved&&!coach){
        warn('Também há um rascunho neste aparelho. Ele foi preservado para conferência.');
        panel.prepend(button('Conferir rascunho local',()=>{
          if(!active())return;
          info('Rascunho neste aparelho','Cópia local para consulta. A entrega confirmada permanece inalterada.');
          summary(null,true);
          panel.prepend(button('Voltar à entrega',()=>{if(active())display(row);}));
        }));
      }
    }
    async function send(){
      if(!active()||busy||attached||!editing||submitted||!options.submit)return;
      for(let i=0;i<stages.length;i++)if(!checkStep(i)){
        await move(i);if(active())checkStep(i);return;
      }
      lock(true);
      try{
        hasAttempt=true;dirty=true;
        if(!await flush()||!active())return;
        if(navigator.onLine===false){warn('Sem conexão. O rascunho está salvo. Tente enviar quando a internet voltar.');return;}
        const row={...who,submissionId,answers:answers.map(x=>x.trim()),fileCount:refs.length};
        row.answers[24]='OK';
        if(!validRecord(row)||!refs.every(ref=>validFile(ref.blob)))throw Error('incomplete');
        const expected=saved.revision;
        status('Enviando a anamnese…');warn('');
        const response=await options.submit({...row,answers:row.answers.slice(),files:refs.map(f=>f.blob)},active);
        if(!active())return;
        if(!response?.confirmed||!owned(response)||response.submissionId!==submissionId)throw Error('unconfirmed');
        submitted=true;editing=false;
        let removed=false;
        try{removed=await local(key,active,{expected,row:null});}catch{}
        if(!active())return;
        saved=null;answers=[];refs=[];display(row);
        if(!removed)warn('Entrega confirmada. O rascunho local foi mantido para conferência.');
      }catch{
        if(active()){
          status('Rascunho salvo neste aparelho');
          warn('Não foi possível confirmar o envio. Confira a conexão e tente novamente com esta mesma cópia.');
        }
      }finally{if(active())lock(false);}
    }
    function restore(row){
      if(!row)return;
      if(!owned(row)||!validId(row.submissionId)||!validId(row.revision)||!Array.isArray(row.answers)||
        row.answers.length!==25||!labels.every((_,i)=>typeof row.answers[i]==='string'&&row.answers[i].length<=limit(i+1))||
        !Number.isInteger(row.stage)||row.stage<0||row.stage>stages.length||
        row.refs.length!==row.imageIds.length||(row.answers[5]||'0')!==String(row.refs.length))throw Error('draft');
      ({answers,refs,stage,submissionId,hasAttempt}=row);saved=row;
    }
    async function load(){
      if(busy||!active())return false;
      busy=true;
      info('Anamnese inicial','Conferindo a anamnese…');
      try{
        if(!coach){
          const row=await local(key,active);
          if(!active())return false;
          restore(row);
        }
        let offline=false;
        if(coach&&!options.load)throw Error('trainer');
        if(options.load){
          try{
            if(navigator.onLine===false)throw Error('offline');
            const record=await options.load(who,active);
            if(!active())return false;
            if(record!==null){
              if(!owned(record)||!validRecord(record))throw Error('invalid');
              confirmed=record;
            }
          }catch(err){
            if(coach||err.message==='invalid')throw err;
            offline=true;
          }
        }
        if(!active())return false;
        if(confirmed){
          display(confirmed);
        }else if(coach)info('Anamnese inicial','O aluno ainda não enviou a anamnese.');
        else{
          editing=true;draw();status(saved?'Rascunho recuperado neste aparelho':'');
          if(offline)warn('Não foi possível conferir as entregas. Você pode preencher e guardar neste aparelho.');
        }
        return true;
      }catch{
        if(active()){
          info('Anamnese inicial','Não foi possível abrir a anamnese com segurança. Tente novamente.');
          actions.append(button('Tentar novamente',()=>void load()));
        }
        return false;
      }finally{busy=false;}
    }
    const control=Object.freeze({ready:Promise.resolve().then(load),flush,close,dispose,current:active});
    mounts.set(root,control);
    return control;
  }
  window.TeamBullsAnamnese=Object.freeze({version,validRecord,mount});
})();
