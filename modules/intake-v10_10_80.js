/* Ficha inicial privada, isolada dos relatórios periódicos. */
(()=>{
  'use strict';
  if(window.TeamBullsIntake)return;
  const source='./modules/intake-form-v10_10_80.js?v=10.10.80-intake1';
  let loading=null,view=null;
  function loadUI(){
    if(window.TeamBullsAnamnese)return Promise.resolve(window.TeamBullsAnamnese);
    if(loading)return loading;
    loading=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=source;
      const finish=()=>{
        clearTimeout(timer);
        script.onload=null;script.onerror=null;
        if(window.TeamBullsAnamnese)resolve(window.TeamBullsAnamnese);
        else{script.remove();reject(Error('intake-unavailable'));}
      };
      const timer=setTimeout(finish,12000);
      script.onload=script.onerror=finish;
      document.head.appendChild(script);
    }).finally(()=>{loading=null;});
    return loading;
  }
  function identity(){
    if(typeof MODE==='undefined'||MODE!=='cloud'||typeof CURRENT_USER==='undefined'||
      typeof auth==='undefined'||!auth?.currentUser?.uid||auth.currentUser.uid!==CURRENT_USER?.uid||!db)return null;
    const user=CURRENT_USER;
    const isTrainer=user.role==='trainer',student=isTrainer?VIEW_STUDENT:user;
    if(!student?.uid||(!isTrainer&&(student.role!=='student'||student.status!=='active')))return null;
    const trainerId=isTrainer?user.uid:student.trainerId;
    if(!trainerId||student.uid===trainerId)return null;
    // A ficha resumida do treinador pode conter apenas o UID do aluno.
    // O vínculo é obrigatório no servidor em cada leitura, inclusive de anexos.
    const listed=isTrainer?window.TeamBullsStudentAdministration?.getStudent?.(student.uid):null;
    if((student.trainerId&&student.trainerId!==trainerId)||(listed?.trainerId&&listed.trainerId!==trainerId))return null;
    return {studentId:student.uid,trainerId,version:1,isTrainer,actor:user.uid,session:AUTH_STATE_REVISION};
  }
  function same(who){
    const now=identity();
    return !!now&&Object.keys(now).every(key=>now[key]===who[key]);
  }
  const fieldsMatch=(who,row)=>row?.version===1&&row.studentId===who.studentId&&row.trainerId===who.trainerId;
  const fail=()=>{throw Error('intake-session');};
  function services(who){
    const doc=db.collection('users').doc(who.studentId).collection('intakeV1').doc(who.trainerId);
    const photo=i=>doc.collection('references').doc(String(i+1));
    const guard=(row,current)=>{
      if(!same(who)||!fieldsMatch(who,row)||!current())fail();
    };
    async function server(ref,row,current){
      guard(row,current);
      const snap=await withTimeout(ref.get({source:'server'}),12000,'conferir anamnese');
      guard(row,current);
      if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)throw Error('intake-unconfirmed');
      return snap.exists?snap.data():null;
    }
    async function load(row,current){
      const data=await server(doc,row,current);
      if(data===null)return null;
      guard(data,current);
      if(!data.receivedAt||!window.TeamBullsAnamnese.validRecord(data))throw Error('invalid');
      return data;
    }
    async function readImage(row,index,current){
      if(!Number.isInteger(index)||index<0||index>=row.fileCount||index>=5)fail();
      const file=await server(photo(index),row,current);
      if(file?.submissionId!==row.submissionId||typeof file.image!=='string'||file.image.length>500000)throw Error('intake-media');
      return file.image;
    }
    async function readFile(row,index,current){
      const image=await readImage(row,index,current);
      guard(row,current);
      const blob=dataUrlToBlob(image);
      if(!blob?.size)throw Error('intake-media');
      return blob;
    }
    let sending=false;
    async function submit(row,current){
      guard(row,current);
      if(who.isTrainer||sending||!window.TeamBullsAnamnese.validRecord(row)||row.files?.length!==row.fileCount||
         row.files.some(f=>!(f instanceof Blob)||f.size>5*1024*1024||!f.size))fail();
      sending=true;
      try{
        const {studentId,trainerId,submissionId,version,fileCount}=row;
        const form={studentId,trainerId,submissionId,version,fileCount,answers:[...row.answers]};
        const matches=data=>data?.submissionId===submissionId&&data.fileCount===fileCount&&
          data.answers.length===form.answers.length&&data.answers.every((a,i)=>a===form.answers[i]);
        const existing=await load(row,current);
        if(existing&&!matches(existing))throw Error('intake-conflict');
        const images=[];
        for(const file of row.files){
          guard(row,current);
          const image=await withTimeout(compressImageFile(file,1200,.78,500000),30000,'preparar referência');
          guard(row,current);
          if(!image.startsWith('data:image/jpeg;base64,')||image.length>500000)throw Error('intake-media');
          images.push(image);
        }
        if(!existing){
          guard(row,current);
          const batch=db.batch();
          batch.set(doc,{...form,receivedAt:firebase.firestore.FieldValue.serverTimestamp()});
          images.forEach((image,index)=>batch.set(photo(index),{submissionId,image}));
          guard(row,current);
          // Se a resposta se perder, confira a cópia do servidor antes de remover o rascunho.
          try{await withTimeout(batch.commit(),30000,'enviar anamnese');}catch{guard(row,current);}
        }
        const saved=existing||await load(row,current);
        if(!matches(saved))throw Error('intake-unconfirmed');
        for(let i=0;i<fileCount;i++){
          if(await readImage(saved,i,current)!==images[i])throw Error('intake-conflict');
        }
        guard(row,current);
        return {studentId,trainerId,submissionId,version,confirmed:true};
      }finally{sending=false;}
    }
    return {load,readFile,submit:who.isTrainer?undefined:submit};
  }

  function drop(item){
    if(!item||view!==item)return;
    view=null;
    item.control?.dispose();
    item.host.replaceChildren();item.host.hidden=true;
    item.button.setAttribute('aria-expanded','false');
    item.button.textContent=item.label;
  }
  async function close(item){
    if(!item||view!==item)return;
    if(item.control&&!await item.control.close())return;
    drop(item);
  }
  async function toggle(screen,host,button,label){
    const who=identity();
    if(!who||!screen.classList.contains('active')||who.isTrainer!==(screen.id==='screen-ts-quest'))return;
    if(view&&!same(view.who))drop(view);
    if(view)return close(view);
    const item={who,host,button,screen,label};
    const current=()=>view===item&&same(who);
    view=item;
    host.hidden=false;
    button.textContent='Fechar anamnese';
    button.setAttribute('aria-expanded','true');
    host.textContent='Abrindo anamnese…';
    try{
      const ui=await loadUI();
      if(!current()||!screen.classList.contains('active'))return drop(item);
      item.control=ui.mount(host,{...who,...services(who),current,openGuide:()=>current()&&openReportPhotoGuide(who.trainerId)});
      await item.control.ready;
      if(!current())drop(item);
    }catch{
      if(!current())return drop(item);
      drop(item);
      showToast('Não foi possível abrir a anamnese. Tente novamente.',true);
    }
  }
  function update(){
    const who=identity();
    if(view){
      if(!same(view.who))drop(view);
      else if(!view.screen.classList.contains('active'))void close(view);
    }
    for(const screen of screens){
      const box=screen.querySelector('[data-tb-intake]');
      if(box)box.hidden=!who||who.isTrainer!==(screen.id==='screen-ts-quest');
    }
  }
  const screens=['screen-my-quest','screen-ts-quest'].map(id=>document.getElementById(id)).filter(Boolean);
  const watch=new MutationObserver(update);
  for(const screen of screens){
    const box=screen.querySelector('[data-tb-intake]');
    if(!box)continue;
    const button=box.querySelector('button'),host=box.querySelector('[data-intake-body]'),label=button.textContent;
    button.addEventListener('click',()=>void toggle(screen,host,button,label));
    watch.observe(screen,{attributes:true,attributeFilter:['class']});
  }
  for(const name of ['team-bulls-runtime-state','team-bulls-student-runtime-ready','pageshow'])window.addEventListener(name,update);
  window.TeamBullsIntake=Object.freeze({version:1,update});
  update();
})();
