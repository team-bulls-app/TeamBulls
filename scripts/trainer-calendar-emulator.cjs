// Executar apenas com o emulador local do Firestore e as dependências do fluxo security.yml.
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,collection,getDocs,query,where,documentId,setLogLevel}=require('firebase/firestore');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');

async function run(){
  if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Emulador local obrigatório');
  setLogLevel('error');
  const rules=readFileSync(resolve(__dirname,'../firebase/firestore_28_compacto.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:'demo-calendar27',firestore:{rules}});
  const active=['a','b','c','d'];
  const sources=['protocolReviewSchedules','checkinSchedules','questionnaires','weeklyCheckins'];
  try{
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const uid of ['t','z'])await setDoc(doc(db,'users',uid),{role:'trainer'});
      for(const studentId of [...active,'outside']){
        const trainerId=studentId==='outside'?'z':'t';
        await setDoc(doc(db,'users',studentId),{role:'student',trainerId,status:'active'});
        for(const source of sources){
          const schedule=source.endsWith('Schedules');
          await setDoc(doc(db,source,schedule?studentId:'report-'+studentId),
            source==='weeklyCheckins'?{studentId}:{studentId,trainerId});
        }
      }
    });
    const [trainer,other,student]=['t','z','a'].map(id=>env.authenticatedContext(id).firestore());
    const guest=env.unauthenticatedContext().firestore();
    for(const source of sources){
      const field=source.endsWith('Schedules')?documentId():'studentId';
      const lookup=(db,ids=active)=>getDocs(query(collection(db,source),where(field,'in',ids)));
      assert.equal((await assertSucceeds(lookup(trainer))).size,4);
      for(const db of [guest,other,student])await assertFails(lookup(db));
      await assertFails(lookup(trainer,['a','b','c','outside']));
      console.log('PASS',source);
    }
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'users','d'),{role:'student',trainerId:'z',status:'active'}));
    for(const source of sources){
      const field=source.endsWith('Schedules')?documentId():'studentId';
      await assertFails(getDocs(query(collection(trainer,source),where(field,'in',active))));
    }
    console.log('PASS vínculo retirado');
  }finally{await env.cleanup();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
