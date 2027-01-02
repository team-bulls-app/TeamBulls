'use strict';
// Somente emulador local. Exercita a consulta real de retomada antes e depois da escrita.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds:yes,assertFails:no}=require('@firebase/rules-unit-testing');
const {collection,doc,documentId,getDocsFromServer,getDocFromServer,query,where,orderBy,startAt,endAt,setDoc,serverTimestamp,updateDoc,setLogLevel}=require('firebase/firestore');
async function main(){
  if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Exige o emulador local.');
  setLogLevel('error');
  const rules=fs.readFileSync(require('node:path').resolve(__dirname,'../firebase/firestore_28_compacto.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:'demo-team-bulls-qa26',firestore:{rules}});
  try{
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      for(const uid of ['studentA','studentB','coachA','coachB'])
        await setDoc(doc(db,'users',uid),uid.startsWith('coach')?{role:'trainer'}:{role:'student',trainerId:'coach'+uid.slice(-1),status:'active'});
    });
    const [a,b,coach,other]=['studentA','studentB','coachA','coachB'].map(uid=>env.authenticatedContext(uid).firestore());
    const guest=env.unauthenticatedContext().firestore();
    const id='freeMealTest',entry=db=>doc(db,'freeMealLogs',id);
    const read=db=>getDocsFromServer(query(collection(db,'freeMealLogs'),where('userId','==','studentA'),orderBy(documentId()),startAt(id),endAt(id)));
    await no(getDocFromServer(entry(a)));
    console.log('PASS recusa de leitura direta do registro ausente');
    assert.equal((await yes(read(a))).size,0);
    console.log('PASS consulta delimitada antes de criar');
    const record={userId:'studentA',date:'2027-01-02',mealName:'Teste',estimatedCalories:400,notes:'Teste',dataUrl:'data:image/jpeg;base64,YQ==',createdAt:serverTimestamp()};
    for(const actor of [b,coach,other,guest])await no(setDoc(entry(actor),record));
    await yes(setDoc(entry(a),record));
    for(const actor of [a,coach])assert.equal((await yes(read(actor))).size,1);
    for(const actor of [b,other,guest])await no(read(actor));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'users/studentA'),{trainerId:'coachB',status:'inactive'}));
    await no(read(coach));await no(read(a));
    console.log('PASS refeição livre ausente, criação, retomada, acesso de aluno e treinador, outra conta, vínculo removido, conta suspensa e sem login.');
  }finally{await env.cleanup();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
