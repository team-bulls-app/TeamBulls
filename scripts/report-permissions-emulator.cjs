// Run with the local Firestore emulator, @firebase/rules-unit-testing and firebase.
// No live Firebase project, user credentials or production documents are used.
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds:yes,assertFails:no}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,serverTimestamp,setLogLevel}=require('firebase/firestore');
const rules=fs.readFileSync(require('node:path').resolve(__dirname,'../firebase/firestore_28_compacto.rules'),'utf8');
async function main(){
  if(!/^127\.0\.0\.1:/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required');
  setLogLevel('error');
  const env=await initializeTestEnvironment({projectId:'demo-team-bulls-qa26',firestore:{rules}});
  try{
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const uid of ['a','b','c','t','z'])await setDoc(doc(db,'users',uid),uid==='t'||uid==='z'?{role:'trainer'}:{role:'student',trainerId:uid==='b'?'z':'t',status:uid==='c'?'inactive':'active'});
      await setDoc(doc(db,'checkinSchedules/a'),{studentId:'a',enabled:true,nextDueDate:'2026-12-13'});
      for(const id of ['conexao','legado','completo'])await setDoc(doc(db,'questionnaires',id),{studentId:'a',trainerId:'t',questions:['Q1'],requestMode:id==='completo'?'full':'written',answered:false,createdAt:serverTimestamp()});
    });
    const [a,b,c,t,z]=['a','b','c','t','z'].map(uid=>env.authenticatedContext(uid).firestore());
    const guest=env.unauthenticatedContext().firestore();
    const monthly={studentId:'a',trainerId:'t',reportType:'monthly',requestMode:'full',questions:['Q1'],answers:null,answered:false,requiresPhotos:true,requiredPhotoCount:6,allQuestionsRequired:true,createdAt:serverTimestamp()};
    const early={earlyReleaseAt:serverTimestamp()};
    await yes(setDoc(doc(t,'questionnaires/early'),monthly));
    await no(updateDoc(doc(t,'questionnaires/legado'),early));
    for(const db of [a,b,c,z,guest])await no(updateDoc(doc(db,'questionnaires/early'),early));
    await no(updateDoc(doc(t,'questionnaires/early'),{...early,answers:['alterada']}));
    await yes(updateDoc(doc(t,'questionnaires/early'),early));
    await no(updateDoc(doc(t,'questionnaires/early'),early));
    const answer={answers:['teste'],answered:true,photoIds:[],answeredAt:serverTimestamp()};
    const submit=(db,id,extra={})=>updateDoc(doc(db,'questionnaires',id),{...answer,...extra});
    const stamp={firstAttemptAtMs:Date.now()};
    await yes(submit(a,'early',{...stamp,photoIds:['1','2','3','4','5','6']}));
    for(const db of [guest,b,c,z])await no(submit(db,'conexao',stamp));
    for(const firstAttemptAtMs of [-5,'2026-12-12',true,1.1,Date.UTC(2150,0,1)])await no(submit(a,'conexao',{firstAttemptAtMs}));
    await no(submit(a,'conexao',{...stamp,trainerId:'z'}));
    await no(submit(a,'conexao',{...stamp,answeredAt:new Date(2020,0,1)}));
    await yes(submit(a,'conexao',stamp));
    await no(submit(a,'conexao',{answers:['troca']}));
    await yes(submit(a,'legado'));
    await yes(submit(a,'completo',{...stamp,photoIds:['1','2','3','4','5','6']}));
    await yes(getDoc(doc(t,'questionnaires/conexao')));
    for(const db of [z,b,guest])await no(getDoc(doc(db,'questionnaires/conexao')));
    const weekly=(db,id,extra)=>setDoc(doc(db,'weeklyCheckins',id),{studentId:'a',questions:['Q1'],answers:['teste'],weight:70,sectionAt:{},photoIds:Array.from({length:6},(_,i)=>id+'-p'+(i+1)),requestKind:'scheduled',requestKey:'scheduled:2026-12-13',dueDate:'2026-12-13',submittedDate:'2026-12-14',createdAt:serverTimestamp(),...extra});
    await yes(weekly(a,'w',stamp));await yes(weekly(a,'legacy',{}));
    await no(weekly(a,'x',{firstAttemptAtMs:-10}));await no(weekly(b,'y',stamp));
    await no(weekly(a,'w',stamp));
    await no(weekly(a,'forged',{...stamp,createdAt:new Date(2020,0,1)}));
    await yes(weekly(a,'offline',{firstAttemptAtMs:Date.now()-86400000}));
    await yes(setDoc(doc(t,'questionnaires/removed'),monthly));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'users/a'),{trainerId:'z'}));
    for(const db of [t,z,guest])await no(updateDoc(doc(db,'questionnaires/removed'),early));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'users/a'),{status:'inactive'}));
    await no(submit(a,'removed',{...stamp,photoIds:['1','2','3','4','5','6']}));
    await no(weekly(a,'inactive',stamp));
    console.log('PASS entregas, reenvio, validação de campos, acesso por vínculo, isolamento e clientes anteriores');
  }finally{await env.cleanup()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
