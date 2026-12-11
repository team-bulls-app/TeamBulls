import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read=file=>fs.readFileSync(file,'utf8');
const index=read('index.html'),core=read('app_v10_10_9_core.js'),rules=read('firebase/firestore_28_compacto.rules');
const notice=read('modules/student-feedback-device-notices-v10_10_62.js');
const studentCenter=read('modules/student-home-profile-v10_10_12.js');
const realtime=read('modules/student-request-realtime-v10_10_32.js');
const cycle=read('modules/monthly-report-cycle-v10_10_59.js');
for(const type of ['weekly_report','monthly_full','weekly_diet','weekly_training','protocol_start','protocol_return','extra'])assert.match(index,new RegExp(`<option value="${type}">`));
assert.match(notice,/Notification\.requestPermission\(\)/);
assert.match(notice,/mobile\(\).*Notification\.permission/s);
assert.match(notice,/getToken\(\{vapidKey,serviceWorkerRegistration:registration\}\)/);
assert.match(realtime,/notifyFeedback\?\.\(item\.id,item\)/);
assert.match(core,/resource\.data\.get\('cancelledAt', null\) == null|cancelQuestionnaireRequest/);
assert.match(core,/transaction\.update\(ref,\{cancelledAt:/);
assert.match(core,/completed\.docs\.some\(doc=>doc\.data\(\)\.requestKey==='manual:'\+requestId\)/);
assert.match(studentCenter,/if\(!row\?\.id\|\|row\.answered\|\|row\.cancelledAt\)continue/);
assert.match(cycle,/if\(report\?\.cancelledAt\)return'cancelled'/);
assert.match(rules,/resource\.data\.answered == false/);
assert.match(rules,/hasOnly\(\['cancelledAt', 'cancelledBy'\]\)/);
assert.match(rules,/resource\.data\.get\('cancelledAt', null\) == null/);
assert.match(rules,/match \/pushDevices\/\{uid\}\/tokens\/\{tokenId\}/);
assert.match(rules,/allow read: if activeOwner\(uid\)/);
assert.match(rules,/match \/\{document=\*\*\} \{ allow read, write: if false; \}/);

const sent=[],removed=[],document=(data,id)=>({id,data:()=>data,ref:{delete:async()=>removed.push(id)}});
let user={role:'student',status:'active',trainerId:'trainer-a'};
const devices=[document({token:'token-valid-'+'.'.repeat(30)},'one'),document({token:'token-stale-'+'.'.repeat(30)},'two')];
const database={collection:name=>({doc:id=>({get:async()=>({exists:true,data:()=>user}),collection:child=>({get:async()=>({empty:false,docs:devices})})})})};
const context={exports:{},Object,Promise,console,require:name=>{
  if(name==='firebase-functions/v2/firestore')return{onDocumentCreated:(options,handler)=>{assert.equal(options.document,'feedback/{feedbackId}');return handler;}};
  if(name==='firebase-admin/app')return{initializeApp:()=>{}};
  if(name==='firebase-admin/firestore')return{getFirestore:()=>database};
  if(name==='firebase-admin/messaging')return{getMessaging:()=>({sendEachForMulticast:async payload=>{sent.push(payload);return{responses:[{success:true},{success:false,error:{code:'messaging/registration-token-not-registered'}}]};}})};
  if(name==='./student-administration-trigger')return{}; // Callable has its own SDK/security tests.
  throw new Error('Unexpected module '+name);
}};
vm.runInNewContext(read('functions/index.js'),context,{filename:'functions/index.js'});
const trigger=context.exports.notifyNewFeedback;
const feedback={studentId:'student-a',trainerId:'trainer-a',feedbackType:'weekly_diet',message:'informação privada do aluno'};
await trigger({params:{feedbackId:'feedback-1'},data:{data:()=>feedback}});
assert.equal(sent.length,1);
assert.equal(sent[0].data.feedbackType,'weekly_diet');
assert.equal(sent[0].data.feedbackId,'feedback-1');
assert.equal(JSON.stringify(sent[0]).includes(feedback.message),false,'conteúdo privado não deve ir ao push');
assert.deepEqual(removed,['two']);
for(const feedbackCategory of ['protocol_start','protocol_return']){
  await trigger({params:{feedbackId:feedbackCategory},data:{data:()=>({...feedback,feedbackType:'extra',feedbackCategory})}});
  assert.equal(sent.at(-1).data.feedbackType,feedbackCategory);
  assert.equal(JSON.stringify(sent.at(-1)).includes(feedback.message),false);
}
await trigger({params:{feedbackId:'unknown-category'},data:{data:()=>({...feedback,feedbackType:'extra',feedbackCategory:'Texto privado'})}});
assert.equal(sent.at(-1).data.feedbackType,'extra','Unknown categories cannot become notification titles');
const sentBeforeMismatch=sent.length;
user={...user,trainerId:'outro-treinador'};
await trigger({params:{feedbackId:'feedback-2'},data:{data:()=>feedback}});
assert.equal(sent.length,sentBeforeMismatch,'o servidor não envia aviso fora do vínculo treinador-aluno');
console.log('APROVADO — sete categorias, push privado do aluno e cancelamento apenas de pedidos pendentes.');
