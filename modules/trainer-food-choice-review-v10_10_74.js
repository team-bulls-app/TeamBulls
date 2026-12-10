/* Team Bulls — treinador confere as escolhas de alimentos sincronizadas do aluno. */
'use strict';
(()=>{
  if(window.TeamBullsTrainerFoodChoiceReview)return;
  const VERSION='10.10.74-trainerfood1',TYPE='food_choice',HOST_ID='trainer-food-choice-review';
  const groups={carbo:'carb',carboidrato:'carb',carboidratos:'carb',proteina:'prot',proteinas:'prot',gordura:'gord',gorduras:'gord',fruta:'fruit',frutas:'fruit'};
  let generation=0,loadedKey='',records=[],loading=null,installed=false;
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
  function currentScope(){
    try{
      const uid=String(VIEW_STUDENT?.uid||''),diet=currentDiet();
      if(CURRENT_USER?.role!=='trainer'||MODE!=='cloud'||DIET_CONTEXT?.trainer!==true||!uid||String(DIET_CONTEXT.targetUid||'')!==uid||String(MEAL_CTX?.targetUid||'')!==uid||MEAL_CTX?.listId!=='ts-diet-meals-list'||!diet||String(CURRENT_DIET_ID)!==String(diet.id)||!document.getElementById('screen-ts-diet-detail')?.classList?.contains('active'))return null;
      return{uid,dietId:String(diet.id),plan:diet,name:String(VIEW_STUDENT?.name||'aluno')};
    }catch(error){return null;}
  }
  function host(){return document.getElementById(HOST_ID);}
  function header(message){return'<header style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px"><h3 style="margin:0;font-size:16px">Escolhas de alimentos do aluno</h3><button type="button" data-tb-food-review-refresh style="min-height:40px;padding:7px 10px;border:1px solid var(--border,#555);border-radius:8px;background:transparent;color:inherit;font:inherit">Atualizar</button></header><p style="margin:0 0 10px;color:var(--text-dim,#999);font-size:12px;line-height:1.5">'+escape(message)+'</p>';}
  function catalog(){
    const result=new Map();
    try{
      for(const category of FOOD_OPTIONS?.categories||[])for(const item of category.items||[])if(item?.id)result.set(String(item.id),String(item.name||'Alimento'));
      for(const item of FOOD_OPTIONS?.misc||[])if(item?.id)result.set(String(item.id),String(item.name||'Alimento'));
    }catch(error){}
    return result;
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
  function render(message='Escolhas confirmadas pela conta do aluno.',list=records){
    const target=host();if(!target)return;
    const scope=currentScope();
    if(!scope){target.innerHTML='';return;}
    const byLine=new Map();
    for(const entry of list){
      if(!entry||entry.recordType!==TYPE||entry.studentUid!==scope.uid||String(entry.dietId)!==scope.dietId)continue;
      byLine.set(tuple(entry.variantId,entry.mealId,entry.lineKey),entry);
    }
    const foods=catalog(),sections=[];
    for(const variant of Array.isArray(scope.plan.variants)?scope.plan.variants:[]){
      const meals=Array.isArray(variant.meals)?variant.meals:[];
      meals.forEach((meal,index)=>{
        const rows=portionRows(meal).filter(row=>row.lineKey);
        if(!rows.length)return;
        const lines=[...rows,{text:'Alimentos diversos',lineKey:'misc'}].map(row=>{
          const entry=byLine.get(tuple(variant.id,meal.id,row.lineKey));
          return'<li style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;padding:8px 0;border-bottom:1px solid var(--border,#38312d)"><span>'+escape(row.text)+'</span><strong style="text-align:right;overflow-wrap:anywhere;font-weight:600">'+selections(entry,row,foods)+'</strong></li>';
        }).join('');
        sections.push('<section style="margin:10px 0;padding:10px;border:1px solid var(--border,#38312d);border-radius:9px"><h4 style="margin:0 0 5px;font-size:13px">'+escape(variant.name||'Divisão')+' · Refeição '+(index+1)+'</h4><ul style="list-style:none;margin:0;padding:0">'+lines+'</ul></section>');
      });
    }
    target.innerHTML=header(message)+'<div style="color:var(--text,#eee);font-size:13px">'+(sections.join('')||'<p>Esta dieta ainda não tem porções de alimentos para conferir.</p>')+'</div><small style="display:block;margin-top:8px;color:var(--text-dim,#999);font-size:11px;line-height:1.45">Escolhas feitas sem conexão aparecem após sincronização. Esta área é somente para conferência.</small>';
  }
  async function refresh(force=true){
    const scope=currentScope();
    if(!scope){generation++;loadedKey='';records=[];render('');return false;}
    const key=tuple(scope.uid,scope.dietId);
    if(loading?.key===key){const active=loading.promise;await active.catch(()=>false);if(!force&&loadedKey===key){render();return true;}if(loading?.key===key&&loading.promise!==active)return loading.promise;}
    if(!force&&loadedKey===key){render();return true;}
    const token=++generation;
    render('Carregando escolhas confirmadas do aluno…');
    const promise=(async()=>{
      try{
        let query=db.collection('mealCompletions').where('studentUid','==',scope.uid).where('recordType','==',TYPE).where('dietId','==',scope.dietId);
        if(typeof query.limit==='function')query=query.limit(500);
        const snapshot=await cloudGet({get:()=>query.get({source:'server'})},'escolhas de alimentos do aluno');
        if(token!==generation||currentScope()?.uid!==scope.uid||currentScope()?.dietId!==scope.dietId)return false;
        records=(snapshot.docs||[]).map(doc=>doc.data()).filter(entry=>entry?.studentUid===scope.uid&&String(entry.dietId)===scope.dietId&&entry.recordType===TYPE);
        loadedKey=key;render(records.length?'Escolhas confirmadas pela conta do aluno.':'Ainda não há escolhas sincronizadas para esta dieta.',records);
        return true;
      }catch(error){
        if(token===generation&&currentScope()?.uid===scope.uid&&currentScope()?.dietId===scope.dietId){loadedKey='';records=[];render('Não foi possível consultar as escolhas salvas. Confira a conexão e tente novamente.');}
        console.warn('[Team Bulls] Revisão das escolhas do aluno indisponível.',error?.code||error?.message);return false;
      }
    })().finally(()=>{if(loading?.promise===promise)loading=null;});
    loading={key,promise};return promise;
  }
  function install(){
    if(installed||typeof openDietDetail!=='function'||typeof renderMealsList!=='function')return;
    installed=true;
    if(!openDietDetail.__tbTrainerFoodReview){
      const base=openDietDetail;
      openDietDetail=async function(...args){const result=await base.apply(this,args);if(args[1]===true)await refresh(true);else render('');return result;};
      openDietDetail.__tbTrainerFoodReview=true;
    }
    if(!renderMealsList.__tbTrainerFoodReview){
      const base=renderMealsList;
      renderMealsList=function(...args){const result=base.apply(this,args);if(document.getElementById('screen-ts-diet-detail')?.classList?.contains('active')&&loadedKey)render();return result;};
      renderMealsList.__tbTrainerFoodReview=true;
    }
    document.addEventListener('click',event=>{if(event.target?.closest?.('[data-tb-food-review-refresh]')){event.preventDefault();void refresh(true);}});
    window.addEventListener('online',()=>{if(document.getElementById('screen-ts-diet-detail')?.classList?.contains('active'))void refresh(true);});
    window.addEventListener('team-bulls-runtime-ready',()=>{if(document.getElementById('screen-ts-diet-detail')?.classList?.contains('active'))void refresh(true);});
    if(document.getElementById('screen-ts-diet-detail')?.classList?.contains('active'))void refresh(true);
  }
  window.TeamBullsTrainerFoodChoiceReview=Object.freeze({version:VERSION,refresh,portionRows});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
  window.addEventListener('team-bulls-runtime-ready',install);
})();
