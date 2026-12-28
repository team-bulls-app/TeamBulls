'use strict';
// FIRESTORE_EMULATOR_HOST must be a loopback address. No credential required.
const {initializeTestEnvironment,assertSucceeds:yes,assertFails:no}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,writeBatch,serverTimestamp,setLogLevel,Timestamp}=require('firebase/firestore');
const rules=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../firebase/firestore_28_compacto.rules'),'utf8');
async function check(){
  if(!/^127\.0\.0\.1:/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required');
  setLogLevel('error');
  const env=await initializeTestEnvironment({projectId:'demo-team-bulls-qa26',firestore:{rules}});
  try{
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const id of ['s','o','t','z'])await setDoc(doc(db,'users',id),['t','z'].includes(id)?{role:'trainer'}:{role:'student',trainerId:id==='s'?'t':'z',status:'active'});
    });
    const [s,o,t,z]=['s','o','t','z'].map(id=>env.authenticatedContext(id).firestore());
    const guest=env.unauthenticatedContext().firestore();
    const settings='users/s/sessionReview/settings',changes='users/s/sessionChanges/';
    const active={trainerId:'t',enabledAt:serverTimestamp(),migrationConfirmed:true};
    const day=n=>new Date(Date.now()-10800000-86400000*n).toISOString().slice(0,10);
    const session={userId:'s',workoutId:'w',exerciseId:'e',date:day(10),createdAt:Timestamp.fromMillis(Date.now()-9*86400000),week:1,sets:[{weight:15,reps:10}]};
    await yes(setDoc(doc(s,'sessions/old'),session));
    for(const db of [s,z,o,guest])await no(setDoc(doc(db,settings),active));
    await yes(setDoc(doc(t,settings),active));
    // Exercise the production proposal module against the same local server.
    const assert=require('node:assert/strict');
    const source=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../modules/session-review-v10_10_80.js'),'utf8');
    function client(db,uid){
      function node(){
        return {classList:{contains:()=>true},children:[],append(...children){this.children.push(...children);},
          replaceChildren(...children){this.children=children;},setAttribute(){}};
      }
      const content=node(),document={getElementById:id=>id==='session-review-body'?content:node(),createElement:node};
      const user={uid,role:uid==='s'?'student':'trainer',trainerId:'t'};
      const context={window:{},CURRENT_USER:user,VIEW_STUDENT:{uid:'s'},MODE:'cloud',auth:{currentUser:{uid}},db,
        document,openModal:()=>true,fmt:d=>d,showToast:msg=>{throw new Error(msg);},
        stableHash:()=>1,idempotentDraftId:()=>'mobile-edit',clearIdempotentDraft:()=>{},normalizePerformedSets:sets=>sets,
        cloudWrite:p=>p,withTimeout:p=>p,firebase:{firestore:{FieldValue:{serverTimestamp},Timestamp}}};
      require('node:vm').compileFunction(source,Object.keys(context))(...Object.values(context));
      return {api:context.window.TeamBullsSessionReview,content,user};
    }
    const mobile=client(s,'s'),desktop=client(t,'t');
    const entry={id:'mobile',userId:'s',revision:0,workoutId:'w',exerciseId:'e',date:session.date,createdAtMs:session.createdAt.toMillis()};
    const submitted=await mobile.api.queued(entry,session,()=>true);
    assert.equal(submitted.state,'pending');
    assert.equal((await mobile.api.queued(entry,session,()=>true)).state,'pending');
    await mobile.api.open();
    assert(mobile.content.children.some(item=>item.children?.some(child=>child.textContent==='AGUARDANDO AUTORIZAÇÃO')));
    await desktop.api.open();
    const actions=()=>desktop.content.children.flatMap(item=>item.children||[]);
    const button=actions().find(item=>item.textContent==='APROVAR REGISTRO');
    assert(button,'trainer sees pending proposal');
    await button.onclick();
    const authorized=(await getDoc(doc(s,'sessions/mobile'))).data();
    assert.equal(authorized.reviewId,'queue-mobile-0');
    const modification={uid:'s',wid:'w',eid:'e',id:'mobile',session:authorized,change:{...authorized,sets:[{weight:21,reps:5}]},current:()=>true};
    const pendingEdit=await mobile.api.edit(modification);
    assert.equal(pendingEdit.state,'pending');
    assert.equal((await getDoc(doc(s,'sessions/mobile'))).data().sets[0].weight,15);
    await desktop.api.open();
    await actions().find(item=>item.textContent==='APROVAR REGISTRO').onclick();
    assert.equal((await getDoc(doc(s,'sessions/mobile'))).data().sets[0].weight,21);
    mobile.user.uid='o';await assert.rejects(()=>mobile.api.edit(modification));
    console.log('PASS production client and trainer flow on synthetic Firestore');
    await yes(setDoc(doc(s,'sessions/old'),session));
    const ordinary={...session,date:day(7),createdAt:Timestamp.now()};
    await yes(setDoc(doc(s,'sessions/current'),ordinary));
    await yes(updateDoc(doc(s,'sessions/current'),{note:'ok'}));
    await no(setDoc(doc(s,'sessions/delayed'),{...ordinary,date:day(8)}));
    await no(updateDoc(doc(s,'sessions/current'),{date:day(8)}));
    await no(updateDoc(doc(s,'sessions/old'),{note:'no'}));
    await no(updateDoc(doc(s,'sessions/old'),{date:day(0),createdAt:Timestamp.now()}));
    const proposal=(key,id,before)=>({sessionId:id,trainerId:'t',before,proposed:{...session,note:key,reviewId:key},
      requestedAt:serverTimestamp(),recordedAt:Timestamp.now(),state:'pending'});
    const accept=(db,key,change,extra={})=>{
      const batch=writeBatch(db);
      batch.update(doc(db,changes+key),{state:'approved',decidedAt:serverTimestamp()});
      batch.set(doc(db,'sessions/'+change.sessionId),{...change.proposed,...extra});return batch.commit();
    };
    const edit=proposal('edit','old',session),add=proposal('add','new',null);
    for(const db of [o,t,z,guest])await no(setDoc(doc(db,changes+'edit'),edit));
    await no(setDoc(doc(s,changes+'other'),{...edit,sessionId:'current'}));
    await yes(setDoc(doc(s,changes+'add'),add));
    await yes(setDoc(doc(s,changes+'edit'),edit));
    for(const db of [s,z,o,guest])await no(accept(db,'edit',edit));
    for(const db of [z,o,guest])await no(getDoc(doc(db,changes+'edit')));
    await no(updateDoc(doc(t,changes+'edit'),{state:'approved',decidedAt:serverTimestamp()}));
    await no(setDoc(doc(t,'sessions/old'),edit.proposed));
    await no(accept(t,'edit',edit,{note:'different'}));
    await yes(accept(t,'edit',edit));
    await no(accept(t,'edit',edit));
    await no(updateDoc(doc(s,'sessions/old'),{note:'repeat'}));
    await yes(accept(t,'add',add));
    const changed=proposal('again','old',edit.proposed);
    await yes(setDoc(doc(s,changes+'again'),changed));
    await yes(updateDoc(doc(t,changes+'again'),{state:'declined',decidedAt:serverTimestamp()}));
    await no(accept(t,'again',changed));
    const last=proposal('last','old',edit.proposed);
    await yes(setDoc(doc(s,changes+'last'),last));
    await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'users/s'),{trainerId:'z'}));
    for(const db of [t,z])await no(accept(db,'last',last));
    console.log('PASS session review, 7-day boundary, one-use atomic approval, exact values, owner, rejection and revoked access');
  }finally{await env.cleanup()}
}
check().catch(error=>{console.error(error);process.exitCode=1});
