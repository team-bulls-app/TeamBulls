'use strict';
// Executar somente nos emuladores locais do Team Bulls com dados fictícios.
const fs=require('node:fs'),path=require('node:path');
const {initializeTestEnvironment,assertSucceeds:yes,assertFails:no}=require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc,collection,getDocs,deleteDoc,updateDoc,serverTimestamp,writeBatch,setLogLevel}=require('firebase/firestore');
async function run(){
  if(!/^127\.0\.0\.1:/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required');
  setLogLevel('error');
  const rules=fs.readFileSync(path.resolve(__dirname,'../firebase/firestore_28_compacto.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:'demo-team-bulls-qa26',firestore:{rules}});
  try{
    const students=['sample1','sample2','sample3','sample4','sample5'];
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const id of ['coach1','coach2'])await setDoc(doc(db,'users',id),{role:'trainer'});
      for(const id of students)await setDoc(doc(db,'users',id),{role:'student',trainerId:'coach1',status:'active'});
    });
    const user=id=>env.authenticatedContext(id).firestore(),t=user('coach1'),z=user('coach2'),guest=env.unauthenticatedContext().firestore();
    const sid='a'.repeat(32),location=(uid,trainer='coach1')=>'users/'+uid+'/intakeV1/'+trainer;
    const refs=(uid,trainer='coach1')=>location(uid,trainer)+'/references';
    const ref=(uid,i)=>refs(uid)+'/'+i;
    const image='data:image/jpeg;base64,/9j/2Q==';
    function send(db,uid,n=1,options={}){
      const answers=Array(25).fill('Exemplo');
      answers[0]='teste@example.org';answers[5]=String(n);answers[23]='Sim!';answers[24]='OK';
      const trainer=options.trainer||'coach1',batch=writeBatch(db);
      batch.set(doc(db,location(uid,trainer)),{studentId:uid,trainerId:trainer,submissionId:sid,version:1,
        answers,fileCount:n,receivedAt:serverTimestamp(),...options.patch});
      for(let i=1;i<=(options.count??n);i++)batch.set(doc(db,refs(uid,trainer)+'/'+i),{submissionId:sid,image,...options.file});
      return batch.commit();
    }
    const a=user(students[0]),b=user(students[1]),target=students[0];
    await yes(getDoc(doc(a,location(target))));
    for(const db of [t,z,b,guest])await no(send(db,target));
    for(const options of [{count:0},{count:2},{file:{submissionId:'b'.repeat(32)}},{file:{image:'https://example.org/a.jpg'}},
      {trainer:'coach2'},{patch:{answers:['ok']}},{patch:{receivedAt:new Date(0)}},{patch:{trainerId:'coach2'}},{patch:{field:'extra'}}]){
      await no(send(a,target,1,options));
    }
    await no(setDoc(doc(a,ref(target,1)),{submissionId:sid,image}));
    for(const [i,uid] of students.entries())await yes(send(user(uid),uid,i+1));
    for(const db of [a,t]){
      await yes(getDoc(doc(db,location(target))));
      await yes(getDoc(doc(db,ref(target,1))));
      await no(getDocs(collection(db,refs(target))));
      await no(deleteDoc(doc(db,ref(target,1))));
      await no(deleteDoc(doc(db,location(target))));
      await no(updateDoc(doc(db,location(target)),{answers:['alterada']}));
    }
    await no(send(a,target));
    await no(setDoc(doc(a,ref(target,2)),{submissionId:sid,image}));
    for(const db of [b,z,guest])for(const item of [location(target),ref(target,1)])await no(getDoc(doc(db,item)));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'users',target),{trainerId:'coach2'}));
    for(const db of [a,t,z])for(const item of [location(target),ref(target,1)])await no(getDoc(doc(db,item)));
    console.log('PASS anamnese privada, 1 a 5 referências, envio atômico, duplicação, vínculo e privacidade');
  }finally{await env.cleanup()}
}
run().catch(err=>{console.error(err);process.exitCode=1;});
