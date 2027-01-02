/* Team Bulls — escolhas recorrentes por porção, sem alterar a prescrição. */
'use strict';
(()=>{
  if(window.TeamBullsStudentFoodChoices)return;
  const VERSION='10.10.64-foodchoices20',TYPE='food_choice',PREFIX='team_bulls_food_choices_v1_',DIAGNOSTICS_PREFIX='team_bulls_food_choices_diag_v1_';
  const FAVORITES_PREFIX='team_bulls_food_favorites_v1_';
  const drafts=new Map(),errors=new Map(),inflight=new Map(),remote=new Map(),volatile=new Set(),expandedRows=new Set(),interactedRows=new Set(),diagnosticCache=new Map();
  let loaded='',loading=null,epoch=0,loadErrorKey='',loadErrorMessage='';
  const FOOD_SYNC_ERROR_CATEGORIES=new Set(['network','permission','storage','conflict','other']);
  const emptyFoodDiagnostics=()=>({version:1,failures:Object.create(null)});
  function foodDiagnosticId(value){
    const text=String(value||'');let first=2166136261,second=2246822519;
    for(let i=0;i<text.length;i++){const code=text.charCodeAt(i);first=Math.imul(first^code,16777619);second=Math.imul(second^code,3266489917);}
    return(first>>>0).toString(16).padStart(8,'0')+(second>>>0).toString(16).padStart(8,'0');
  }
  function readFoodDiagnostics(uidValue){
    const uid=String(uidValue||'');if(!uid)return emptyFoodDiagnostics();
    if(diagnosticCache.has(uid))return diagnosticCache.get(uid);
    let state=emptyFoodDiagnostics();
    try{
      const parsed=JSON.parse(localStorage.getItem(DIAGNOSTICS_PREFIX+encodeURIComponent(uid))||'null');
      if(parsed?.version===1&&parsed.failures&&typeof parsed.failures==='object'&&!Array.isArray(parsed.failures)){
        const failures=Object.create(null);
        Object.entries(parsed.failures).slice(-400).forEach(([key,item])=>{
          if(/^[a-f0-9]{16}$/i.test(key)&&FOOD_SYNC_ERROR_CATEGORIES.has(item?.category)&&Number.isFinite(Number(item?.at)))failures[key]={category:item.category,at:Math.max(0,Math.min(8640000000000000,Math.trunc(Number(item.at))))};
        });
        state={version:1,failures};
      }
    }catch(error){}
    diagnosticCache.set(uid,state);return state;
  }
  function writeFoodDiagnostics(uidValue,state){
    const uid=String(uidValue||'');if(!uid)return;
    diagnosticCache.set(uid,state);
    try{localStorage.setItem(DIAGNOSTICS_PREFIX+encodeURIComponent(uid),JSON.stringify(state));}catch(error){}
  }
  function foodSyncErrorCategory(error){
    const code=String(error?.code||'').toLowerCase(),message=String(error?.message||'').toLowerCase();
    if(code.includes('permission-denied')||code.includes('unauthenticated'))return'permission';
    if(code.includes('quota')||code.includes('storage')||message.includes('armazenamento'))return'storage';
    if(code.includes('conflict'))return'conflict';
    if(code.includes('timeout')||code.includes('unavailable')||code.includes('network')||code.includes('deadline-exceeded')||message.includes('offline'))return'network';
    return'other';
  }
  function markFoodFailure(uidValue,key,error){
    const uid=String(uidValue||''),identity=String(key||'');if(!uid||!identity||identity.length>1200)return;
    const state=readFoodDiagnostics(uid);state.failures[foodDiagnosticId(identity)]={category:foodSyncErrorCategory(error),at:Date.now()};
    const ids=Object.keys(state.failures);if(ids.length>400){ids.sort((a,b)=>Number(state.failures[a]?.at||0)-Number(state.failures[b]?.at||0));ids.slice(0,ids.length-400).forEach(id=>delete state.failures[id]);}
    writeFoodDiagnostics(uid,state);
  }
  function clearFoodFailure(uidValue,key){
    const uid=String(uidValue||''),identity=String(key||'');if(!uid||!identity||identity.length>1200)return;
    const state=readFoodDiagnostics(uid),id=foodDiagnosticId(identity);
    if(!Object.prototype.hasOwnProperty.call(state.failures,id))return;
    delete state.failures[id];writeFoodDiagnostics(uid,state);
  }
  const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatter=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3});
  const number=value=>formatter.format(value);
  const groups={carbo:'carb',carboidrato:'carb',carboidratos:'carb',proteina:'prot',proteinas:'prot',gordura:'gord',gorduras:'gord',fruta:'fruit',frutas:'fruit'};
  const groupLabels={carb:'carboidrato',prot:'proteína',gord:'gordura',fruit:'fruta'};
  const MIXED_LINE='misc';
  const portionUnits=value=>Math.round(Number(value)*1000);
  function mixedEquivalences(note){
    const text=clean(note).replace(/[¼½¾]/g,char=>({'¼':'0,25','½':'0,5','¾':'0,75'}[char]))
      .replace(/^(?:subtrair|subtrai|descontar|equivale a|equivalente a|corresponde a|substitui)\s+/,'')
      .replace(/\s+(?:daquela|dessa|desta|da) refeicao[.!]?$/,'').replace(/[.!]$/,'').trim();
    const macros={};
    for(const term of text.split(/\s+(?:e)\s+|\s*[+;]|,\s+(?=\d|\.)/)){
      const match=/^(\d+(?:[.,]\d+)?(?:\/\d+)?|[.,]\d+)\s+por(?:cao|coes)\s+(?:de\s+)?(carbo|carboidratos?|proteinas?|gorduras?|frutas?)$/.exec(term.trim());
      if(!match)return null;
      const [numerator,denominator='1']=match[1].replace(',','.').split('/');
      const count=portionUnits(Number(numerator)/Number(denominator)),group=groups[match[2]];
      if(!Number.isFinite(count)||count<=0||count>100000||Object.prototype.hasOwnProperty.call(macros,group))return null;
      macros[group]=count;
    }
    return macros;
  }
  function parse(text){
    const match=/^(\d+(?:[.,]\d+)?)\s+por(?:cao|coes)\s+(?:de\s+)?(carbo|carboidratos?|proteinas?|gorduras?|frutas?)$/.exec(clean(text));
    if(!match)return null;
    const count=Number(match[1].replace(',','.'));
    return Number.isFinite(count)&&count>0&&count<=100?{group:groups[match[2]],count}:null;
  }
  function rows(meal){
    const occurrences=new Map();
    return String(meal.items||'').split('\n').map(text=>text.trim()).filter(Boolean).map(text=>{
      const portion=parse(text);if(!portion)return{text};
      const identity=portion.group+'_'+portion.count,occurrence=occurrences.get(identity)||0;
      occurrences.set(identity,occurrence+1);
      return{text,...portion,lineKey:identity+'_'+occurrence};
    });
  }
  function scale(amount,count){
    if(!Number.isFinite(count)||count<=0)return null;
    const match=/^(\d+(?:[.,]\d+)?)\s*(g|ml|fatias?|unidades?|(?:colher|colheres) de sopa)(?:\s*\((\d+(?:[.,]\d+)?)\s*(unidades?)\))?$/i.exec(String(amount||'').trim());
    if(!match)return null;
    const primary=Number(match[1].replace(',','.'))*count;if(!Number.isFinite(primary)||primary<=0)return null;
    const unit=clean(match[2]);
    const label=(value,kind)=>kind==='g'||kind==='ml'?kind:kind.startsWith('fatia')?(value<=1?'fatia':'fatias'):kind.startsWith('unidade')?(value<=1?'unidade':'unidades'):(value<=1?'colher de sopa':'colheres de sopa');
    let result=number(primary)+' '+label(primary,unit);
    if(match[3]){const secondary=Number(match[3].replace(',','.'))*count;result+=' ('+number(secondary)+' '+label(secondary,'unidade')+')';}
    return result;
  }
  function foods(row){
    if(row.mixed){
      return row.available??(FOOD_OPTIONS?.misc||[]).flatMap(item=>{
        const macros=mixedEquivalences(item?.note);
        if(!macros||typeof item.id!=='string'||!item.id||item.id.length>200)return[];
        const amount=/[—–-]\s*(\d+(?:[.,]\d+)?\s*(?:g|ml))\b/i.exec(String(item.name||''))?.[1];
        return[{...item,macros,amount}];
      });
    }
    try{return (FOOD_OPTIONS.categories||[]).filter(category=>row.group==='fruit'?['fruta1','fruta2'].includes(category.id):category.id===row.group).flatMap(category=>(category.items||[]).map(item=>({...item,quantity:scale(item.amount,row.count)}))).filter(item=>item.id&&item.quantity);}catch(error){return[];}
  }
  function mixedRow(mealRows){
    const totals={};
    for(const row of mealRows){if(row.lineKey)totals[row.group]=(totals[row.group]||0)+portionUnits(row.count);}
    return{text:'Alimentos diversos',lineKey:MIXED_LINE,mixed:true,count:100,totals};
  }
  function mixedUsed(items,available){
    const used={};
    for(const item of items){
      const food=available.find(option=>option.id===item.foodId),units=portionUnits(item.portions);
      if(!food?.macros||!Number.isFinite(units)||units<=0)continue;
      for(const [group,amount] of Object.entries(food.macros))used[group]=(used[group]||0)+amount*units;
    }
    return used;
  }
  function mixedLimit(row,food,used){
    return Math.max(0,Math.min(100000,...Object.entries(food.macros).map(([group,count])=>Math.floor(((row.totals[group]||0)*1000-(used[group]||0))/count))))/1000;
  }
  function normalizedMixed(row,items,available){
    if(!Array.isArray(items)||items.length>8)return null;
    const result=[],seen=new Set();
    for(const item of items){
      const foodId=String(item?.foodId||''),portions=roundPortions(item?.portions);
      if(!foodId||seen.has(foodId)||portions<=0||portions>100||!available.some(food=>food.id===foodId))return null;
      seen.add(foodId);result.push({foodId,portions});
    }
    const used=mixedUsed(result,available);
    return Object.entries(used).every(([group,value])=>value<=(row.totals[group]||0)*1000)?result:null;
  }
  function mealRows(meal,ctx,records){
    const list=rows(meal),mixed=mixedRow(list),available=foods(mixed),mixedCtx={...ctx,lineKey:MIXED_LINE};
    mixed.available=available;
    const entry=records[entryKey(mixedCtx)],saved=savedAllocations(entry,mixedCtx,mixed,available);
    const adjusted=deductMixedPortions(list,mixedUsed(saved,available));
    return available.length||entry?[...adjusted,mixed]:adjusted;
  }
  function deductMixedPortions(list,used){
    const remaining=Object.fromEntries(Object.entries(used).map(([group,amount])=>[group,Math.ceil(amount/1000)]));
    return list.map(row=>{
      const deduction=Math.min(portionUnits(row.count)||0,remaining[row.group]||0);
      if(!deduction)return row;
      remaining[row.group]-=deduction;
      return{...row,prescribedCount:row.count,count:(portionUnits(row.count)-deduction)/1000};
    });
  }
  function resizeAllocations(items,count){
    if(count<=0||!items.length)return[];
    const total=items.reduce((sum,item)=>sum+portionUnits(item.portions),0),target=portionUnits(count);
    let cumulative=0,allocated=0;
    return items.flatMap(item=>{
      cumulative+=portionUnits(item.portions);
      const next=Math.round(target*cumulative/total),units=next-allocated;allocated=next;
      return units>0?[{...item,portions:units/1000}]:[];
    });
  }
  function foodQuantity(row,food,portions){
    return row.mixed?(scale(food.amount,portions)||number(portions)+' × porção da tabela'):scale(food.amount,portions);
  }
  // Reserve a quantidade das linhas ainda sem alimento. Só o saldo livre pode
  // ser usado em outra linha. Milésimos evitam diferenças como 0,1 + 0,2.
  function portionPlan(row,values){
    const add='+ Adicionar alimento';
    if(row.mixed)return{canAdd:values.length<8,addLabel:add};
    const units=values.map(item=>portionUnits(item.portions));
    const total=units.reduce((sum,value)=>sum+value,0),balance=portionUnits(row.count)-total;
    const largest=Math.max(...units),split=balance===0&&largest>=2?units.indexOf(largest):-1;
    const canAdd=values.length<8&&(balance>0||split>=0);
    let addLabel=add;
    if(canAdd&&balance>0)addLabel+=' · usar '+number(balance/1000);
    if(canAdd&&split>=0)addLabel+=values.length===1?' · dividir ao meio':' · dividir o alimento '+(split+1);
    return{total:total/1000,balance,canAdd,addLabel,split};
  }
  function balanceAction(plan,food,index){
    if(!food||!(plan.balance>0))return null;
    const extra=number(plan.balance/1000);
    return{text:'Usar saldo (+'+extra+')',label:'Usar saldo de '+extra+' no alimento '+(index+1)+' · '+food.name};
  }
  function distributionLabel(row,values,available,complete,plan){
    if(row.mixed){
      const used=mixedUsed(values,available);
      const summary=Object.entries(used).map(([group,amount])=>number(Math.ceil(amount/1000)/1000)+' de '+groupLabels[group]).join(' · ');
      return summary?'Desconto em porções: '+summary+(complete?'.':' · acima do disponível ou escolha incompleta.'):'Use as equivalências da tabela para descontar porções da refeição.';
    }
    const {total,balance}=plan;
    const unit=count=>count===1?'porção':'porções';
    const amount=number(total)+' de '+number(row.count)+' '+unit(row.count);
    if(balance<0)return 'Total atual: '+amount+'. Reduza '+number(-balance/1000)+' '+unit(-balance/1000)+(row.prescribedCount!==undefined?' após o desconto de alimentos diversos.':'.');
    if(complete){
      const parts=values.length>1?values.map(item=>number(item.portions)+' de '+available.find(food=>food.id===item.foodId).name).join(' + ')+' · ':'';
      return parts+'Distribuição completa · '+amount+'.';
    }
    const missing=values.findIndex(item=>!available.some(food=>food.id===item.foodId));
    const saldo=balance>0?' Saldo: '+number(balance/1000)+' '+unit(balance/1000)+'.':'';
    if(missing>=0)return 'Escolha o alimento '+(missing+1)+' para calcular a quantidade.'+saldo;
    const invalid=values.findIndex(item=>item.portions<=0);
    if(invalid>=0)return 'Informe a porção do alimento '+(invalid+1)+' com até 3 casas decimais.'+saldo;
    return 'Total atual: '+amount+'.'+saldo;
  }
  function context(){
    try{
      const user=CURRENT_USER,plan=currentDiet(),variant=currentDietVariant();
      if(!user?.uid||user.role!=='student'||DIET_CONTEXT.trainer||MEAL_CTX.listId!=='diet-meals-list'||!MEAL_CTX.canToggleDone||!plan||!variant)return null;
      if(MODE==='cloud'&&typeof auth!=='undefined'&&auth?.currentUser?.uid&&auth.currentUser.uid!==user.uid)return null;
      if((DIET_CONTEXT.targetUid&&DIET_CONTEXT.targetUid!==user.uid)||(MEAL_CTX.targetUid&&MEAL_CTX.targetUid!==user.uid))return null;
      return{studentUid:String(user.uid),dietId:String(plan.id),variantId:String(variant.id)};
    }catch(error){return null;}
  }
  const scopeKey=ctx=>JSON.stringify([ctx.studentUid,ctx.dietId]);
  const entryKey=ctx=>JSON.stringify([ctx.studentUid,ctx.dietId,ctx.variantId,ctx.mealId,ctx.lineKey]);
  const favoriteMealKey=ctx=>JSON.stringify([ctx.studentUid,ctx.dietId,ctx.variantId,ctx.mealId]);
  function read(uid,strict=false){
    try{
      const raw=localStorage.getItem(PREFIX+uid);
      if(raw==null)return{};
      const value=JSON.parse(raw);
      if(value?.version===1&&value.records&&typeof value.records==='object'&&!Array.isArray(value.records))return value.records;
    }catch{}
    // Uma leitura indisponível não autoriza substituir todas as pendências por um registro novo.
    if(strict)throw Object.assign(new Error('Não foi possível ler as escolhas deste aparelho.'),{code:'storage-unavailable'});
    return{};
  }
  function store(uid,key,entry,expected){
    const records=read(uid,true);if(expected&&records[key]?.mutationId!==expected)return false;
    records[key]=entry;
    try{writeRecords(uid,records);volatile.delete(key);}catch(error){volatile.add(key);throw error;}
    return true;
  }
  function writeRecords(uid,records){
    localStorage.setItem(PREFIX+uid,JSON.stringify({version:1,records}));
  }
  function valid(entry,ctx){
    const identity=!!entry&&['studentUid','dietId','variantId','mealId','lineKey'].every(field=>typeof ctx[field]==='string'&&ctx[field].length>0&&entry[field]===ctx[field])&&entry.recordType===TYPE;
    if(!identity)return false;
    const legacy=typeof entry.foodId==='string'&&entry.foodId.length>0&&entry.foodId.length<=200;
    const allocations=Array.isArray(entry.selections)&&entry.selections.length>0&&entry.selections.length<=8&&entry.selections.every(item=>item&&typeof item.foodId==='string'&&item.foodId.length>0&&item.foodId.length<=200&&Number.isFinite(Number(item.portions))&&Number(item.portions)>0&&Number(item.portions)<=100);
    if(ctx.lineKey===MIXED_LINE)return allocations||Array.isArray(entry.selections)&&entry.selections.length===0&&entry.foodId==='';
    return legacy||allocations;
  }
  const roundPortions=value=>{
    const text=String(value??'').trim().replace(',','.');
    return /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(text)?Math.round(Number(text)*1000)/1000:0;
  };
  function normalizedAllocations(row,items,available,{allowBlank=false,requireTotal=true}={}){
    if(row.mixed)return normalizedMixed(row,items,available);
    if(!Array.isArray(items)||!items.length||items.length>8)return null;
    const seen=new Set(),result=[];let total=0;
    for(const item of items){
      const foodId=String(item?.foodId||''),portions=roundPortions(item?.portions);
      if(!Number.isFinite(portions)||portions<=0||portions>row.count)return null;
      if(!foodId){if(!allowBlank)return null;}
      else{
        if(seen.has(foodId)||!available.some(food=>food.id===foodId))return null;
        seen.add(foodId);
      }
      result.push({foodId,portions});total+=portions;
    }
    if(total>row.count+0.001)return null;
    if(requireTotal&&(result.some(item=>!item.foodId)||portionUnits(total)!==portionUnits(row.count)))return null;
    return result;
  }
  function savedAllocations(entry,ctx,row,available=foods(row)){
    if(!valid(entry,ctx))return[];
    let raw=Array.isArray(entry.selections)?entry.selections:null;
    const count=row.prescribedCount??row.count,original={...row,count};
    if(!row.mixed){
      if(raw?.length===1&&entry.foodId&&raw[0]?.foodId!==entry.foodId)raw=[{foodId:entry.foodId,portions:count}];
      if(!raw&&entry.foodId)raw=[{foodId:entry.foodId,portions:count}];
    }
    const normalized=normalizedAllocations(original,raw,available);
    if(!normalized)return[];
    const allocations=row.prescribedCount===undefined?normalized:resizeAllocations(normalized,row.count);
    return allocations.map(item=>{const food=available.find(option=>option.id===item.foodId);return{...item,food,quantity:foodQuantity(row,food,item.portions)};});
  }
  function selectionsMatch(left,right){
    return Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&left.every((item,index)=>item.foodId===right[index].foodId&&roundPortions(item.portions)===roundPortions(right[index].portions));
  }
  const draftKey=key=>'team_bulls_food_draft_v1_'+key;
  function rememberDraft(state,row,values){
    const key=state.key;
    const draft={at:Date.now(),base:state.entry?.mutationId||'',count:row.count,values};
    drafts.set(key,draft);errors.delete(key);
    try{
      localStorage.setItem(draftKey(key),JSON.stringify(draft));
    }catch{errors.set(key,'A alteração está apenas nesta tela. Toque em Guardar antes de sair.');}
  }
  function forgetDraft(key){
    drafts.delete(key);
    try{localStorage.removeItem(draftKey(key));}catch{}
  }
  function draftFor(key,row,saved){
    if(!drafts.has(key)){
      try{
        const raw=localStorage.getItem(draftKey(key)),draft=raw&&JSON.parse(raw);
        if(draft&&Date.now()-draft.at<7*86400000&&
          Array.isArray(draft.values)&&draft.values.length>0&&draft.values.length<=8&&draft.values.every(i=>typeof i?.foodId==='string'&&Number.isFinite(i.portions))){
          drafts.set(key,draft);expandedRows.add(key);
        }else if(raw)localStorage.removeItem(draftKey(key));
      }catch{}
    }
    const source=drafts.get(key)?.values||(saved.length?saved:[{foodId:'',portions:row.mixed?1:row.count}]);
    return source.map(item=>({foodId:String(item.foodId||''),portions:roundPortions(item.portions)}));
  }
  function draftMessage(key,row,entry){
    const draft=drafts.get(key);
    if(draft&&draft.count!==row.count)return 'O saldo mudou. Confira as porções do rascunho antes de guardar.';
    if(draft&&draft.base!==(entry?.mutationId||''))return 'A escolha salva mudou. Confira este rascunho antes de substituir a escolha ou cancele para ver a versão salva.';
    return 'Rascunho neste aparelho. Toque em Guardar para confirmar.';
  }
  function distributionComplete(row,allocations,available){
    return allocations.length>0&&!!normalizedAllocations(row,allocations,available);
  }
  const preferRemote=(key,local)=>!local||(volatile.has(key)&&!local.pending);
  function recordsFor(uid){const records=read(uid);for(const [key,entry] of remote){if(entry.studentUid===uid&&preferRemote(key,records[key]))records[key]=entry;}return records;}
  function mealForContext(ctx){
    const variant=currentDiet()?.variants?.find(item=>String(item.id)===ctx.variantId);
    return variant?.meals?.find(item=>String(item.id)===ctx.mealId);
  }
  function live(ctx,{adjusted=false}={}){
    const own=context();if(!own||own.studentUid!==ctx.studentUid||own.dietId!==ctx.dietId)return null;
    const meal=mealForContext(ctx);
    if(!meal)return null;
    if(adjusted)return mealRows(meal,ctx,recordsFor(ctx.studentUid)).find(row=>row.lineKey===ctx.lineKey);
    return ctx.lineKey===MIXED_LINE?mixedRow(rows(meal)):rows(meal).find(row=>row.lineKey===ctx.lineKey);
  }
  function canCloud(uid){
    try{return navigator.onLine!==false&&MODE==='cloud'&&!!db&&auth?.currentUser?.uid===uid&&CURRENT_USER?.uid===uid&&CURRENT_USER?.role==='student';}catch(error){return false;}
  }
  const notify=(message,error=false)=>{if(typeof showToast==='function')showToast(message,error);};
  let deferredRefresh=null;
  const editingPortion=()=>document.activeElement?.matches?.('[data-tb-food-select],[data-tb-food-portions]');
  function paint(){
    deferredRefresh=null;
    if(context()&&typeof renderMealsList==='function')renderMealsList();
  }
  function paintAfterRefresh(current){
    // Substituir o cartão enquanto o seletor ou teclado está aberto perde o foco no iPhone.
    if(editingPortion()){deferredRefresh=current;return;}
    paint();
  }
  function readFavorites(studentUid){
    try{
      const data=JSON.parse(localStorage.getItem(FAVORITES_PREFIX+studentUid)||'null');
      return data?.studentUid===studentUid&&Array.isArray(data.favorites)?data.favorites.filter(item=>
        typeof item?.id==='string'&&typeof item.label==='string'&&Array.isArray(item.lines)&&item.lines.length):[];
    }catch(error){return[];}
  }
  function writeFavorites(studentUid,favorites){
    localStorage.setItem(FAVORITES_PREFIX+studentUid,JSON.stringify({studentUid,favorites}));
  }
  function favoriteFromSaved(mealRows,ctx,records){
    const lines=[],labels=[];
    for(const row of mealRows){
      if(!row.lineKey||!row.count)continue;
      const line={...ctx,lineKey:row.lineKey};
      const selected=savedAllocations(records[entryKey(line)],line,row);
      if(!selected.length)continue;
      lines.push({lineKey:row.lineKey,selections:selected.map(({foodId,portions})=>({foodId,portions}))});
      labels.push(...selected.map(item=>item.food.name+' ('+item.quantity+')'));
    }
    return lines.length?{label:labels.join(' + '),lines}:null;
  }
  function fitFavorite(meal,ctx,records,favorite){
    const base=rows(meal),mixed=mixedRow(base),mixedCtx={...ctx,lineKey:MIXED_LINE};
    const selectedMixed=favorite.lines.find(line=>line?.lineKey===MIXED_LINE);
    const available=foods(mixed);
    const existingMixed=savedAllocations(records[entryKey(mixedCtx)],mixedCtx,mixed,available);
    const mixedSelections=selectedMixed?normalizedMixed(mixed,selectedMixed.selections,available):existingMixed;
    if(!mixedSelections)return null;
    const adjusted=deductMixedPortions(base,mixedUsed(mixedSelections,available));
    const entries=[],seen=new Set();
    for(const line of favorite.lines){
      if(!line?.lineKey||seen.has(line.lineKey))return null;
      seen.add(line.lineKey);
      const row=line.lineKey===MIXED_LINE?mixed:adjusted.find(item=>item.lineKey===line.lineKey);
      if(!row?.count)return null;
      const selections=normalizedAllocations(row,line.selections,foods(row));
      if(!selections?.length)return null;
      entries.push({ctx:{...ctx,lineKey:line.lineKey},selections:row.prescribedCount===undefined?selections:resizeAllocations(selections,row.prescribedCount)});
    }
    return entries;
  }
  function favoriteMarkup(meal,ctx,records,visibleRows,ready){
    if(!ready||!visibleRows.some(row=>row.lineKey&&row.lineKey!==MIXED_LINE))return '';
    const candidate=favoriteFromSaved(visibleRows,ctx,records),favorites=readFavorites(ctx.studentUid);
    if(!candidate&&!favorites.length)return '';
    const key=favoriteMealKey(ctx),open=expandedRows.has(key)?' open':'';
    const add=candidate?'<button type="button" class="tb-food-small-btn" data-tb-food-favorite="add">Favoritar combinação</button>':'';
    const list=favorites.map(item=>{
      const compatible=!!fitFavorite(meal,ctx,records,item);
      return '<div class="tb-food-favorite"><strong>'+escape(item.label)+'</strong>'+
        (!compatible?'<small>As porções ou alimentos desta combinação não cabem nesta refeição.</small>':'')+
        '<div class="tb-food-actions"><button type="button" class="tb-food-small-btn" data-tb-food-favorite="apply" data-favorite-id="'+escape(item.id)+'" '+(!compatible?'disabled':'')+'>Aplicar</button>'+
        '<button type="button" class="tb-food-small-btn" data-tb-food-favorite="remove" data-favorite-id="'+escape(item.id)+'">Remover favorito</button></div></div>';
    }).join('');
    return '<li class="tb-food-choice tb-food-choice-accordion" data-tb-food-favorites="'+escape(key)+'"><details data-tb-food-favorite-list'+open+'>'+
      '<summary>Combinações favoritas</summary><div class="tb-food-editor">'+add+list+'</div></details></li>';
  }
  function currentFavoriteMeal(node){
    const own=context();if(!own||loaded!==scopeKey(own))return null;
    try{
      const [studentUid,dietId,variantId,mealId]=JSON.parse(node.dataset.tbFoodFavorites);
      const ctx={studentUid,dietId,variantId,mealId};
      if(favoriteMealKey({...own,mealId})!==favoriteMealKey(ctx))return null;
      const meal=mealForContext(ctx);return meal?{ctx,meal}:null;
    }catch(error){return null;}
  }
  function applyFavorite(meal,ctx,favorite){
    const current=recordsFor(ctx.studentUid),fit=fitFavorite(meal,ctx,current,favorite);
    if(!fit){notify('Esta combinação não cabe nas porções e macros desta refeição.',true);return;}
    const entries=fit.map(({ctx:line,selections})=>({line,selections,key:entryKey(line)}));
    if(entries.some(({key})=>inflight.has(key))){notify('Aguarde a sincronização desta refeição.',true);return;}
    const records=read(ctx.studentUid,true);
    const changed=entries.filter(({key,selections})=>!selectionsMatch(selections,current[key]?.selections));
    for(const {line,key,selections} of changed)records[key]=entryForSelection(line,selections,current[key]);
    if(changed.length)writeRecords(ctx.studentUid,records);
    for(const {key} of entries){forgetDraft(key);errors.delete(key);}
    for(const {key} of changed){volatile.delete(key);clearFoodFailure(ctx.studentUid,key);}
    paint();
    if(!changed.length){notify('Esta combinação já está aplicada.');return;}
    notify('Combinação aplicada à refeição neste aparelho.');
    if(canCloud(ctx.studentUid))void flush().catch(()=>{});
  }
  function changeFavorite(button){
    const target=currentFavoriteMeal(button.closest('[data-tb-food-favorites]'));
    if(!target)return;
    const {ctx,meal}=target,favorites=readFavorites(ctx.studentUid);
    try{
      if(button.dataset.tbFoodFavorite==='add'){
        const records=recordsFor(ctx.studentUid),candidate=favoriteFromSaved(mealRows(meal,ctx,records),ctx,records);
        if(!candidate||!fitFavorite(meal,ctx,records,candidate))return;
        if(favorites.some(item=>JSON.stringify(item.lines)===JSON.stringify(candidate.lines))){notify('Esta combinação já é favorita.');return;}
        writeFavorites(ctx.studentUid,[{id:uid(),...candidate},...favorites]);paint();
        notify('Combinação favoritada neste aparelho.');return;
      }
      const favorite=favorites.find(item=>item.id===button.dataset.favoriteId);
      if(!favorite)return;
      if(button.dataset.tbFoodFavorite==='remove'){
        writeFavorites(ctx.studentUid,favorites.filter(item=>item!==favorite));paint();
        notify('Combinação removida dos favoritos.');return;
      }
      if(button.dataset.tbFoodFavorite==='apply')applyFavorite(meal,ctx,favorite);
    }catch(error){notify('Não foi possível salvar no armazenamento deste aparelho.',true);}
  }
  function items(meal){
    const own=context();if(!own)return null;
    const records=recordsFor(own.studentUid),ready=loaded===scopeKey(own);
    const mealCtx={...own,mealId:String(meal.id)};
    const visibleRows=mealRows(meal,mealCtx,records);
    return visibleRows.map(row=>{
      if(!row.lineKey)return '<li>'+escape(row.text)+'</li>';
      if(row.count===0)return '<li><small>'+escape(row.text)+' · coberta pelos alimentos diversos</small></li>';
      const ctx={...mealCtx,lineKey:row.lineKey},key=entryKey(ctx),entry=records[key],available=foods(row);
      const saved=savedAllocations(entry,ctx,row,available),draft=draftFor(key,row,saved),hasDraft=drafts.has(key);
      const busy=inflight.has(key),pending=!!(entry?.pending&&(row.mixed||saved.length)),complete=distributionComplete(row,draft,available);
      const changed=hasDraft&&!selectionsMatch(draft,saved),sameSaved=saved.length&&!changed;
      const displayAllocations=(changed?draft:saved).map(item=>{const food=available.find(option=>option.id===item.foodId);return food?{...item,food,quantity:foodQuantity(row,food,item.portions)}:null;}).filter(Boolean);
      const invalidMixed=row.mixed&&entry?.selections?.length&&!saved.length;
      const status=errors.get(key)||(changed?draftMessage(key,row,entry):busy?'Sincronizando…':pending?'Guardado neste aparelho. Sincronização pendente.':saved.length?'Escolha guardada para todos os dias.':ready?'Distribua as porções entre os alimentos.':'Carregando tabela e escolhas…');
      const summaryName=displayAllocations.length?displayAllocations.map(item=>item.food.name).join(' + '):ready?(row.mixed?'Escolher alimento da tabela':'Escolher alimento'):'Carregando opções…';
      const summaryAmount=displayAllocations.length?displayAllocations.map(item=>item.quantity).join(' + '):row.mixed?'':number(row.count)+' '+(row.count===1?'porção':'porções');
      const detailOpen=expandedRows.has(key)||(!interactedRows.has(key)&&ready&&!saved.length)?' open':'';
      const rowLabel=row.prescribedCount===undefined?row.text:row.text+' · restam '+number(row.count);
      const summary='<summary class="tb-food-choice-summary"><span class="tb-food-summary-copy"><small>'+escape(rowLabel)+'</small><strong>'+escape(summaryName)+'</strong></span><span class="tb-food-summary-value"><span>'+escape(summaryAmount)+'</span><span class="tb-food-chevron" aria-hidden="true">⌄</span></span></summary>';
      const plan=portionPlan(row,draft);
      const allocationMarkup=draft.map((item,index)=>{
        const selectedElsewhere=new Set(draft.filter((other,otherIndex)=>otherIndex!==index&&other.foodId).map(other=>other.foodId));
        const used=row.mixed?mixedUsed(draft.filter((_,position)=>position!==index),available):null;
        const options='<option value="">Selecione um alimento</option>'+available.map(food=>{
          const selected=food.id===item.foodId,unavailable=row.mixed&&mixedLimit(row,food,used)===0;
          const missing=row.mixed?Object.keys(food.macros).filter(group=>!row.totals[group]).map(group=>groupLabels[group]):[];
          const suffix=missing.length?' · falta '+missing.join(' e '):unavailable?' · sem saldo na refeição':'';
          return '<option value="'+escape(food.id)+'" '+(selected?'selected ':'')+(!selected&&(selectedElsewhere.has(food.id)||unavailable)?'disabled':'')+'>'+escape(food.name+suffix)+'</option>';
        }).join('');
        const food=available.find(option=>option.id===item.foodId);
        const quantity=food&&item.portions>0?foodQuantity(row,food,item.portions):'—';
        const limit=row.mixed&&food?mixedLimit(row,food,used):row.count;
        const portionLabel=row.mixed?'Porções da tabela':'Porções';
        const action=balanceAction(plan,food,index);
        const balanceButton=row.mixed?'':'<button type="button" class="tb-food-small-btn" data-tb-food-balance aria-label="'+escape(action?.label)+'" '+(!action?'hidden ':'')+(!ready||busy||!action?'disabled':'')+'>'+escape(action?.text)+'</button>';
        const removeButton=draft.length>1?'<button type="button" class="tb-food-small-btn tb-food-remove" data-tb-food-remove="'+index+'" aria-label="Remover alimento '+(index+1)+'" '+(!ready||busy?'disabled':'')+'>Remover</button>':'';
        return '<div class="tb-food-allocation'+(!row.mixed&&draft.length>1?' tb-food-split':'')+'" data-tb-food-allocation="'+index+'">'+
          '<label><span>Alimento '+(index+1)+'</span><select data-tb-food-select aria-label="Alimento '+(index+1)+' para '+escape(row.text)+'" '+(!ready||busy?'disabled':'')+'>'+options+'</select></label>'+
          '<label class="tb-food-portion-label"><span>'+portionLabel+'</span><input data-tb-food-portions type="text" inputmode="decimal" autocomplete="off" maxlength="7" aria-label="Porções do alimento '+(index+1)+'" max="'+escape(String(limit))+'" value="'+escape(String(item.portions))+'" '+(!ready||busy?'disabled':'')+'></label>'+
          '<strong class="tb-food-quantity" data-tb-food-quantity>'+escape(quantity)+'</strong>'+balanceButton+removeButton+'</div>';
      }).join('');
      const addButton='<button type="button" class="tb-food-small-btn tb-food-add" data-tb-food-add '+(!ready||busy||!plan.canAdd?'disabled':'')+'>'+escape(plan.addLabel)+'</button>';
      const showSave=!saved.length||changed||pending;
      const retryRemoval=row.mixed&&pending&&!entry?.selections?.length&&!hasDraft;
      const saveText=busy?'Sincronizando…':pending&&(sameSaved||retryRemoval)?'Sincronizar':saved.length?'Guardar':'Guardar escolha';
      const saveButton=showSave?'<button type="button" class="'+(saved.length?'tb-food-small-btn':'tb-food-save')+'" data-tb-food-save '+(!ready||busy||(!complete&&!retryRemoval)||(!changed&&saved.length&&!pending)?'disabled':'')+'>'+saveText+'</button>':'';
      const cancelButton=changed?'<button type="button" class="tb-food-small-btn" data-tb-food-cancel>Cancelar</button>':'';
      const clearButton=row.mixed&&entry?.selections?.length?'<button type="button" class="tb-food-small-btn" data-tb-food-clear '+(busy?'disabled':'')+'>Remover todos</button>':'';
      const actions='<div class="tb-food-actions">'+addButton+saveButton+cancelButton+clearButton+'</div>';
      const distribution='<small class="tb-food-distribution" aria-live="polite" aria-atomic="true" data-tb-food-distribution data-excess="'+(plan.balance<0)+'">'+escape(distributionLabel(row,draft,available,complete,plan))+'</small>';
      const warning=invalidMixed?'A escolha anterior precisa ser ajustada para esta refeição. Os descontos foram suspensos.':status;
      if(saved.length){
        const notice=errors.get(key)||(changed?draftMessage(key,row,entry):busy?'Salvo no aparelho · Sincronizando…':pending?'Salvo no aparelho · Sincronização pendente.':'');
        return '<li class="tb-food-choice tb-food-choice-compact tb-food-choice-accordion" data-tb-food-compact="1" data-tb-food-row="'+escape(key)+'"><details data-tb-food-details="1"'+detailOpen+'>'+summary+'<div class="tb-food-editor">'+allocationMarkup+distribution+actions+(notice?'<small role="status" data-tb-food-status>'+escape(notice)+'</small>':'')+'</div></details></li>';
      }
      return '<li class="tb-food-choice tb-food-choice-accordion" data-tb-food-row="'+escape(key)+'"><details data-tb-food-details="1"'+detailOpen+'>'+summary+'<div class="tb-food-editor">'+allocationMarkup+distribution+actions+'<small role="status" data-tb-food-status>'+escape(!available.length&&ready&&!invalidMixed?'Nenhuma quantidade calculável nesta categoria. Consulte a tabela e seu treinador.':warning)+'</small></div></details></li>';
    }).join('')+favoriteMarkup(meal,mealCtx,records,visibleRows,ready);
  }
  async function docId(ctx){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(entryKey(ctx)));
    return 'food_choice_'+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  // Mesmo com source:'server', a resposta pode incluir alterações locais pendentes.
  const confirmed=snapshot=>!!snapshot&&!snapshot.metadata?.fromCache&&!snapshot.metadata?.hasPendingWrites;
  async function commit(entry){
    const id=await docId(entry);if(!canCloud(entry.studentUid))throw new Error('Sua conexão segura ainda não está pronta.');
    await window.TeamBullsForegroundWriteResilience?.awaitReady?.();
    if(!canCloud(entry.studentUid))throw new Error('Sua conta mudou. Reabra a dieta.');
    const ref=db.collection('mealCompletions').doc(id);
    const payload={recordType:TYPE,studentUid:entry.studentUid,mealId:entry.mealId,date:entry.date,dietId:entry.dietId,variantId:entry.variantId,lineKey:entry.lineKey,foodId:entry.foodId,selections:entry.selections.map(item=>({foodId:item.foodId,portions:item.portions})),mutationId:entry.mutationId,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    try{await ref.set(payload,{merge:true});return entry.date;}
    catch(error){
      // As regras preservam date/mealId. Uma escolha criada noutro dia exige
      // reconciliar o registro existente, jamais sobrescrever esses campos.
      if(!String(error?.code||'').includes('permission-denied')||!canCloud(entry.studentUid))throw error;
      const snapshot=await ref.get({source:'server'});
      if(!confirmed(snapshot)||!snapshot.exists||!canCloud(entry.studentUid))throw error;
      const existing=snapshot.data();
      if(!valid(existing,entry)||existing.pending||!/^\d{4}-\d{2}-\d{2}$/.test(existing.date))throw error;
      await ref.update({foodId:entry.foodId,selections:payload.selections,mutationId:entry.mutationId,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      return existing.date;
    }
  }
  function sync(entry){
    const key=entryKey(entry);if(inflight.has(key))return inflight.get(key);
    if(!canCloud(entry.studentUid)||!live(entry))return Promise.resolve(false);
    const row=live(entry),selected=savedAllocations(entry,entry,row,foods(row));
    if(!selected.length&&!(row.mixed&&entry.selections?.length===0))return Promise.resolve(false);
    // Migra escolhas antigas (somente foodId) para o formato de distribuição antes de sincronizar.
    const syncEntry={...entry,foodId:selected[0]?.foodId||'',selections:selected.map(item=>({foodId:item.foodId,portions:item.portions}))};
    const promise=commit(syncEntry).then(date=>{
      const confirmed={...syncEntry,date,pending:false};remote.set(key,confirmed);
      try{const applied=store(syncEntry.studentUid,key,confirmed,syncEntry.mutationId);if(applied){errors.delete(key);clearFoodFailure(syncEntry.studentUid,key);}else return true;}catch(error){errors.set(key,'Salvo na conta. Não foi possível atualizar o cache deste aparelho.');markFoodFailure(syncEntry.studentUid,key,error);}
      return true;
    },error=>{
      const current=read(entry.studentUid)[key];if(current?.mutationId===entry.mutationId){markFoodFailure(entry.studentUid,key,error);if(context()?.studentUid===entry.studentUid)errors.set(key,'Escolha guardada neste aparelho. Não foi possível sincronizar. Tente novamente.');}
      console.warn('[Team Bulls] Escolha de alimento pendente.',error?.code||error?.message);return false;
    }).finally(()=>{
      if(inflight.get(key)===promise)inflight.delete(key);
      if(context()?.studentUid===entry.studentUid)paintSyncRow(entry);
    });
    inflight.set(key,promise);paintSyncRow(entry);return promise;
  }
  function entryForSelection(ctx,selections,current){
    return{...ctx,recordType:TYPE,foodId:selections[0]?.foodId||'',selections,date:valid(current,ctx)&&/^\d{4}-\d{2}-\d{2}$/.test(current.date)?current.date:today(),mutationId:uid(),pending:true};
  }
  async function save(ctx,selectionInput){
    const row=live(ctx,{adjusted:true}),key=entryKey(ctx);if(!row||row.count===0)throw new Error('Esta porção não está mais disponível nesta refeição.');
    const available=foods(row),raw=typeof selectionInput==='string'?[{foodId:selectionInput,portions:row.mixed?1:row.count}]:selectionInput;
    const normalized=normalizedAllocations(row,raw,available);
    if(!normalized)throw new Error(row.mixed?'Escolha alimentos que caibam nas porções de todos os macros previstos nesta refeição.':'Escolha alimentos válidos desta categoria e distribua exatamente '+number(row.count)+' porções entre eles.');
    // Guardamos a distribuição relativa à prescrição para restaurar as porções
    // originais ao remover um alimento diverso.
    const selections=row.prescribedCount===undefined?normalized:resizeAllocations(normalized,row.prescribedCount);
    if(inflight.has(key)){notify('Esta escolha ainda está sincronizando.');return false;}
    const current=recordsFor(ctx.studentUid)[key];
    // Guardar antes de iniciar a rede permite fechar o app sem perder a escolha.
    const entry=entryForSelection(ctx,selections,current);
    try{store(ctx.studentUid,key,entry);}catch(storageError){
      if(storageError?.code==='storage-unavailable'){
        markFoodFailure(ctx.studentUid,key,storageError);
        throw new Error('Não foi possível ler as escolhas anteriores. Mantenha esta tela aberta e tente guardar de novo.');
      }
      // Sem espaço local: serializa a tentativa remota para impedir gravações concorrentes.
      if(!canCloud(ctx.studentUid)){markFoodFailure(ctx.studentUid,key,new Error('local storage unavailable'));errors.set(key,'Não foi possível salvar neste aparelho enquanto estiver offline.');throw new Error('O armazenamento deste aparelho está cheio e não há conexão segura para salvar na conta. Libere espaço ou conecte-se à internet e tente novamente.');}
      const task=(async()=>{
        try{
          const date=await commit(entry),confirmed={...entry,date,pending:false};
          remote.set(key,confirmed);volatile.add(key);forgetDraft(key);errors.delete(key);clearFoodFailure(ctx.studentUid,key);
          notify('✓ Escolha salva na sua conta. Este aparelho não conseguiu manter uma cópia offline.');
          return true;
        }catch(cloudError){
          markFoodFailure(ctx.studentUid,key,cloudError);errors.set(key,'Não foi possível confirmar o salvamento na conta. Tente novamente.');
          throw new Error('O aparelho está sem espaço e não foi possível confirmar o salvamento na conta. Conecte-se à internet, libere espaço e tente novamente.');
        }finally{
          if(inflight.get(key)===task)inflight.delete(key);
          paint();
        }
      })();
      inflight.set(key,task);paint();
      return await task;
    }
    forgetDraft(key);errors.delete(key);clearFoodFailure(ctx.studentUid,key);paint();
    if(!canCloud(ctx.studentUid)){notify('Escolha guardada neste aparelho. Será sincronizada ao abrir a dieta com conexão.');return true;}
    const task=sync(entry);
    // O aviso de atraso mantém uma única tentativa ativa até o retorno da conta.
    let timer;const result=await Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),10000);})]);clearTimeout(timer);
    if(context()?.studentUid===ctx.studentUid)notify(result===true?'✓ Escolha salva para todos os dias.':result===null?'Escolha guardada. A confirmação da conta está pendente.':'Escolha guardada neste aparelho. Tente sincronizar novamente.',result===false);
    return true;
  }
  async function refresh(force=false){
    const own=context();if(!own)return false;
    const key=scopeKey(own),session=typeof AUTH_STATE_REVISION==='undefined'?null:AUTH_STATE_REVISION;
    const sameSession=()=>scopeKey(context()||{})===key&&
      (session===null||typeof AUTH_STATE_REVISION!=='undefined'&&session===AUTH_STATE_REVISION);
    if(loading?.key===key&&loading.session===session){
      const active=loading.promise;
      await active.catch(()=>false);
      // A tentativa antiga não pode invalidar a leitura de outra sessão.
      if(!sameSession())return false;
      if(!force)return loaded===key;
      if(loading?.key===key&&loading.session===session&&loading.promise!==active)return loading.promise;
    }
    if(!force&&loaded===key)return true;
    const token=++epoch,current=()=>token===epoch&&sameSession();
    const promise=(async()=>{
      let verified=MODE!=='cloud'||navigator.onLine===false;
      try{
        await loadFoodOptions();
        if(!current())return false;
        if(MODE==='cloud'&&navigator.onLine!==false){
          if(typeof FOOD_OPTIONS_LOAD_ERROR!=='undefined'&&FOOD_OPTIONS_LOAD_ERROR)throw new Error('O catálogo de alimentos ainda não foi confirmado pelo servidor.');
          if(!canCloud(own.studentUid))throw new Error('A sessão segura ainda não está pronta.');
          const query=db.collection('mealCompletions').where('studentUid','==',own.studentUid).where('recordType','==',TYPE).where('dietId','==',own.dietId);
          const baseline=recordsFor(own.studentUid);
          const snapshot=await cloudGet({get:()=>query.get({source:'server'})},'escolhas de alimentos');
          if(!current()||!canCloud(own.studentUid))return false;
          // Validar todo o lote antes de alterar a cópia em memória ou no aparelho.
          const docs=snapshot?.docs;
          if(!confirmed(snapshot)||!Array.isArray(docs)||!docs.every(confirmed))throw new Error('As escolhas ainda não foram confirmadas pelo servidor.');
          // Uma importação síncrona por dieta evita analisar e gravar o histórico inteiro a cada linha.
          let records;
          try{records=read(own.studentUid,true);}catch{records=null;}
          const changed=[];
          for(const doc of docs){
            const entry=doc.data();if(!valid(entry,entry)||entry.pending||entry.studentUid!==own.studentUid||entry.dietId!==own.dietId)continue;
            const row=live(entry);if(!row)continue;
            const allocations=row.mixed?entry.selections:savedAllocations(entry,entry,row,foods(row));
            if(!Array.isArray(allocations)||(!row.mixed&&!allocations.length))continue;
            const recordKey=entryKey(entry),local=(records||baseline)[recordKey];
            // Uma confirmação preserva o mutationId. Uma leitura iniciada enquanto
            // havia pendência nunca pode substituir essa confirmação posterior.
            const previous=baseline[recordKey],latest=preferRemote(recordKey,local)?remote.get(recordKey)||local:local;
            if(previous?.pending||local?.pending||latest?.mutationId!==previous?.mutationId)continue;
            const cached={recordType:TYPE,studentUid:entry.studentUid,dietId:entry.dietId,variantId:entry.variantId,mealId:entry.mealId,lineKey:entry.lineKey,foodId:entry.foodId||allocations[0]?.foodId||'',selections:allocations.map(item=>({foodId:item.foodId,portions:item.portions})),date:entry.date,mutationId:entry.mutationId,pending:false};remote.set(recordKey,cached);
            if(records&&local?.mutationId===cached.mutationId&&local?.date===cached.date&&local?.foodId===cached.foodId&&selectionsMatch(local?.selections,cached.selections)){
              volatile.delete(recordKey);
            }else{
              if(records)records[recordKey]=cached;
              changed.push(recordKey);
            }
            clearFoodFailure(own.studentUid,recordKey);
          }
          if(changed.length){
            let saved=false;
            try{if(records){writeRecords(own.studentUid,records);saved=true;}}catch{console.warn('[Team Bulls] Cache de escolhas indisponível.');}
            for(const key of changed){if(saved)volatile.delete(key);else volatile.add(key);}
          }
          verified=true;
        }
      }catch(error){
        if(!current())return false;
        loadErrorKey=key;
        loadErrorMessage=loaded===key
          ?'Exibindo os dados já carregados. Você pode continuar escolhendo e guardar neste aparelho. Tente atualizar novamente quando a conexão melhorar.'
          :'As escolhas deste aparelho continuam visíveis. Tente novamente antes de alterar.';
        console.warn('[Team Bulls] Não foi possível confirmar escolhas de alimentos.',error?.code||error?.message);
      }
      if(!current())return false;
      if(MODE==='cloud'&&navigator.onLine!==false&&!verified){if(loaded!==key)loaded='';paintAfterRefresh(current);return false;}
      loaded=key;loadErrorKey='';loadErrorMessage='';paintAfterRefresh(current);flush().catch(()=>{});return true;
    })().finally(()=>{if(loading?.promise===promise)loading=null;});
    loading={key,session,promise};return promise;
  }
  async function flush(){
    const own=context();if(!own||!canCloud(own.studentUid))return false;
    const entries=Object.values(read(own.studentUid)).filter(entry=>entry?.pending&&entry.studentUid===own.studentUid&&entry.dietId===own.dietId&&valid(entry,entry)&&live(entry));
    // Somente eventos explícitos (abrir, reconectar ou botão) iniciam tentativas.
    await Promise.all(entries.map(entry=>sync(entry)));
    return true;
  }
  function diagnostics(){
    const uid=String(CURRENT_USER?.role==='student'?CURRENT_USER?.uid||'':'');
    if(!uid)return{available:false,pending:0,failed:0};
    let stored;
    try{stored=read(uid,true);}catch{return{available:false,pending:0,failed:0,lastError:'storage'};}
    const records=Object.entries(stored).filter(([,entry])=>entry?.studentUid===uid&&entry.recordType===TYPE);
    const pending=records.filter(([,entry])=>entry.pending===true).length;
    const state=readFoodDiagnostics(uid),failedIds=new Set(Object.keys(state.failures));
    for(const key of [...errors.keys(),...volatile]){
      try{const parsed=JSON.parse(key);if(Array.isArray(parsed)&&parsed[0]===uid)failedIds.add(foodDiagnosticId(key));}catch(error){}
    }
    const latest=Object.values(state.failures).sort((a,b)=>Number(b?.at||0)-Number(a?.at||0))[0]||{};
    return{available:true,pending,failed:failedIds.size,lastError:FOOD_SYNC_ERROR_CATEGORIES.has(latest.category)?latest.category:'',lastErrorAt:Math.max(0,Math.min(8640000000000000,Number(latest.at)||0))};
  }
  function rowContext(node){
    const own=context();if(!own)return null;
    try{const [studentUid,dietId,variantId,mealId,lineKey]=JSON.parse(node.dataset.tbFoodRow);return studentUid===own.studentUid&&dietId===own.dietId&&variantId===own.variantId?{studentUid,dietId,variantId,mealId,lineKey}:null;}catch(error){return null;}
  }
  let installed=false,paintSyncRow=paint;
  function install(){
    if(installed||typeof renderMealsList!=='function'||typeof openDietDetail!=='function')return;
    installed=true;
    const base=renderMealsList;
    renderMealsList=function(...args){const result=base.apply(this,args);const own=context();if(own&&scopeKey(own)!==loadErrorKey)refresh().catch(()=>{});return result;};
    renderMealsList.__tbFoodChoices=true;
    const open=openDietDetail;
    openDietDetail=async function(...args){
      if(typeof dietViewAllowed==='function'&&!dietViewAllowed(args[1]))return false;
      loaded='';const result=await open.apply(this,args);
      if(result!==false&&context())await refresh();
      return result;
    };
    const style=document.createElement('style');style.id='tb-food-choices-style';style.textContent='.meal-card-items .tb-food-choice{list-style:none;margin:10px 0;padding:12px;border:1px solid var(--border,#333);border-radius:10px;display:grid;gap:8px}.tb-food-choice label{display:grid;gap:5px}.tb-food-choice select{width:100%;min-height:44px;background:var(--bg,#161616);color:var(--text,#eee);border:1px solid var(--border,#555);border-radius:8px;padding:8px;font-size:16px}.tb-food-quantity{font-weight:700;font-size:20px;color:var(--accent,#d4af37)}.tb-food-choice small{font-size:12px;line-height:1.5}.tb-food-save{min-height:44px;border-radius:8px;background:var(--accent,#d4af37);color:#111;font-weight:700;border:0;padding:10px}.tb-food-save:disabled{opacity:.5;cursor:default}';document.head.appendChild(style);
    style.textContent+='.meal-card-items .tb-food-choice-compact{margin:6px 0;padding:8px 10px;gap:4px}.tb-food-summary-line{display:flex;align-items:center;gap:4px 10px;flex-wrap:wrap;min-width:0}.tb-food-choice-compact .tb-food-prescription{display:block;font-size:11px;color:var(--text-dim,#888)}.tb-food-choice-compact select{flex:1;width:auto;min-width:100px;max-width:100%}.tb-food-choice-compact .tb-food-quantity{font-size:15px;line-height:1.35;white-space:nowrap}.tb-food-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.tb-food-small-btn{min-height:44px;padding:6px 10px;background:transparent;border:1px solid var(--border,#555);border-radius:8px;color:var(--text,#eee);font:inherit;font-size:12px;cursor:pointer}.tb-food-small-btn:disabled{opacity:.5;cursor:default}.tb-food-small-btn:focus-visible{outline:2px solid var(--accent,#e11d48);outline-offset:2px}';
    style.textContent+=`\n      .meal-card-items .tb-food-choice-accordion{display:block!important;margin:6px 0!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;gap:0!important}
      .tb-food-choice-accordion details{overflow:hidden;border:1px solid var(--border,#38312d);border-radius:10px;background:var(--card,#191715)}
      .tb-food-choice-accordion summary{display:flex;min-height:58px;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;list-style:none;cursor:pointer}
      .tb-food-choice-accordion summary::marker{content:""}
      .tb-food-choice-accordion summary::-webkit-details-marker{display:none}
      .tb-food-choice-accordion details[open]>summary{background:var(--surface,#151311);border-bottom:1px solid var(--border,#38312d)}
      .tb-food-summary-copy{display:grid;min-width:0;gap:3px}
      .tb-food-summary-copy>small{overflow:hidden;color:var(--text-dim,#999);font-size:11px;line-height:1.25;text-overflow:ellipsis;white-space:nowrap}
      .tb-food-summary-copy>strong{overflow:hidden;color:var(--text,#f1eee9);font-size:14px;line-height:1.2;text-overflow:ellipsis;white-space:nowrap}
      .tb-food-summary-value{display:flex;max-width:46%;flex:0 1 auto;align-items:center;gap:7px;color:var(--accent,#d54a50);font-size:12px;font-weight:700;line-height:1.3;text-align:right;overflow-wrap:anywhere}
      .tb-food-chevron{display:inline-block;flex:0 0 auto;color:var(--text-muted,#aaa);font-size:16px;transition:transform .15s ease}
      .tb-food-choice-accordion details[open] .tb-food-chevron{transform:rotate(180deg)}
      .tb-food-choice-accordion .tb-food-editor{display:grid;gap:8px;padding:10px 11px 12px}
      .tb-food-choice-accordion .tb-food-editor>label{display:grid;gap:5px;color:var(--text-dim,#999);font-size:12px}
      .tb-food-choice-accordion .tb-food-editor select{width:100%;min-height:44px;background:var(--bg,#111);color:var(--text,#f1eee9);border:1px solid var(--border,#555);border-radius:8px;padding:8px 10px;font-size:16px}
      .tb-food-choice-accordion .tb-food-quantity{color:var(--accent,#d54a50);font-size:16px;line-height:1.3}
      .tb-food-choice-accordion .tb-food-editor>small{color:var(--text-dim,#999);font-size:12px;line-height:1.45}
      .tb-food-choice-accordion .tb-food-editor [role="status"]{color:var(--text-muted,#aaa)}
      .tb-food-choice-accordion .tb-food-save{width:100%;min-height:44px}
      .tb-food-choice-accordion .tb-food-actions{justify-content:flex-end}
      .tb-food-favorite{display:grid;gap:6px;padding:9px;border:1px solid var(--border);border-radius:8px}
      .tb-food-favorite strong{font-size:14px;overflow-wrap:anywhere}
      .tb-food-favorite small{color:var(--text-dim)}
      @media(max-width:380px){.tb-food-choice-accordion summary{gap:7px;padding-inline:9px}.tb-food-summary-value{max-width:48%;font-size:11px}}
    `;
    style.textContent+='.tb-food-allocation{display:grid;grid-template-columns:minmax(0,1fr) minmax(78px,.36fr);align-items:end;gap:8px;padding:8px;border:1px solid var(--border,#38312d);border-radius:8px;background:var(--surface,#151311)}.tb-food-allocation label{display:grid;min-width:0;gap:5px;color:var(--text-dim,#999);font-size:11px}.tb-food-allocation select,.tb-food-allocation input{width:100%;min-width:0;min-height:42px;background:var(--bg,#111);color:var(--text,#f1eee9);border:1px solid var(--border,#555);border-radius:7px;padding:7px 8px;font:inherit;font-size:15px}.tb-food-allocation .tb-food-quantity{grid-column:1;font-size:15px}.tb-food-allocation .tb-food-remove{grid-column:2;justify-self:end}.tb-food-distribution{color:var(--text-dim,#999)}.tb-food-add{margin-right:auto}.tb-food-add:disabled{opacity:.5;cursor:default}@media(max-width:380px){.tb-food-allocation{grid-template-columns:minmax(0,1fr) 82px;gap:6px;padding:7px}.tb-food-allocation select,.tb-food-allocation input{font-size:14px}}';
    // A tall meal can cover multiple screens. Skipping its paint in WebKit can
    // leave an empty card with no interactive controls after a picker closes.
    style.textContent+='#diet-meals-list .meal-card{content-visibility:visible!important;contain:none!important;contain-intrinsic-size:none!important}#diet-meals-list .tb-food-allocation :is(select,input){font-size:16px}';
    style.textContent+=`
      #diet-meals-list .tb-food-choice-accordion .tb-food-editor{grid-template-columns:minmax(0,1fr)}
      #diet-meals-list .tb-food-allocation :is(select,input){min-height:44px;box-sizing:border-box}
      #diet-meals-list .tb-food-allocation .tb-food-quantity{white-space:normal;overflow-wrap:anywhere}
      #diet-meals-list :is(.tb-food-summary-value,.tb-food-quantity){color:var(--tb-light-brand-on-panel,#ff9190)}
      #diet-meals-list .tb-food-choice-accordion :is(.tb-food-distribution,[role="status"]){color:var(--text-dim,#c9c5c0)}
      #diet-meals-list .tb-food-choice-accordion .tb-food-distribution{font-size:13px;font-weight:600;color:var(--text,#eee);overflow-wrap:anywhere}
      #diet-meals-list .tb-food-choice-accordion .tb-food-distribution[data-excess="true"]{border-left:3px solid var(--tb-light-brand-on-panel,#ff9190);padding-left:8px}
      #diet-meals-list .tb-food-split .tb-food-quantity{grid-column:1/-1}
      #diet-meals-list .tb-food-split .tb-food-remove{grid-row:3}
      #diet-meals-list [data-tb-food-balance]{grid-column:1/-1;justify-self:start;color:var(--text,#eee);font-weight:600;border-color:var(--tb-light-brand-on-panel,#ff9190)}
      #diet-meals-list .tb-food-split [data-tb-food-balance]{grid-column:1}
      #diet-meals-list [data-tb-food-balance][hidden]{display:none}
      #diet-meals-list .tb-food-small-btn{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
      #diet-meals-list [data-tb-food-save]{min-height:44px;background:#a51e20;color:#fff;font-weight:700;border:1px solid #d55655;font-size:14px}
      #diet-meals-list [data-tb-food-save]:disabled{background:var(--surface,#221f1c);color:var(--text-dim,#bfb9b2);opacity:1;border-color:var(--border,#51453a)}
      #diet-meals-list .tb-food-choice-accordion :is(button,input,select,summary):focus-visible{outline:2px solid var(--text,#eee);outline-offset:-2px}
    `;
    const selectionForDraft=(ctx,row)=>{
      const key=entryKey(ctx),available=foods(row),entry=recordsFor(ctx.studentUid)[key],saved=savedAllocations(entry,ctx,row,available);
      return{key,available,entry,saved,values:draftFor(key,row,saved)};
    };
    const updateDraftUi=(node,ctx,row)=>{
      const card=node.closest?.('.meal-card');if(card)card.__tbFoodChanged=true;
      const state=selectionForDraft(ctx,row),complete=distributionComplete(row,state.values,state.available),changed=drafts.has(state.key)&&!selectionsMatch(state.values,state.saved),same=state.saved.length&&!changed;
      const busy=inflight.has(state.key),pending=!!(state.entry?.pending&&(row.mixed||state.saved.length)),ready=loaded===scopeKey(ctx);
      const retryRemoval=row.mixed&&pending&&!state.entry?.selections?.length&&!drafts.has(state.key);
      const plan=portionPlan(row,state.values);
      const allocations=Array.from(node.querySelectorAll?.('[data-tb-food-allocation]')||[]);
      if(allocations.length){
        allocations.forEach((allocation,index)=>{
          const item=state.values[index],food=item&&state.available.find(option=>option.id===item.foodId),quantity=allocation.querySelector('[data-tb-food-quantity]');
          if(quantity)quantity.textContent=food&&item.portions>0?foodQuantity(row,food,item.portions):'—';
          const use=allocation.querySelector('[data-tb-food-balance]');
          if(use){
            const action=balanceAction(plan,food,index);
            use.hidden=!action;use.disabled=!action||busy||!ready;
            use.textContent=action?.text||'';use.setAttribute('aria-label',action?.label||'');
          }
          const select=allocation.querySelector('[data-tb-food-select]'),input=allocation.querySelector('[data-tb-food-portions]');
          if(select&&item){
            if(select.value!==item.foodId)select.value=item.foodId||'';
            const other=state.values.filter((_,position)=>position!==index),used=row.mixed?mixedUsed(other,state.available):null;
            select.disabled=!ready||busy;
            const selected=new Set(other.map(value=>value.foodId).filter(Boolean));
            const byId=row.mixed?new Map(state.available.map(food=>[food.id,food])):null;
            for(const option of select.options||[]){
              const candidate=byId?.get(option.value);
              const disabled=!!(!ready||busy||option.value&&option.value!==item.foodId&&(selected.has(option.value)||row.mixed&&(!candidate||mixedLimit(row,candidate,used)===0)));
              if(option.disabled!==disabled)option.disabled=disabled;
            }
          }
          if(input){const nextPortions=String(item?.portions??'');if(input!==document.activeElement&&roundPortions(input.value)!==item?.portions)input.value=nextPortions;input.disabled=!ready||busy;if(food&&row.mixed)input.max=String(mixedLimit(row,food,mixedUsed(state.values.filter((_,position)=>position!==index),state.available)));}
        });
      }else{
        const first=state.values[0],food=first&&state.available.find(option=>option.id===first.foodId),quantity=node.querySelector('[data-tb-food-quantity]');
        if(quantity)quantity.textContent=food?foodQuantity(row,food,first.portions):'—';
      }
      const distribution=node.querySelector('[data-tb-food-distribution]');
      if(distribution){
        distribution.textContent=distributionLabel(row,state.values,state.available,complete,plan);
        distribution.setAttribute?.('data-excess',String(plan.balance<0));
      }
      const displayValues=changed?state.values:state.saved,displayFoods=displayValues.map(item=>{const food=state.available.find(option=>option.id===item.foodId);return food?{...item,food,quantity:foodQuantity(row,food,item.portions)}:null;}).filter(Boolean);
      const summaryName=node.querySelector('.tb-food-summary-copy>strong'),summaryAmount=node.querySelector('.tb-food-summary-value>span'),summaryText=node.querySelector('.tb-food-summary-copy>small');
      if(summaryText)summaryText.textContent=row.prescribedCount===undefined?row.text:row.text+' · restam '+number(row.count);
      if(summaryName)summaryName.textContent=displayFoods.length?displayFoods.map(item=>item.food.name).join(' + '):ready?(row.mixed?'Escolher alimento da tabela':'Escolher alimento'):'Carregando opções…';
      if(summaryAmount)summaryAmount.textContent=displayFoods.length?displayFoods.map(item=>item.quantity).join(' + '):row.mixed?'':number(row.count)+' '+(row.count===1?'porção':'porções');
      const actions=node.querySelector('.tb-food-actions'),addButton=node.querySelector('[data-tb-food-add]'),clearButton=node.querySelector('[data-tb-food-clear]');
      if(addButton){addButton.disabled=!ready||busy||!plan.canAdd;addButton.textContent=plan.addLabel;}
      let button=node.querySelector('[data-tb-food-save]'),cancel=node.querySelector('[data-tb-food-cancel]');
      const showSave=!state.saved.length||changed||pending,showCancel=changed;
      if(showSave&&!button&&actions){button=document.createElement('button');button.type='button';button.dataset.tbFoodSave='';actions.insertBefore(button,cancel||clearButton||null);}
      if(!showSave&&button){button.remove?.();button=null;}
      if(showCancel&&!cancel&&actions){cancel=document.createElement('button');cancel.type='button';cancel.dataset.tbFoodCancel='';cancel.className='tb-food-small-btn';cancel.textContent='Cancelar';actions.insertBefore(cancel,clearButton||null);}
      if(!showCancel&&cancel){cancel.remove?.();cancel=null;}
      if(button){button.className=state.saved.length?'tb-food-small-btn':'tb-food-save';button.disabled=(!complete&&!retryRemoval)||busy||!ready||!!(state.saved.length&&same&&!pending);button.textContent=busy?'Sincronizando…':pending&&(same||retryRemoval)?'Sincronizar':state.saved.length?'Guardar':'Guardar escolha';}
      if(clearButton)clearButton.disabled=busy;
      let status=node.querySelector('[data-tb-food-status]'),message=errors.get(state.key)||(changed?draftMessage(state.key,row,state.entry):busy?'Salvo no aparelho · Sincronizando…':pending?'Salvo no aparelho · Sincronização pendente.':'');
      if(!message&&!ready)message='Carregando tabela e escolhas…';
      if(message&&!status&&actions){status=document.createElement('small');status.dataset.tbFoodStatus='';status.setAttribute('role','status');actions.after(status);}
      if(status){status.textContent=message;if(!message)status.remove?.();}
    };
    // Cloud acknowledgements must not recreate a picker open on another line.
    paintSyncRow=entry=>{
      if(!document.querySelectorAll){paint();return;}
      if(context()?.variantId!==entry.variantId)return;
      const key=entryKey(entry);
      const node=Array.from(document.querySelectorAll('#diet-meals-list [data-tb-food-row]')).find(el=>el.dataset.tbFoodRow===key);
      const row=node&&live(entry,{adjusted:true});
      if(!row||row.count===0)return;
      updateDraftUi(node,entry,row);
      for(const remove of node.querySelectorAll('[data-tb-food-remove]'))remove.disabled=inflight.has(key);
    };
    const controlIndex=control=>{
      const allocation=control.closest?.('[data-tb-food-allocation]');
      const value=allocation?.dataset?.tbFoodAllocation??control.dataset?.tbFoodAllocation??0;
      const index=Number(value);return Number.isInteger(index)&&index>=0?index:0;
    };
    const addAllocation=(ctx,node)=>{
      const row=live(ctx,{adjusted:true});if(!row||row.count===0)return;
      const state=selectionForDraft(ctx,row),values=state.values.map(item=>({...item}));
      const plan=portionPlan(row,values);
      if(!plan.canAdd||inflight.has(state.key)||loaded!==scopeKey(ctx))return;
      if(row.mixed)values.push({foodId:'',portions:1});
      else if(plan.balance>0)values.push({foodId:'',portions:plan.balance/1000});
      else{
        const target=values[plan.split],available=portionUnits(target.portions);
        target.portions=Math.ceil(available/2)/1000;
        values.push({foodId:'',portions:Math.floor(available/2)/1000});
      }
      rememberDraft(state,row,values);paint();
      const fresh=Array.from(document.querySelectorAll?.('[data-tb-food-row]')||[]).find(item=>item.dataset.tbFoodRow===node.dataset.tbFoodRow);
      const selects=Array.from(fresh?.querySelectorAll?.('[data-tb-food-select]')||[]);selects[selects.length-1]?.focus({preventScroll:true});
    };
    const removeAllocation=(ctx,node,index)=>{
      const row=live(ctx,{adjusted:true});if(!row||row.count===0)return;
      const state=selectionForDraft(ctx,row),values=state.values.map(item=>({...item}));
      if(loaded!==scopeKey(ctx)||inflight.has(state.key)||values.length<=1||!Number.isInteger(index)||index<0||index>=values.length)return;
      values.splice(index,1);
      rememberDraft(state,row,values);paint();
      const fresh=Array.from(document.querySelectorAll?.('[data-tb-food-row]')||[]).find(item=>item.dataset.tbFoodRow===node.dataset.tbFoodRow);
      fresh?.querySelector('[data-tb-food-select]')?.focus({preventScroll:true});
    };
    const useBalance=(ctx,node,button,keyboard)=>{
      const row=live(ctx,{adjusted:true});
      if(!row||row.mixed||row.count===0||loaded!==scopeKey(ctx)||button.isConnected===false)return;
      const allocation=button.closest('[data-tb-food-allocation]');
      if(!allocation)return;
      const state=selectionForDraft(ctx,row),index=Number(allocation.dataset.tbFoodAllocation),target=state.values[index];
      if(inflight.has(state.key)||!target||!state.available.some(food=>food.id===target.foodId))return;
      const plan=portionPlan(row,state.values);
      if(!(plan.balance>0))return;
      target.portions=(portionUnits(target.portions)+plan.balance)/1000;
      rememberDraft(state,row,state.values);
      // O Safari pode manter o foco no campo numérico ao tocar no botão.
      const input=allocation.querySelector('[data-tb-food-portions]');
      if(input)input.value=number(target.portions);
      updateDraftUi(node,ctx,row);
      if(keyboard)input?.focus({preventScroll:true});
    };
    const selectFood=event=>{
      const control=event.target.closest?.('[data-tb-food-select]'),node=control?.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
      const row=live(ctx,{adjusted:true});if(!row||row.count===0)return;
      const state=selectionForDraft(ctx,row),values=state.values.map(item=>({...item})),index=controlIndex(control);
      if(index>=values.length||inflight.has(state.key))return;
      const foodId=String(control.value||'');
      if(foodId&&(!state.available.some(food=>food.id===foodId)||values.some((item,position)=>position!==index&&item.foodId===foodId))){control.value=values[index].foodId||'';notify('A lista desta porção mudou. Confira a categoria e tente novamente.',true);return;}
      if(row.mixed&&foodId){
        const food=state.available.find(option=>option.id===foodId),other=values.filter((_,position)=>position!==index);
        const limit=food&&!other.some(item=>item.foodId===foodId)?mixedLimit(row,food,mixedUsed(other,state.available)):0;
        if(!limit){control.value=values[index].foodId;notify('Este alimento não cabe nos macros previstos nesta refeição.',true);return;}
        values[index].portions=Math.min(values[index].portions||1,limit);
      }
      if(values[index].foodId===foodId&&drafts.has(state.key))return;
      values[index].foodId=foodId;rememberDraft(state,row,values);updateDraftUi(node,ctx,row);
    };
    const onFoodEdit=event=>{
      if(event.target.closest?.('[data-tb-food-select]'))return selectFood(event);
      const input=event.target.closest?.('[data-tb-food-portions]'),node=input?.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
      const row=live(ctx,{adjusted:true});if(!row||row.count===0)return;
      const state=selectionForDraft(ctx,row),values=state.values.map(item=>({...item})),index=controlIndex(input);
      if(index>=values.length||inflight.has(state.key))return;
      const portions=roundPortions(input.value);
      if(values[index].portions===portions&&event.type==='change')return;
      values[index].portions=portions;rememberDraft(state,row,values);updateDraftUi(node,ctx,row);
    };
    document.addEventListener('change',onFoodEdit);
    document.addEventListener('input',onFoodEdit);
    document.addEventListener('click',event=>{
      const favorite=event.target.closest?.('[data-tb-food-favorite]');
      if(favorite){
        if(!favorite.disabled){event.preventDefault();changeFavorite(favorite);}
        return;
      }
      const add=event.target.closest?.('[data-tb-food-add]');
      if(add){
        if(add.disabled)return;
        const node=add.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
        event.preventDefault();addAllocation(ctx,node);return;
      }
      const use=event.target.closest?.('[data-tb-food-balance]');
      if(use){
        if(use.disabled||use.hidden)return;
        const node=use.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
        event.preventDefault();useBalance(ctx,node,use,event.detail===0);return;
      }
      const remove=event.target.closest?.('[data-tb-food-remove]');
      if(remove){
        if(remove.disabled)return;
        const node=remove.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
        event.preventDefault();removeAllocation(ctx,node,Number(remove.dataset.tbFoodRemove));return;
      }
      const cancel=event.target.closest?.('[data-tb-food-cancel]');
      if(cancel){
        if(cancel.disabled)return;
        const node=cancel.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
        const key=entryKey(ctx);event.preventDefault();forgetDraft(key);errors.delete(key);paint();
        const fresh=Array.from(document.querySelectorAll?.('[data-tb-food-row]')||[]).find(item=>item.dataset.tbFoodRow===key);
        fresh?.querySelector('[data-tb-food-select]')?.focus({preventScroll:true});return;
      }
      const clear=event.target.closest?.('[data-tb-food-clear]');
      if(clear&&!clear.disabled){
        const node=clear.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(ctx?.lineKey!==MIXED_LINE)return;
        event.preventDefault();save(ctx,[]).catch(error=>notify(error.message,true));return;
      }
      const button=event.target.closest?.('[data-tb-food-save]');if(!button||button.disabled)return;
      const node=button.closest('[data-tb-food-row]'),ctx=node&&rowContext(node);if(!ctx)return;
      const row=live(ctx,{adjusted:true});if(!row||row.count===0)return;
      const state=selectionForDraft(ctx,row),values=drafts.has(state.key)?state.values:state.saved.map(item=>({foodId:item.foodId,portions:item.portions}));
      event.preventDefault();save(ctx,values).catch(error=>{errors.set(state.key,error.message);paint();notify(error.message,true);});
    });
    document.addEventListener('toggle',event=>{
      const details=event.target.closest?.('details[data-tb-food-details],details[data-tb-food-favorite-list]');if(!details)return;
      const node=details.closest('[data-tb-food-row],[data-tb-food-favorites]'),key=node?.dataset.tbFoodRow||node?.dataset.tbFoodFavorites;if(!key)return;
      if(details.open)expandedRows.add(key);else expandedRows.delete(key);interactedRows.add(key);
    },true);
    document.addEventListener('focusout',()=>{
      const pending=deferredRefresh;
      if(!pending)return;
      // O clique em Guardar ou Cancelar deve concluir antes do redesenho.
      setTimeout(()=>{
        if(pending!==deferredRefresh||editingPortion())return;
        deferredRefresh=null;
        if(pending())paint();
      },180);
    });
    window.addEventListener('online',()=>{if(context())refresh(true).catch(()=>{});});
    window.addEventListener('storage',event=>{const uid=context()?.studentUid;if(uid&&(event.key===PREFIX+uid||event.key===FAVORITES_PREFIX+uid))paint();});
    paint();
  }
  function status(){const own=context();if(!own)return{active:false,loadError:'',offline:false,loaded:false};const key=scopeKey(own);return{active:true,loadError:loadErrorKey===key?loadErrorMessage:'',offline:MODE==='cloud'&&navigator.onLine===false,loaded:loaded===key};}
  window.TeamBullsStudentFoodChoices=Object.freeze({version:VERSION,parse,rows,scale,foods,items,save,refresh,flush,diagnostics,status,
    syncItems:()=>{const owner=String(CURRENT_USER?.role==='student'?CURRENT_USER.uid:'');return owner?Object.entries(recordsFor(owner)).filter(([,entry])=>entry.studentUid===owner).map(([id,entry])=>({id,type:'food',label:'Escolha de alimento',date:entry.date,dietId:entry.dietId,variantId:entry.variantId,status:entry.pending?'pending':'confirmed'})):[];},
    retry:async id=>{const owner=String(CURRENT_USER?.role==='student'?CURRENT_USER.uid:'');if(!owner)return false;const entry=read(owner)[String(id)];return entry?.studentUid===owner&&entry.pending&&valid(entry,entry)?sync(entry):false;}});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
  window.addEventListener('team-bulls-runtime-ready',install);
})();
