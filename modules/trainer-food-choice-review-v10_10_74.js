/* Team Bulls — treinador confere as escolhas de alimentos sincronizadas do aluno. */
'use strict';
(()=>{
  if(window.TeamBullsTrainerFoodChoiceReview)return;
  const VERSION='10.10.74-trainerfood3',TYPE='food_choice',HOST_ID='trainer-food-choice-review';
  const groups={carbo:'carb',carboidrato:'carb',carboidratos:'carb',proteina:'prot',proteinas:'prot',gordura:'gord',gorduras:'gord',fruta:'fruit',frutas:'fruit'};
  let panel=null,state=null;
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const number=value=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3}).format(value);
  const tuple=(...parts)=>JSON.stringify(parts.map(value=>String(value??'')));
  function portionRows(meal){
    const occurrences=new Map();
    return String(meal?.items||'').split('\n').map(text=>text.trim()).filter(Boolean).map(text=>{
      const match=/^(\d+(?:[.,]\d+)?)\s+por(?:cao|coes)\s+(?:de\s+)?(carbo|carboidratos?|proteinas?|gorduras?|frutas?)$/.exec(normalize(text));
      if(!match)return{text};
      const count=Number(match[1].replace(',','.')),group=groups[match[2]];
      if(!Number.isFinite(count)||count<=0||count>100||!group)return{text};
      const identity=group+'_'+count,occurrence=occurrences.get(identity)||0;occurrences.set(identity,occurrence+1);
      return{text,count,group,lineKey:identity+'_'+occurrence};
    });
  }
  const confirmed=snapshot=>!!snapshot&&!snapshot.metadata?.fromCache&&!snapshot.metadata?.hasPendingWrites;
  function currentScope(){
    try{
      const trainerUid=String(CURRENT_USER?.uid||''),uid=String(VIEW_STUDENT?.uid||''),diet=currentDiet();
      if(!trainerUid||CURRENT_USER?.role!=='trainer'||MODE!=='cloud'||DIET_CONTEXT?.trainer!==true||!uid||String(DIET_CONTEXT.targetUid||'')!==uid||String(MEAL_CTX?.targetUid||'')!==uid||MEAL_CTX?.listId!=='ts-diet-meals-list'||!diet?.id||String(CURRENT_DIET_ID)!==String(diet.id)||!document.getElementById('screen-ts-diet-detail')?.classList?.contains('active'))return null;
      if(auth?.currentUser?.uid!==trainerUid)return null;
      const dietId=String(diet.id);
      return{uid,dietId,plan:diet,key:tuple(trainerUid,AUTH_STATE_REVISION,uid,dietId)};
    }catch(error){return null;}
  }
  function addCatalogNames(names,catalog){
    const add=items=>{
      for(const item of Array.isArray(items)?items:[]){
        if(item?.id&&item.name)names.set(String(item.id),String(item.name));
      }
    };
    for(const category of Array.isArray(catalog?.categories)?catalog.categories:[])add(category?.items);
    add(catalog?.misc);
  }
  function selections(entry,row,foods){
    if(!entry)return'<span style="color:var(--text-dim,#999)">Ainda sem escolha registrada</span>';
    let selected=Array.isArray(entry.selections)?entry.selections:[];
    if(!selected.length&&row.lineKey!=='misc'&&entry.foodId)selected=[{foodId:entry.foodId,portions:row.count}];
    if(!selected.length)return'<span style="color:var(--text-dim,#999)">Nenhum alimento guardado</span>';
    return selected.map(item=>{
      const food=foods.get(String(item?.foodId||''))||'Alimento não encontrado na lista atual';
      const portions=Number(item?.portions);
      const amount=Number.isFinite(portions)&&portions>0?' · '+number(portions)+' '+(portions===1?'porção':'porções'):'';
      return'<span>'+escape(food+amount)+'</span>';
    }).join('<br>');
  }
  function resultsMarkup(scope,list,foods){
    if(!list.length)return '';
    const byLine=new Map();
    for(const entry of list){
      byLine.set(tuple(entry.variantId,entry.mealId,entry.lineKey),entry);
    }
    const sections=[],unmatched=new Set(byLine.keys());
    for(const variant of Array.isArray(scope.plan.variants)?scope.plan.variants:[]){
      const meals=Array.isArray(variant.meals)?[...variant.meals].sort((a,b)=>(a.time||'').localeCompare(b.time||'')):[];
      meals.forEach((meal,index)=>{
        const rows=portionRows(meal).filter(row=>row.lineKey);
        if(!rows.length)return;
        const lines=[...rows,{text:'Alimentos diversos',lineKey:'misc'}].map(row=>{
          const key=tuple(variant.id,meal.id,row.lineKey);
          const entry=byLine.get(key);
          unmatched.delete(key);
          return'<li style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;padding:8px 0;border-bottom:1px solid var(--border,#38312d)"><span>'+escape(row.text)+'</span><strong style="text-align:right;overflow-wrap:anywhere;font-weight:600">'+selections(entry,row,foods)+'</strong></li>';
        }).join('');
        sections.push('<section style="margin:10px 0;padding:10px;border:1px solid var(--border,#38312d);border-radius:9px"><h4 style="margin:0 0 5px;font-size:13px">'+escape(variant.name||'Divisão')+' · Refeição '+(index+1)+'</h4><ul style="list-style:none;margin:0;padding:0">'+lines+'</ul></section>');
      });
    }
    const notice=unmatched.size?'<p>Há registros salvos em refeições ou porções que mudaram nesta dieta.</p>':'';
    return notice+(sections.join('')||'<p>Esta dieta ainda não tem porções de alimentos para conferir.</p>');
  }
  function draw(scope,view){
    if(!panel)return;
    panel.host.hidden=!scope;
    panel.button.disabled=!!view?.request;
    panel.button.textContent=view?.request?'Atualizando…':'Atualizar';
    panel.status.textContent=view?.message||'';
    panel.results.innerHTML=view?.records?.length?resultsMarkup(scope,view.records,view.foods):'';
  }
  function reconcileScope(){
    const scope=currentScope();
    if(!scope||state?.key!==scope.key){
      state=scope?{key:scope.key,request:null,records:null,foods:new Map(),message:''}:null;
      draw(scope,state);
    }
    return scope;
  }
  function isCurrent(view){
    return state===view&&currentScope()?.key===view.key;
  }
  function errorMessage(error){
    const code=String(error?.code||'').split('/').pop();
    if(code==='permission-denied')return 'Sem permissão para consultar as escolhas deste aluno.';
    if(code==='unauthenticated')return 'Sua sessão não foi confirmada. Entre novamente para consultar as escolhas.';
    return 'Não foi possível atualizar as escolhas. Tente novamente.';
  }
  async function readFoodNames(records,names){
    addCatalogNames(names,typeof FOOD_OPTIONS==='undefined'?null:FOOD_OPTIONS);
    const missing=records.some(entry=>entry.foodId&&!names.has(entry.foodId)||
      Array.isArray(entry.selections)&&entry.selections.some(item=>item?.foodId&&!names.has(item.foodId)));
    if(!missing)return;
    try{
      const ref=db.collection('foodOptions').doc('main');
      const snapshot=await cloudGet({get:()=>ref.get({source:'server'})},'nomes dos alimentos escolhidos');
      if(confirmed(snapshot)&&snapshot.exists)addCatalogNames(names,snapshot.data());
    }catch(error){
      console.warn('[Team Bulls] Nomes dos alimentos indisponíveis.',error?.code);
    }
  }
  function refresh(force=true){
    const scope=reconcileScope(),view=state;
    if(!view)return Promise.resolve(false);
    if(view.request)return view.request;
    if(!force&&view.records!==null){draw(scope,view);return Promise.resolve(true);}
    if(typeof navigator!=='undefined'&&navigator.onLine===false){
      view.message='Você está sem conexão. Reconecte para atualizar as escolhas.';
      draw(scope,view);
      return Promise.resolve(false);
    }
    view.message=view.records===null?'Carregando escolhas do aluno…':'Atualizando escolhas do aluno…';
    view.request=Promise.resolve().then(async()=>{
      try{
        if(!isCurrent(view))return false;
        let query=db.collection('mealCompletions').where('studentUid','==',scope.uid).where('recordType','==',TYPE).where('dietId','==',scope.dietId);
        if(typeof query.limit==='function')query=query.limit(500);
        const snapshot=await cloudGet({get:()=>query.get({source:'server'})},'escolhas de alimentos do aluno');
        if(!isCurrent(view))return false;
        const docs=snapshot?.docs;
        if(!confirmed(snapshot)||!Array.isArray(docs)||!docs.every(confirmed))throw new Error('Consulta não confirmada');
        const records=docs.map(doc=>doc.data()).filter(entry=>entry?.studentUid===scope.uid&&String(entry.dietId)===scope.dietId&&entry.recordType===TYPE);
        // Mostra as escolhas confirmadas mesmo quando só o catálogo precisa ser recuperado.
        const foods=new Map(view.foods);
        const naming=readFoodNames(records,foods);
        view.records=records;
        view.foods=foods;
        view.message=records.length?'Escolhas atualizadas.':'Ainda não há escolhas sincronizadas para esta dieta.';
        draw(currentScope(),view);
        await naming;
        return isCurrent(view);
      }catch(error){
        if(isCurrent(view)){
          view.message=errorMessage(error);
          if(/(?:permission-denied|unauthenticated)$/.test(String(error?.code||''))){
            view.records=null;
            view.foods.clear();
          }else if(view.records?.length){
            view.message+=' As últimas escolhas confirmadas continuam visíveis.';
          }
        }
        console.warn('[Team Bulls] Revisão das escolhas do aluno indisponível.',error?.code);
        return false;
      }finally{
        view.request=null;
        if(isCurrent(view))draw(currentScope(),view);
        else if(state===view)reconcileScope();
      }
    });
    draw(scope,view);
    return view.request;
  }
  function install(){
    if(panel||typeof openDietDetail!=='function'||typeof renderMealsList!=='function')return;
    const host=document.getElementById(HOST_ID),screen=document.getElementById('screen-ts-diet-detail');
    const button=host?.querySelector('[data-tb-food-review-refresh]');
    const status=host?.querySelector('[data-tb-food-review-status]');
    const results=host?.querySelector('[data-tb-food-review-results]');
    if(!screen||!button||!status||!results)return;
    panel={host,button,status,results};
    button.addEventListener('click',()=>void refresh(true));
    const open=openDietDetail,renderMeals=renderMealsList;
    openDietDetail=async function(...args){
      const result=await open.apply(this,args);
      if(args[1]===true&&String(args[0])===currentScope()?.dietId)await refresh(true);
      else reconcileScope();
      return result;
    };
    renderMealsList=function(...args){
      const result=renderMeals.apply(this,args);
      const scope=reconcileScope();
      if(scope&&state?.records!==null)draw(scope,state);
      return result;
    };
    function syncScope(){
      const previous=state;
      if(reconcileScope()&&state!==previous)void refresh(false);
    }
    if(typeof MutationObserver==='function')new MutationObserver(syncScope).observe(screen,{attributes:true,attributeFilter:['class']});
    window.addEventListener('online',()=>void refresh(true));
    window.addEventListener('team-bulls-runtime-state',syncScope);
    syncScope();
  }
  window.TeamBullsTrainerFoodChoiceReview=Object.freeze({version:VERSION,refresh,portionRows});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
  window.addEventListener('team-bulls-runtime-ready',install);
})();
