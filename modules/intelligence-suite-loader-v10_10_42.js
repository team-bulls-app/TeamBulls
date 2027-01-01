/* Team Bulls v10.10.57 — carregador isolado da suíte de inteligência, progresso e relatórios. */
'use strict';
(()=>{
  const VERSION='10.10.58-intelsuite42';
  const registeredVersion=String(window.TeamBullsIntelligenceSuiteLoader?.version||'');
  const revision=value=>Number(/-intelsuite(\d+)$/.exec(String(value||''))?.[1]||0);
  if(registeredVersion===VERSION||revision(registeredVersion)>revision(VERSION))return;
  // A prior boolean guard from an older loader must not suppress a cache-busted
  // replacement. Keep the marker truthy for older scripts and versioned for new ones.
  window.__TEAM_BULLS_INTELLIGENCE_SUITE_LOADER_101042__=VERSION;
  const reportOutboxSpec=['./modules/student-report-outbox-v10_10_76.js?v=10.10.76-reportoutbox7',()=>window.TeamBullsReportOutbox?.version==='10.10.76-reportoutbox7'];
  const specs={
    trainer:[
      ['./modules/monthly-report-cycle-v10_10_59.js?v=10.10.59-monthly7',()=>window.TeamBullsMonthlyReports?.version==='10.10.59-monthly7'],
      ['./modules/foreground-write-resilience-v10_10_50.js?v=10.10.50-foregroundwrite5',()=>window.TeamBullsForegroundWriteResilience?.version==='10.10.50-foregroundwrite5'],
      ['./modules/trainer-report-link-recovery-v10_10_51.js?v=10.10.51-reportlink1',()=>window.TeamBullsTrainerReportLinkRecovery?.version==='10.10.51-reportlink1'],
      ['./modules/weekly-report-integrity-v10_10_58.js?v=10.10.58-weeklyintegrity16',()=>window.TeamBullsWeeklyReportIntegrity?.version==='10.10.58-weeklyintegrity16'],
      ['./modules/trainer-student-report-history-v10_10_55.js?v=10.10.55-studentreports7',()=>window.TeamBullsTrainerStudentReportHistory?.version==='10.10.55-studentreports7'],
      ['./modules/trainer-canonical-inbox-v10_10_58.js?v=10.10.58-canonicalinbox9',()=>window.TeamBullsCanonicalTrainerInbox?.version==='10.10.58-canonicalinbox9'],
      ['./modules/trainer-intelligence-data-v10_10_42.js?v=10.10.66-inteldata10',()=>window.TeamBullsTrainerIntelligenceData?.version==='10.10.66-inteldata10'],
      ['./modules/trainer-canonical-context-guard-v10_10_42.js?v=10.10.56-contextguard5',()=>window.TeamBullsTrainerCanonicalContextGuard?.version==='10.10.56-contextguard5'],
      ['./modules/trainer-command-center-v10_10_42.js?v=10.10.66-command5',()=>window.TeamBullsTrainerCommandCenter?.version==='10.10.66-command5'],
      ['./modules/trainer-student-insights-v10_10_42.js?v=10.10.66-studentinsights6',()=>window.TeamBullsTrainerStudentInsights?.version==='10.10.66-studentinsights6']
    ],
    student:[
      ['./modules/monthly-report-cycle-v10_10_59.js?v=10.10.59-monthly7',()=>window.TeamBullsMonthlyReports?.version==='10.10.59-monthly7'],
      ['./modules/foreground-write-resilience-v10_10_50.js?v=10.10.50-foregroundwrite5',()=>window.TeamBullsForegroundWriteResilience?.version==='10.10.50-foregroundwrite5'],
      ['./modules/student-trainer-activity-bridge-v10_10_47.js?v=10.10.47-activitybridge3',()=>window.TeamBullsStudentTrainerActivityBridge?.version==='10.10.47-activitybridge3'],
      reportOutboxSpec,
      ['./modules/student-report-submit-reconciliation-v10_10_57.js?v=10.10.57-submitstate24',()=>window.TeamBullsStudentReportSubmitReconciliation?.version==='10.10.57-submitstate24'],
      ['./modules/weekly-report-integrity-v10_10_58.js?v=10.10.58-weeklyintegrity16',()=>window.TeamBullsWeeklyReportIntegrity?.version==='10.10.58-weeklyintegrity16'],
      ['./modules/student-progress-hub-v10_10_42.js?v=10.10.66-studentprogress3',()=>window.TeamBullsStudentProgressHub?.version==='10.10.66-studentprogress3']
    ]
  };
  const workflowSpecs=[
    ['./modules/workflow-model-v10_10_71.js?v=10.10.72-workflowmodel3',()=>window.TeamBullsWorkflowModel?.version==='10.10.72-workflowmodel3'],
    ['./modules/workflow-storage-v10_10_71.js?v=10.10.71-workflowstorage6',()=>window.TeamBullsWorkflowStorage?.version==='10.10.71-workflowstorage6'],
    ['./modules/workflow-sync-v10_10_71.js?v=10.10.72-workflowsync12',()=>window.TeamBullsWorkflowSync?.version==='10.10.72-workflowsync12'],
    ['./modules/workflow-drafts-v10_10_71.js?v=10.10.71-workflowdrafts8',()=>window.TeamBullsWorkflowDrafts?.version==='10.10.71-workflowdrafts8'],
    ['./modules/prescription-workflow-v10_10_71.js?v=10.10.72-prescriptionworkflow2',()=>window.TeamBullsPrescriptionWorkflow?.version==='10.10.72-prescriptionworkflow2'],
    ['./modules/isometry-series-timer-v10_10_71.js?v=10.10.71-isometrytimer2',()=>window.TeamBullsIsometrySeriesTimer?.version==='10.10.71-isometrytimer2'],
    ['./modules/feedback-video-tools-v10_10_72.js?v=10.10.72-videotools1',()=>window.TeamBullsFeedbackVideoTools?.version==='10.10.72-videotools1'],
    ['./modules/feedback-media-v10_10_71.js?v=10.10.72-feedbackmedia2',()=>window.TeamBullsFeedbackMedia?.version==='10.10.72-feedbackmedia2']
  ];
  specs.local=[reportOutboxSpec];
  for(const value of Object.values(specs))value.push(...workflowSpecs);
  const backup=['./modules/cloud-drafts-v10_10_77.js?v=10.10.77-cloud3',()=>window.TeamBullsCloudDrafts?.version==='10.10.77-cloud3'];
  for(const list of Object.values(specs))list.push(backup);
  for(const list of Object.values(specs)){
    list.push(['./modules/session-monitor-v10_10_78.js?v=10.10.78-monitor1',()=>window.TeamBullsSessionMonitor?.version==='10.10.78-monitor1']);
    list.push(['./modules/templates-economy-v10_10_78.js?v=10.10.78-tools1',()=>window.TeamBullsCareTools?.version==='10.10.78-tools1']);
  }
  specs.trainer.push(['./modules/plan-history-v10_10_78.js?v=10.10.78-history1',()=>window.TeamBullsPlanHistory?.version==='10.10.78-history1']);
  for(const list of [specs.trainer,specs.student]){
    list.push(['./modules/sync-health-v10_10_77.js?v=10.10.77-health4',()=>window.TeamBullsSyncHealth?.version==='10.10.77-health4']);
  }
  specs.trainer.push(['./modules/trainer-calendar-v10_10_77.js?v=10.10.77-calendar4',()=>window.TeamBullsTrainerCalendar?.version==='10.10.77-calendar4']);
  const loading=new Map();let completedRole='';
  const role=()=>{try{const value=String(CURRENT_USER?.role||'');if(value==='trainer'&&MODE==='cloud')return'trainer';if(value==='student'&&MODE==='cloud')return'student';if(MODE==='local')return'local';}catch(error){}return'';};
  function loadOne(src,ready){
    if(ready())return Promise.resolve(true);if(loading.has(src))return loading.get(src);
    const promise=new Promise(resolve=>{let settled=false,timer=0;const finish=ok=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);if(!ok)loading.delete(src);resolve(!!ok);},url=new URL(src,location.href).href,existing=[...document.scripts].find(script=>String(script.src||'')===url);if(existing){if(ready()){finish(true);return;}existing.addEventListener('load',()=>finish(ready()),{once:true});existing.addEventListener('error',()=>finish(false),{once:true});timer=setTimeout(()=>finish(ready()),8000);return;}const script=document.createElement('script');script.src=src;script.async=false;script.dataset.teamBullsIntelligenceSuite='1';script.onload=()=>finish(ready());script.onerror=()=>finish(false);timer=setTimeout(()=>{try{script.remove();}catch(error){}finish(false);},8000);document.head.appendChild(script);});loading.set(src,promise);return promise;
  }
  async function loadForRole(){const current=role();if(!current)return false;if(completedRole===current)return true;for(const [src,ready] of specs[current]){const ok=await loadOne(src,ready);if(!ok){console.warn('[Team Bulls] Módulo de inteligência/integridade indisponível:',src);return false;}}completedRole=current;window.dispatchEvent(new CustomEvent('team-bulls-intelligence-ready',{detail:{role:current,version:VERSION}}));return true;}
  function resetIfRoleChanged(){const current=role();if(completedRole&&current&&completedRole!==current)completedRole='';return loadForRole().catch(()=>false);}
  loadForRole().catch(()=>{});window.addEventListener('team-bulls-runtime-ready',resetIfRoleChanged);window.addEventListener('team-bulls-runtime-state',resetIfRoleChanged);window.addEventListener('team-bulls-student-runtime-ready',resetIfRoleChanged);window.addEventListener('pageshow',resetIfRoleChanged,{passive:true});
  window.TeamBullsIntelligenceSuiteLoader=Object.freeze({version:VERSION,load:loadForRole,role});
})();
