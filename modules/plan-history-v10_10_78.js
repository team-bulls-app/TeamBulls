/* Histórico por aluno. A leitura da versão não altera o plano aberto. */
(()=>{
  'use strict';
  if(window.TeamBullsPlanHistory)return;
  const tb=()=>window.TeamBulls107;
  const version='10.10.78-history1',pageSize=12;
  const clone=value=>JSON.parse(JSON.stringify(value));
  const names={workouts:'Treinos',diet:'Dietas',both:'Treinos e dietas'};
  const error=message=>{throw new Error(message);};
  const invalid=()=>error('Versão incompleta. O plano atual foi mantido.');
  const changed=()=>error('O plano mudou durante a conferência. Abra a versão novamente.');
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const session=()=>{
    try{
      if(MODE!=='cloud'||!db||CURRENT_USER?.role!=='trainer'||CURRENT_USER.uid!==auth?.currentUser?.uid||!VIEW_STUDENT?.uid)return null;
      return {owner:CURRENT_USER.uid,student:VIEW_STUDENT.uid,epoch:typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:0};
    }catch{return null;}
  };
  const current=s=>!!s&&same(s,session());
  const guard=s=>{if(!current(s))error('O aluno ou a sessão mudou. Reabra o arquivo correto.');};
  function verified(s){
    guard(s);
    if(navigator.onLine===false)error('Reconecte para conferir a versão salva na nuvem.');
  }
  async function live(ref,s){
    verified(s);
    const promise=ref.get({source:'server'});
    const result=await withTimeout(promise,15000,'conferir versão');
    verified(s);
    if(result.metadata?.fromCache||result.metadata?.hasPendingWrites)error('Há uma atualização pendente. Aguarde a confirmação.');
    return result;
  }
  function verifyStudent(s,doc){
    const row=doc.data();
    if(!doc.exists||row?.role!=='student'||row.trainerId!==s.owner)error('O cadastro não pertence a esta carteira.');
  }
  const studentDoc=s=>db.collection('users').doc(s.student);
  const timestamp=()=>firebase.firestore.FieldValue.serverTimestamp();
  const sectionOf=snap=>snap.section||(snap.diet&&Array.isArray(snap.workouts)?'both':snap.diet?'diet':'workouts');
  const includes=(kind,part)=>kind==='both'||kind===part;
  const idOK=id=>typeof id==='string'&&!!id.trim()&&!id.includes('/')&&id!=='.'&&id!=='..'&&id.length<=512;
  function validate(s,snapshot,part){
    if(snapshot?.targetUid!==s.student||!Object.prototype.hasOwnProperty.call(names,part)||!includes(sectionOf(snapshot),part))invalid();
    const seen=new Set();
    const entry=(item,type)=>{
      if(!item||!idOK(item.id)||seen.has(type+item.id)||typeof item.name!=='string'||!item.name.trim()||
          item.userId&&item.userId!==s.student)invalid();
      seen.add(type+item.id);
    };
    if(includes(part,'workouts')){
      if(!Array.isArray(snapshot.workouts))invalid();
      for(const w of snapshot.workouts){
        entry(w,'w');
        if(!Array.isArray(w.exercises)||!w.color)invalid();
        for(const ex of w.exercises){
          entry(ex,'e');if(ex.workoutId&&ex.workoutId!==w.id)invalid();
        }
      }
    }
    if(includes(part,'diet')){
      if(!Array.isArray(snapshot.diet?.plans)||snapshot.diet.plans.length>40)invalid();
      for(const plan of snapshot.diet.plans){
        entry(plan,'d');
        if(!Array.isArray(plan.meals)&&!Array.isArray(plan.variants))invalid();
      }
    }
  }
  function piece(snapshot,section){
    const result={targetUid:snapshot.targetUid,section,schemaVersion:2};
    if(includes(section,'diet'))result.diet={plans:snapshot.diet.plans};
    if(includes(section,'workouts'))result.workouts=snapshot.workouts;
    return result;
  }
  function versionRef(){
    // Ordena versões recentes antes dos IDs aleatórios antigos sem listar toda a carteira.
    const versions=db.collection('planVersions');
    return versions.doc('!'+String(9999999999999-Date.now()).padStart(13,'0')+'-'+versions.doc().id);
  }
  function versionData(s,snapshot,label,source){
    const section=sectionOf(snapshot);validate(s,snapshot,section);
    const payload=JSON.stringify(piece(snapshot,section));
    if(new TextEncoder().encode(payload).length>970000)error('Versão muito grande. Salve treinos ou dietas separadamente.');
    return {trainerId:s.owner,studentId:s.student,label:String(label).trim().slice(0,160),source,schemaVersion:2,
      snapshot:{targetUid:s.student,section,payload},createdAt:timestamp()};
  }
  function unpack(snapshot){
    if(!snapshot?.payload)return snapshot;
    const snap=JSON.parse(snapshot.payload);
    if(!snap||snap.targetUid!==snapshot.targetUid||snap.section!==snapshot.section)invalid();
    return snap;
  }

  // A captura auxiliar nunca atrasa nem desfaz a gravação principal.
  let baseline=null;
  const pending=new Set();
  function memory(s){
    if(!same(baseline?.session,s))baseline={session:s};
    return baseline;
  }
  function automatic(s,part,prior,label){
    if(!current(s)||tb()?.state.restoring||!prior)return;
    const snap={targetUid:s.student,section:part,[part]:prior},state=memory(s);
    const hash=tb().snapshotHash(snap);
    if(state[part+'Hash']===hash)return;
    state[part+'Hash']=hash;
    try{
      const data=versionData(s,snap,label,'automatic');
      const task=versionRef().set(data).catch(()=>fallback()).finally(()=>pending.delete(task));
      pending.add(task);
    }catch{fallback();}
    function fallback(){
      if(!current(s))return;
      state[part+'Hash']=null;
      try{tb().saveLocalVersion(snap,label,'automatic');}catch{}
      window.showToast?.('Não foi possível confirmar o histórico na nuvem. Confira em Versões.',true);
    }
  }
  function observeDiet(uid,doc){
    try{const s=session();if(s?.student===uid&&Array.isArray(doc.plans))memory(s).diet=clone(doc);}catch{}
  }
  function dietSaved(uid,doc){
    try{
      const s=session();if(s?.student!==uid||!Array.isArray(doc.plans))return;
      const state=memory(s),before=state.diet;
      state.diet=clone(doc);
      if(before&&!same(before,doc))automatic(s,'diet',before,'Antes de editar a dieta');
    }catch{}
  }
  function observeWorkouts(uid,workouts){
    try{
      const s=session();if(s?.student!==uid||!Array.isArray(workouts))return;
      const state=memory(s),before=state.workouts;
      state.workouts=tb().snapshot({targetUid:uid,workouts,diet:null}).workouts;
      if(before&&!same(before,state.workouts))automatic(s,'workouts',before,'Antes de atualizar os treinos');
    }catch{}
  }
  function workoutChanged(before,after,label){
    try{
      const s=session();if(!s||s.student!==before.targetUid||s.student!==after.targetUid||same(before.workouts,after.workouts))return;
      automatic(s,'workouts',before.workouts,'Antes de '+label.toLowerCase());
      memory(s).workouts=after.workouts;
    }catch{}
  }
  function clean(doc){
    const {id,userId,exercises,sessions,createdAt,updatedAt,workoutId,...raw}=doc;
    return clone(raw);
  }
  async function readPlan(s,section){
    verified(s);
    const fitness=includes(section,'workouts'),food=includes(section,'diet');
    const query=name=>live(db.collection(name).where('userId','==',s.student),s);
    const [student,workouts,exercises,diet]=await Promise.all([
      live(studentDoc(s),s),fitness&&query('workouts'),fitness&&query('exercises'),
      food&&live(db.collection('mealPlans').doc(s.student),s)
    ]);
    verifyStudent(s,student);verified(s);
    const snap={targetUid:s.student,section,schemaVersion:2},docs=new Map();
    if(food){
      const data=diet.data()||{};
      if(data.plans!==undefined&&!Array.isArray(data.plans))invalid();
      snap.diet=Array.isArray(data.plans)&&data.plans.length?{plans:clone(data.plans)}:normalizeDietDocument(data);
      docs.set('mealPlans/'+s.student,diet);
    }
    if(fitness){
      const all=new Map();
      for(const doc of workouts.docs){
        const data=doc.data();if(data.userId!==s.student)invalid();
        all.set(doc.id,{...clean(data),id:doc.id,exercises:[]});docs.set('workouts/'+doc.id,doc);
      }
      for(const doc of exercises.docs){
        const data=doc.data(),parent=all.get(data.workoutId);
        if(data.userId!==s.student)invalid();
        // Exercícios órfãos antigos não fazem parte do plano e não são removidos.
        if(parent){parent.exercises.push({...clean(data),id:doc.id});docs.set('exercises/'+doc.id,doc);}
      }
      const sort=(a,b)=>Number(a.order||0)-Number(b.order||0)||a.id.localeCompare(b.id);
      snap.workouts=[...all.values()].sort(sort);
      for(const workout of snap.workouts)workout.exercises.sort(sort);
    }
    validate(s,snap,section);
    return {snap,docs};
  }
  function summary(snap,part){
    const rows=part==='diet'?snap.diet.plans:snap.workouts;
    const count=rows.reduce((n,item)=>n+(part==='workouts'?item.exercises.length:
      item.variants?.length?item.variants.reduce((k,v)=>k+(v.meals?.length||0),0):(item.meals?.length||0)),0);
    return rows.length+(part==='diet'?' dietas · ':' treinos · ')+count+(part==='diet'?' refeições':' exercícios');
  }
  function desired(s,snapshot,part,docs){
    const result=new Map();
    function plan(path,record,index,workoutId){
      const prior=docs.get(path)?.data();
      if(prior&&(prior.userId!==s.student||workoutId&&prior.workoutId!==workoutId))invalid();
      const data=clean(record);
      if(!Number.isFinite(data.order))data.order=index;
      data.userId=s.student;
      if(workoutId)data.workoutId=workoutId;
      if(!prior)data.createdAt=timestamp();
      else if(prior.createdAt!==undefined)data.createdAt=prior.createdAt;
      data.updatedAt=timestamp();
      result.set(path,data);
    }
    if(includes(part,'workouts'))snapshot.workouts.forEach((w,i)=>{
      plan('workouts/'+w.id,w,i);
      w.exercises.forEach((ex,j)=>plan('exercises/'+ex.id,ex,j,w.id));
    });
    if(includes(part,'diet'))result.set('mealPlans/'+s.student,{plans:clone(snapshot.diet.plans),meals:[],updatedAt:timestamp()});
    return result;
  }
  function equalDocs(first,second){
    if(first.size!==second.size)return false;
    for(const [key,doc] of first)if(!second.has(key)||!same(doc.data(),second.get(key).data()))return false;
    return true;
  }
  function confirmation(s,source,before,part){
    const text=['Restaurar '+names[part].toLowerCase()+' para '+String(VIEW_STUDENT.name||s.student)+'?'];
    for(const kind of ['workouts','diet'])if(includes(part,kind)){
      const old=kind==='diet'?before.diet.plans:before.workouts,next=kind==='diet'?source.diet.plans:source.workouts;
      const removed=old.filter(item=>!next.some(row=>row.id===item.id));
      text.push('Atual · '+summary(before,kind)+'\nVersão · '+summary(source,kind));
      if(removed.length)text.push('Saem do plano atual · '+removed.map(item=>item.name).join(', '));
    }
    text.push('A estrutura desta área será substituída. Uma cópia do plano atual ficará no histórico. Registros dos alunos serão mantidos.');
    return window.confirm(text.join('\n\n'));
  }
  async function apply(s,source,part,before,visible){
    const checked=await readPlan(s,part);
    if(!visible()||!equalDocs(before.docs,checked.docs))changed();
    const ref=versionRef(),backup=versionData(s,before.snap,'Antes de restaurar · '+names[part],'restore');
    const next=desired(s,source,part,before.docs);
    const removed=[...before.docs.keys()].filter(path=>!next.has(path));
    if(next.size+removed.length>440)error('Plano muito grande para uma restauração segura. Nenhum registro foi alterado.');
    const dbRef=path=>{const [name,id]=path.split('/');return db.collection(name).doc(id);};
    // A cópia, as substituições e as remoções devem ser aceitas juntas pelo servidor.
    await db.runTransaction(async tx=>{
      verified(s);
      const owner=await tx.get(studentDoc(s));verifyStudent(s,owner);
      const docs=[...before.docs.values()];
      for(let i=0;i<docs.length;i+=12){
        const group=docs.slice(i,i+12);
        const actual=await Promise.all(group.map(d=>tx.get(d.ref)));
        if(group.some((d,j)=>!same(d.data(),actual[j].data())))changed();
      }
      verified(s);if(!visible())changed();
      tx.set(ref,backup);
      for(const [path,record] of next){
        if(path.startsWith('mealPlans/'))tx.set(dbRef(path),record,{merge:true});
        else tx.set(dbRef(path),record);
      }
      for(const path of removed)tx.delete(dbRef(path));
    });
  }
  async function restore(snapshot,part=sectionOf(snapshot),visible=()=>true,remember){
    const s=session();verified(s);validate(s,snapshot,part);
    if(tb().state.restoring)error('Já há uma restauração em andamento.');
    tb().state.restoring=true;
    try{
      const source=piece(snapshot,part);
      const before=await readPlan(s,part);
      if(!visible()||!confirmation(s,source,before.snap,part))return false;
      await apply(s,source,part,before,visible);
      if(!current(s))return true;
      if(remember)remember(before.snap);
      else try{tb().pushUndo?.(before.snap,'Restauração · '+names[part]);}catch{}
      const state=memory(s);
      if(includes(part,'diet')){
        state.diet=clone(source.diet);
        if(typeof DIET_CONTEXT!=='undefined'&&DIET_CONTEXT?.targetUid===s.student&&DIET_CONTEXT.trainer){
          DIET_DOCUMENT=clone(source.diet);
          if(typeof renderDietList==='function')try{renderDietList('ts-meals-list','ts-meals-empty',true);}catch{}
        }
      }
      if(includes(part,'workouts')){
        state.workouts=clone(source.workouts);
        try{await renderTrainerStudent({...VIEW_STUDENT});}
        catch{if(current(s))window.showToast?.('Treino restaurado. Reabra o aluno para atualizar a tela.',true);}
      }
      if(current(s)){
        void tb().audit('Versão restaurada',{studentId:s.student,entity:'versão',summary:names[part]});
        window.showToast?.('Versão restaurada. Cópia anterior no histórico.');
      }
      return true;
    }finally{tb().state.restoring=false;}
  }
  async function manual(section='both'){
    const s=session();verified(s);
    const label=window.prompt('Nome da versão','Revisão de '+new Date().toLocaleDateString('pt-BR'))?.trim();
    if(!label)return false;
    const {snap}=await readPlan(s,section);
    verified(s);await withTimeout(versionRef().set(versionData(s,snap,label,'manual')),15000,'confirmar versão na nuvem');
    if(current(s))window.showToast?.('Versão salva na nuvem.');
    return current(s);
  }
  const el=(tag,text,cls)=>{
    const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;
  };
  const when=row=>row.createdAt?.toMillis?.()||Date.parse(row.createdAt)||0;
  function button(text,run){
    const btn=el('button',text,'btn-add-set');btn.type='button';
    btn.onclick=async()=>{
      if(btn.disabled)return;
      btn.disabled=true;
      try{await run();}
      catch(e){window.alert(e.code?'Não foi possível confirmar a operação. Confira a conexão e o histórico antes de tentar novamente.':e.message);}
      finally{btn.disabled=false;}
    };
    return btn;
  }
  async function render(host,isVisible){
    const s=session();verified(s);
    const visible=()=>current(s)&&isVisible();
    verifyStudent(s,await live(studentDoc(s),s));if(!visible())return;
    const root=el('section',null,'tb-versions'),controls=el('div',null,'pv-tools'),cards=el('div',null,'pv-cards'),status=el('p');
    root.append(el('h2','HISTÓRICO DE DIETAS E TREINOS'),el('p','Confira uma versão e escolha qual área restaurar. A outra permanece como está.'),controls,status,cards);
    status.setAttribute('role','status');host.replaceChildren(root);
    const active=()=>visible()&&root.isConnected;
    let filter='both',cursor=null,busy=false,more=true;
    const rows=[];
    function add(row,origin){
      try{
        if(row.studentId&&row.studentId!==s.student||row.trainerId&&row.trainerId!==s.owner)return;
        const snap=unpack(row.snapshot),part=sectionOf(snap);
        if(snap.targetUid!==s.student)return;
        const sections=['diet','workouts'].filter(section=>{
          if(!includes(part,section))return false;
          try{validate(s,snap,section);}catch{return false;}
          // Uma tela antiga ainda carregando podia registrar uma lista vazia.
          return snap.schemaVersion===2||(section==='diet'?snap.diet.plans:snap.workouts).length>0;
        });
        if(!sections.length)return;
        rows.push({snap,sections,origin,label:row.label||'Versão anterior',at:when(row)});
      }catch{}
    }
    const save=button('Salvar versão',async()=>{if(active()&&await manual(filter)&&active())await render(host,isVisible);});
    save.className='btn-primary';
    const filters=Object.entries(names).reverse().map(([key,name])=>{
      const tab=button(key==='both'?'Tudo':name,()=>{filter=key;draw();});
      tab.dataset.part=key;return tab;
    });
    controls.append(...filters,save);
    function draw(){
      if(!active())return;
      for(const tab of filters)tab.setAttribute('aria-pressed',String(tab.dataset.part===filter));
      save.textContent=filter==='both'?'Salvar versão completa':'Salvar '+names[filter].toLowerCase();
      cards.replaceChildren();
      for(const row of rows.sort((a,b)=>b.at-a.at)){
        const parts=row.sections.filter(p=>filter==='both'||p===filter);
        if(!parts.length)continue;
        const card=el('article',null,'pv-card'),time=el('small',(row.at?tb().formatDateTime(row.at):'Sem data')+' · '+row.origin);
        card.append(time,el('h3',row.label));
        for(const part of parts){
          const list=part==='diet'?row.snap.diet.plans:row.snap.workouts;
          const section=el('div',null,'pv-row'),detail=el('details');
          detail.append(el('summary',summary(row.snap,part)));
          for(const item of list){
            detail.append(el('strong',item.name+(item.isActive?' · ativo':'')));
            const child=part==='workouts'?item.exercises:item.variants?.length?item.variants:item.meals;
            detail.append(el('p',child?.map(c=>c.name||c.title||c.time||c.food||'Refeição').join(' · ')||'Sem itens'));
          }
          const choose=button('Restaurar '+names[part].toLowerCase(),async()=>{
            if(!active()||busy)return;busy=true;status.textContent='Conferindo a versão com o plano atual…';
            try{if(await restore(row.snap,part,active)&&active())await render(host,isVisible);}
            finally{busy=false;if(active())status.textContent='';}
          });
          choose.dataset.restore=part;section.append(detail,choose);card.append(section);
        }
        cards.append(card);
      }
      if(!cards.children.length)cards.append(el('p','Nenhuma versão desta área na lista carregada.'));
      if(more)cards.append(button('Ver versões anteriores',load));
    }
    async function load(){
      if(!active()||busy)return;
      busy=true;status.textContent='Consultando versões…';
      try{
        let query=db.collection('planVersions').where('trainerId','==',s.owner).where('studentId','==',s.student);
        if(cursor)query=query.startAfter(cursor);
        const page=await live(query.limit(pageSize),s);if(!active())return;
        for(const doc of page.docs)add(doc.data(),'nuvem');
        cursor=page.docs[page.docs.length-1];more=page.docs.length===pageSize;
        status.textContent='';draw();
      }catch{if(active()){status.textContent='Nuvem indisponível. A lista pode estar incompleta.';draw();}}
      finally{busy=false;}
    }
    for(const row of tb().getLocalVersions())add(row,'aparelho');
    if(pending.size)await Promise.race([Promise.allSettled([...pending]),new Promise(r=>setTimeout(r,2500))]);
    await load();
  }
  const style=el('style',[
    '.tb-plan-history-entry{width:100%;margin:6px 0 14px}.tb-versions{max-width:960px;margin:auto;overflow-wrap:anywhere}',
    '.tb-versions h2,.tb-versions h3{font-family:"Barlow Condensed",sans-serif;margin:4px 0 10px}.tb-versions p,.tb-versions small{color:var(--text-dim);font:14px/1.45 "Barlow",sans-serif}',
    '.tb-versions .pv-tools,.tb-versions .pv-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:12px 0}',
    '.tb-versions button{padding:9px 12px;margin:0;width:auto;min-height:42px;flex:0 1 auto}.tb-versions button[aria-pressed=true]{border-color:var(--red);color:var(--red)}',
    '.tb-versions .pv-card{padding:16px;margin:12px 0;border:1px solid var(--border-l);border-left:3px solid var(--red,#e11d48);border-radius:10px;background:var(--surface)}',
    '.tb-versions .pv-row{border-top:1px solid var(--border-l);padding-top:10px;margin-bottom:0}.pv-row details{flex:1 1 220px;min-width:0}.pv-row summary{cursor:pointer;font-weight:bold;padding:8px 0}.pv-row strong{display:block;margin-top:8px}'
  ].join('\n'));
  document.head.append(style);
  window.addEventListener('team-bulls-runtime-state',()=>{if(!current(baseline?.session))baseline=null;});
  window.TeamBullsPlanHistory=Object.freeze({version,render,manual,restore,observeDiet,observeWorkouts,dietSaved,workoutChanged});
  const initial=session();
  if(initial&&Array.isArray(VIEW_STUDENT.workouts))observeWorkouts(initial.student,VIEW_STUDENT.workouts);
  if(initial&&typeof DIET_CONTEXT!=='undefined'&&DIET_CONTEXT?.trainer&&DIET_CONTEXT.targetUid===initial.student)observeDiet(initial.student,DIET_DOCUMENT);
})();
