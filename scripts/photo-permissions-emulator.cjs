'use strict';
// Run with the local Firestore and Storage emulators, @firebase/rules-unit-testing and firebase.
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds:yes,assertFails:no}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc}=require('firebase/firestore');
const {ref,uploadBytes,getBytes}=require('firebase/storage');
const projectId='demo-team-bulls-qa26';
async function check(){
  if(![process.env.FIRESTORE_EMULATOR_HOST,process.env.FIREBASE_STORAGE_EMULATOR_HOST].every(value=>/^127\.0\.0\.1:\d+$/.test(value||'')))throw Error('Use only local emulators');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync(require('node:path').resolve(__dirname,'../firebase/firestore_28_compacto.rules'),'utf8')},storage:{rules:fs.readFileSync(require('node:path').resolve(__dirname,'../firebase/storage_7.rules'),'utf8')}});
  try{
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const uid of ['a','b','t','z'])await setDoc(doc(db,'users',uid),['t','z'].includes(uid)?{role:'trainer'}:{role:'student',trainerId:uid==='a'?'t':'z',status:'active'});
      await setDoc(doc(db,'progressPhotos/photo'),{userId:'a'});
      await setDoc(doc(db,'questionnaires/request'),{trainerId:'t',studentId:'a',answered:true});
      await setDoc(doc(db,'progressPhotos/photo2'),{userId:'a',questionnaireId:'request'});
    });
    const bucket='gs://'+projectId+'.appspot.com';
    const [a,b,t,z]=['a','b','t','z'].map(uid=>env.authenticatedContext(uid).storage(bucket));
    const guest=env.unauthenticatedContext().storage(bucket);
    const get=(owner,file)=>getBytes(ref(owner,file),32);
    const put=(owner,file)=>uploadBytes(ref(owner,file),new Uint8Array([255,216,255,217]),{contentType:'image/jpeg'});
    for(const file of ['progressPhotos/a/photo.jpg','progressPhotoThumbs/a/photo.jpg','progressPhotos/a/photo2.jpg','progressPhotoOriginals/a/photo','freeMealLogs/a/photo.jpg']){
      await yes(put(a,file));await yes(get(a,file));await yes(get(t,file));
      for(const denied of [b,z,guest]){await no(get(denied,file));await no(put(denied,file));}
    }
    for(const prefix of ['progressPhotos','progressPhotoThumbs','freeMealLogs']){
      for(const name of ['.jpg','photo','photo.png','photo.jpg.txt','photoXjpg'])await no(put(a,prefix+'/a/'+name));
      await no(uploadBytes(ref(a,prefix+'/a/wrong.jpg'),new Uint8Array([1]),{contentType:'image/png'}));
    }
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'users/a'),{status:'inactive'}));
    await no(get(a,'progressPhotos/a/photo.jpg'));
    console.log('PASS imagens isoladas em Storage 7, miniaturas, originais, relatórios e suspensão');
  }finally{await env.cleanup()}
}
check().catch(e=>{console.error(e);process.exitCode=1});
