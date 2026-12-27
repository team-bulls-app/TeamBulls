import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';
const read=p=>fs.readFileSync(p,'utf8');const digest=p=>createHash('sha256').update(read(p).replace(/\r\n/g,'\n')).digest('hex');
const rulesPath='firebase/firestore_28_compacto.rules',rules=read(rulesPath).replace(/\r\n/g,'\n');
const start=rules.indexOf('    // Only counters'),end=rules.indexOf('    function signedIn()');
assert(start>0&&end>start);
// Check same-owner exercise creation separately from the report contract.
const withAtomicRestore="        && request.resource.data.workoutId is string\n        // Na restauração, o protocolo e os exercícios podem nascer juntos.\n        && ((workoutExists(request.resource.data.workoutId)\n          && workoutData(request.resource.data.workoutId).userId == request.resource.data.userId)\n          || (!workoutExists(request.resource.data.workoutId)\n          && getAfter(/databases/$(database)/documents/workouts/$(request.resource.data.workoutId)).data.userId == request.resource.data.userId))\n";
const previousCondition="        && request.resource.data.workoutId is string\n        && workoutExists(request.resource.data.workoutId)\n        && workoutData(request.resource.data.workoutId).userId == request.resource.data.userId\n";
assert(rules.includes(withAtomicRestore));
const previous=rules.replace(withAtomicRestore,previousCondition);
const original=previous.slice(0,start)+previous.slice(end);
const forms=original.slice(original.indexOf('match /questionnaires/{id}'),original.indexOf('match /pushDevices/'));
assert(forms.includes("resource.data.get('answered', false) != true") && forms.includes('canCorrectWrittenReportDate()'));
assert.equal(original.match(/&& validFirstReportAttempt\(request.resource.data\)/g)?.length,2);
const early=forms.slice(forms.indexOf('allow update: if trainerOwns(')).split(';')[0];
for(const guard of [
  'trainerOwns(resource.data.studentId)', 'resource.data.trainerId == request.auth.uid',
  "resource.data.get('reportType', '') == 'monthly'", "resource.data.get('requestMode', '') == 'full'",
  'resource.data.answered == false', "resource.data.get('cancelledAt', null) == null",
  "resource.data.get('earlyReleaseAt', null) == null", "affectedKeys().hasOnly(['earlyReleaseAt'])",
  'request.resource.data.earlyReleaseAt == request.time'
]) assert(early.includes(guard),guard);
assert(forms.includes('request.resource.data.answeredAt == request.time'));
assert(original.slice(original.indexOf('match /weeklyCheckins/{id}'),original.indexOf('match /progressPhotos/{id}')).includes('request.resource.data.createdAt == request.time'));
assert(original.includes('match /users/{uid}/intakeV1/{coach}')&&original.includes('allow create: if sender() && validIntake(request.resource.data);'));
assert(original.includes('change.before == previous && change.proposed == next')&&original.includes("getAfter(path).data.state == 'approved'"));
assert(original.includes('sessionAllowed(request.resource.data,true)')&&original.includes('sessionAllowed(request.resource.data,false)'));
assert.equal(createHash('sha256').update(original).digest('hex'),'7e39fad4c81cba076d72d7517221945165cf12fd507cd221a51b6369669a7f0a','Review intake, one-use series approvals, reports and written-date correction before changing Rules 28');
assert.equal(createHash('sha256').update(previous).digest('hex'),'23dabca8b62e7c25a2b99799ac2136e031b9d1b34afbccc9f9d894a8e1a256ca','Review access to private draft media and sync counts before changing the rules');
const additions=rules.slice(start,end);
assert(additions.includes('match /users/{studentId}/syncHealth/{deviceId}')&&additions.includes('allow get, list: if activeOwner(studentId) || trainerOwns(studentId);'));
assert(additions.includes('match /users/{subject}/draftOwners/{owner}/items/{item}')&&additions.includes('request.auth.uid == owner'));
assert(read('functions/student-administration.js').includes('await db.recursiveDelete(ref(uid))'),'Account removal must include subcollections of the student');
assert.equal(digest('firebase/storage_6.rules'),'e34f0387a67114f6b841f0013517e433101b2e8148c383ef59b12c7c704db856','Storage 6 must remain unchanged');
const client=read('modules/trainer-student-administration-v10_10_71.js'),profile=read('modules/student-home-profile-v10_10_12.js'),backend=read('functions/student-administration-trigger.js');
assert(backend.includes('enforceAppCheck:true')&&backend.includes('verifyIdToken(token,true)'),'Callable must enforce App Check and token revocation');
assert(backend.includes("cors:['https://team-bulls-app.github.io']"),'CORS must stay scoped to the app origin');
assert(!profile.includes("db.collection('users').doc(uid).update({name})"),'Nickname must not overwrite registry name');
assert(profile.includes("api.request('nickname',{studentUid:uid,nickname})"));
assert(client.includes("'X-Firebase-AppCheck':check.token")&&client.includes("'Authorization':'Bearer '+token"));
assert(client.includes('sessionRevision()===revision')&&client.includes('auth?.currentUser?.uid===actor')&&client.includes('editorCurrent(context)'),'Late responses must not change another account/editor');
const asset='./modules/trainer-student-administration-v10_10_71.js?v=10.10.71-studentadmin3';
for(const p of ['config_v10_7.js','sw.js','sw_47.js','update_v10_10_9.js'])assert(read(p).includes(asset),'Administration module absent from '+p);
const config=read('config_v10_7.js');
assert(config.indexOf("'./modules/security-hardening-v10_10_9.js")<config.indexOf("'./modules/trainer-student-administration-v10_10_71.js"),'Security must load before administration');
assert(config.indexOf("'./modules/trainer-student-administration-v10_10_71.js")<config.indexOf("'./modules/student-home-profile-v10_10_12.js"),'Nickname editor must have its authenticated transport ready');
assert(read('sw.js').includes("'/modules/trainer-student-administration-v10_10_71.js'"),'Administration bridge must be network-first');
assert(read('index.html').includes("connect-src 'self' https://southamerica-east1-teamms-app.cloudfunctions.net"));
console.log('PASS administration security contract: approved Rules 28/6, server-only registry/preferences, App Check, revoked-token rejection, scoped origin, session guards and coherent delivery.');
