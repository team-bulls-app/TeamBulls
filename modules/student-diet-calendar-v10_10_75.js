/* Calendário do aluno, calculado a partir das refeições marcadas. */
'use strict';
(()=>{
  const panel=document.getElementById('student-diet-calendar');
  const body=panel?.querySelector('[data-diet-calendar-body]');
  const screen=document.getElementById('screen-diet-detail');
  if(!body||!screen)return;

  const monthName=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'});
  const labels={complete:'Todas concluídas',partial:'Parcial',empty:'Sem marcações',unknown:'Sem divisão definida',future:'Data futura',outside:'Antes do início da dieta',unavailable:'Histórico indisponível'};
  let view=null;

  function scope(){
    if(!screen.classList.contains('active')||DIET_CONTEXT.trainer||CURRENT_USER?.role==='trainer')return null;
    const plan=currentDiet();
    const owner=String(CURRENT_USER?.uid||'');
    if(!plan?.id||(MODE==='cloud'&&(!owner||CURRENT_USER?.role!=='student'||DIET_CONTEXT.targetUid!==owner)))return null;
    return {key:JSON.stringify([MODE,owner,plan.id]),owner,plan,cloud:MODE==='cloud'};
  }
  function iso(year,month,day){
    return [year,String(month+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  }
  const variantsOf=plan=>plan.variants?.length?plan.variants:[plan];
  const mealsOf=plan=>variantsOf(plan).flatMap(variant=>variant.meals||[]);
  function idsByDate(entries){
    const byDate=new Map();
    for(const {date,id} of entries){
      if(!date||!id)continue;
      if(!byDate.has(date))byDate.set(date,new Set());
      byDate.get(date).add(String(id));
    }
    return byDate;
  }
  function classify(plan,date,marks,confirmed){
    const variants=variantsOf(plan);
    const matching=variants.filter(variant=>marks.size&&[...marks].every(id=>(variant.meals||[]).some(meal=>String(meal.id)===id)));
    const variant=matching.length===1?matching[0]:dietVariantForDate(plan,date)||(variants[0]===plan?plan:null);
    const meals=[...new Map((variant?.meals||[]).map(meal=>[String(meal.id),meal])).values()];
    const count=meals.length?meals.filter(meal=>marks.has(String(meal.id))).length:marks.size;
    if(date>today())return {kind:'future',count:0,meals:[]};
    if(!count&&plan.startDate&&date<plan.startDate)return {kind:'outside',count,meals:[]};
    if(!confirmed&&!count)return {kind:'unavailable',count,meals:[]};
    if(!meals.length)return {kind:count?'partial':'unknown',count,meals};
    return {kind:count===meals.length?'complete':count?'partial':'empty',count,meals};
  }
  function installStyles(){
    if(document.getElementById('tb-diet-calendar-style'))return;
    const style=document.createElement('style');
    style.id='tb-diet-calendar-style';
    style.textContent=`
    .student-diet-calendar { margin-block: 18px; padding: 12px; border: 1px solid var(--border-l); border-radius: 12px; background: var(--surface); }
    .student-diet-calendar > summary { min-height: 44px; padding-block: 10px; font-weight: 700; cursor: pointer; }
    .diet-cal-nav { display: grid; grid-template-columns: 44px minmax(0,1fr) 44px; align-items: center; text-align: center; margin-bottom: 10px; }
    .diet-cal-nav strong { text-transform: capitalize; }
    .diet-cal-nav button, .diet-cal-grid button { border: 1px solid var(--border-l); border-radius: 7px; background: var(--card,var(--surface)); color: var(--text); font: inherit; }
    .diet-cal-nav button { min-height: 44px; font-size: 21px; }
    .diet-cal-nav button:disabled { opacity: .4; }
    .diet-cal-grid { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); gap: 3px; text-align: center; }
    .diet-cal-grid > span { font-size: .75rem; color: var(--text-dim); }
    .diet-cal-grid button { min-height: 38px; padding-inline: 0; }
    .diet-cal-grid button[aria-pressed="true"] { outline: 2px solid var(--accent); outline-offset: -2px; font-weight: 800; }
    .diet-cal-grid [data-status="complete"], .diet-cal-legend [data-status="complete"] { color: #e3fff1; background: #22684c; }
    .diet-cal-grid [data-status="partial"], .diet-cal-legend [data-status="partial"] { color: #fff4d9; background: #80551d; }
    .diet-cal-grid :is([data-status="future"],[data-status="outside"]) { color: var(--text-dim); }
    .diet-cal-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; margin-block: 10px; font-size: .75rem; }
    .diet-cal-legend span[data-status] { padding: 3px 6px; border-radius: 6px; }
    .diet-cal-detail { display: grid; gap: 4px; padding: 10px; border-radius: 8px; background: var(--card,var(--surface)); }
    .diet-cal-detail span { color: var(--text-dim); }
    `;
    document.head.append(style);
  }
  function bodyMarkup(s,v){
    const {year,month,selected}=v,days=new Date(year,month+1,0).getDate(),start=new Date(year,month,1).getDay();
    const mealIds=new Set(mealsOf(s.plan).map(meal=>String(meal.id)));
    let complete=0,partial=0,selectedResult=null;
    const cells=Array.from({length:days},(_,i)=>{
      const date=iso(year,month,i+1);
      const marks=new Set([...(v.records?.get(date)||[])].filter(id=>mealIds.has(id)));
      let confirmed=v.records!==null;
      if(s.cloud&&date===today()&&MEAL_CTX.canToggleDone&&MEAL_CTX.targetUid===s.owner&&!MEAL_COMPLETIONS_TODAY.unconfirmed){
        marks.clear();
        for(const id of MEAL_COMPLETIONS_TODAY)if(mealIds.has(String(id)))marks.add(String(id));
        confirmed=true;
      }
      const result=classify(s.plan,date,marks,confirmed);
      if(result.kind==='complete')complete++;
      if(result.kind==='partial')partial++;
      if(date===selected)selectedResult=result;
      return '<button type="button" data-diet-day="'+date+'" data-status="'+result.kind+'" aria-pressed="'+(date===selected)+'" aria-label="'+esc(fmt(date)+' · '+labels[result.kind])+'">'+(i+1)+'</button>';
    }).join('');
    const heading=monthName.format(new Date(year,month,1));
    const next=currentMonthKey()===iso(year,month,1).slice(0,7)?' disabled':'';
    const details=selectedResult
      ?'<strong>'+esc(fmt(selected))+' · '+labels[selectedResult.kind]+'</strong>'+
        (selectedResult.count?'<span>'+selectedResult.count+(selectedResult.meals.length?' de '+selectedResult.meals.length:'')+' '+(selectedResult.count===1?'refeição marcada':'refeições marcadas')+'</span>':'')
      :'<span>Toque em um dia para conferir as marcações.</span>';
    return '<div class="diet-cal-nav"><button type="button" data-diet-shift="-1" aria-label="Mês anterior">‹</button><strong>'+esc(heading)+'</strong><button type="button" data-diet-shift="1" aria-label="Próximo mês"'+next+'>›</button></div>'+
      '<div class="diet-cal-grid">'+['D','S','T','Q','Q','S','S'].map(day=>'<span aria-hidden="true">'+day+'</span>').join('')+'<span aria-hidden="true" style="grid-column:span '+start+'"'+(start?'':' hidden')+'></span>'+cells+'</div>'+
      '<p class="diet-cal-legend"><span data-status="complete">'+complete+' completos</span><span data-status="partial">'+partial+' parciais</span><span>Sem cor: sem marcação ou fora do plano</span></p>'+
      '<div class="diet-cal-detail" aria-live="polite">'+details+'</div>'+
      (v.loading?'<p role="status">Carregando marcações…</p>':v.failed?'<p role="status">O histórico deste mês está indisponível. <button type="button" data-diet-retry>Tentar novamente</button></p>':'');
  }
  const currentMonthKey=()=>today().slice(0,7);
  function render(focusDate=''){
    const s=scope();
    if(!s||!view||s.key!==view.key||!panel.open)return;
    body.innerHTML=bodyMarkup(s,view);
    if(focusDate)body.querySelector('[data-diet-day="'+focusDate+'"]')?.focus({preventScroll:true});
  }
  async function load(s,v){
    const start=iso(v.year,v.month,1),end=iso(v.year,v.month,new Date(v.year,v.month+1,0).getDate());
    const request=++v.request;
    if(s.cloud&&navigator.onLine===false){
      v.loading=false;v.failed=true;render();return;
    }
    v.loading=true;v.failed=false;render();
    try{
      let records;
      if(s.cloud){
        const query=db.collection('mealCompletions').where('studentUid','==',s.owner).where('date','>=',start).where('date','<=',end);
        const snapshot=await cloudGet({get:()=>query.get({source:'server'})},'calendário da dieta');
        records=snapshot.docs.map(doc=>doc.data()).filter(row=>row.studentUid===s.owner&&row.recordType!=='food_choice').map(row=>({date:row.date,id:row.mealId}));
      }else{
        records=mealsOf(s.plan).flatMap(meal=>(meal.doneDates||[]).map(date=>({date,id:meal.id})));
      }
      if(view===v&&v.request===request&&scope()?.key===v.key)v.records=idsByDate(records.filter(row=>row.date>=start&&row.date<=end));
    }catch(error){
      if(view===v&&v.request===request)v.failed=true;
    }finally{
      if(view===v&&v.request===request){v.loading=false;render();}
    }
  }
  function sync(){
    const s=scope();
    if(!s||view&&view.key!==s.key){
      view=null;panel.open=false;body.replaceChildren();
    }
    if(!s||!panel.open)return;
    installStyles();
    if(view){render();return;}
    const [year,month]=currentMonthKey().split('-').map(Number);
    view={key:s.key,year,month:month-1,selected:today(),request:0,records:null,loading:false,failed:false};
    void load(s,view);
  }
  panel.addEventListener('toggle',sync);
  body.addEventListener('click',event=>{
    const s=scope();
    if(!s||view?.key!==s.key)return;
    const day=event.target.closest('[data-diet-day]'),shift=event.target.closest('[data-diet-shift]');
    if(day){view.selected=day.dataset.dietDay;render(view.selected);return;}
    if(shift){
      const date=new Date(view.year,view.month+Number(shift.dataset.dietShift),1);
      if(iso(date.getFullYear(),date.getMonth(),1).slice(0,7)>currentMonthKey())return;
      Object.assign(view,{year:date.getFullYear(),month:date.getMonth(),selected:'',records:null});
    }
    if(shift||event.target.closest('[data-diet-retry]'))void load(s,view);
  });
  new MutationObserver(sync).observe(screen,{attributes:true,attributeFilter:['class']});
  window.addEventListener('team-bulls-runtime-state',sync);
  window.addEventListener('online',()=>{
    const s=scope();
    if(s&&panel.open&&view?.key===s.key&&view.failed)void load(s,view);
  });
  window.addEventListener('team-bulls-meal-completion-changed',()=>{
    const s=scope();
    if(!s||!panel.open||view?.key!==s.key)return;
    if(!s.cloud)void load(s,view);else render();
  });
})();
