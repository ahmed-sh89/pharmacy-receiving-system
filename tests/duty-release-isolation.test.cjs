const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');

const manifest=JSON.parse(fs.readFileSync('docs/receiving/email-wo-wrap/RELEASE_MANIFEST.json','utf8'));
const login=JSON.parse(fs.readFileSync('docs/auth/pharmacy-admin-login-release.json','utf8'));
const activation=JSON.parse(fs.readFileSync('docs/auth/pharmacy-activation-release.json','utf8'));
const itemHistory=JSON.parse(fs.readFileSync('docs/receiving/item-history-release.json','utf8'));
const transfer=JSON.parse(fs.readFileSync('docs/receiving/item-transfer-staging-release.json','utf8'));
const productionTransfer=JSON.parse(fs.readFileSync('docs/receiving/item-transfer-production-release.json','utf8'));
const productionHistoryHotfix=JSON.parse(fs.readFileSync('docs/receiving/item-history-production-hotfix.json','utf8'));
const movementSpeed=JSON.parse(fs.readFileSync('docs/receiving/item-movement-speed-staging.json','utf8'));
const activeOrderClose=JSON.parse(fs.readFileSync('docs/receiving/active-order-close-production-hotfix.json','utf8'));
const orderExcelReader=JSON.parse(fs.readFileSync('docs/receiving/order-excel-reader-production-hotfix.json','utf8'));
const expiryDesktopSave=JSON.parse(fs.readFileSync('docs/expiry-desktop-save-production-hotfix.json','utf8'));
const onboardingDocs=JSON.parse(fs.readFileSync('docs/claude-onboarding-docs-release.json','utf8'));
const deltaV4=JSON.parse(fs.readFileSync('docs/receiving/receiving-delta-v4-staging.json','utf8'));
const orderCycleClientFix=JSON.parse(fs.readFileSync('docs/receiving/order-cycle-client-fix.json','utf8'));
const expiryQuick=JSON.parse(fs.readFileSync('docs/receiving/expiry-quick-staging.json','utf8'));
const currentProductionChanges={...orderExcelReader.changes,...expiryDesktopSave.changes,...onboardingDocs.changes,...deltaV4.changes,...orderCycleClientFix.changes,...expiryQuick.changes};
const historical=JSON.parse(fs.readFileSync('docs/duty/RELEASE_MANIFEST.json','utf8'));
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const blobHash=bytes=>crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
function verifyRelease(read=path=>fs.readFileSync(path)){
 for(const [path,productionBlob] of Object.entries(manifest.protected_files)){
  const expected=currentProductionChanges[path] ?? activeOrderClose.changes[path] ?? movementSpeed.changes[path] ?? productionHistoryHotfix.changes[path] ?? productionTransfer.changes[path] ?? transfer.changes[path] ?? itemHistory.changes[path] ?? activation.changes[path] ?? login.changes[path] ?? manifest.approved_changes[path] ?? productionBlob;
  assert.equal(blobHash(read(path)),expected,path);
 }
}

test('release baseline is pinned to verified Production and the declared Receiving hotfix source',()=>{
 assert.equal(manifest.production_base,'0fda480ba6945a905ea8c45df3ad091739b03df1');
 assert.equal(manifest.approved_source,'9da1f777dd4248348d6ee57334d288934c3ee6d1');
 git('merge-base','--is-ancestor',manifest.production_base,manifest.approved_source);
 for(const path of Object.keys(historical.protected_files))assert.ok(Object.hasOwn(manifest.protected_files,path),`Protection removed: ${path}`);
 for(const path of ['css/duty.css','js/duty.js','js/duty-model.js','js/duty-controls.js','js/duty-schedule.js','js/duty-reports.js']){
  assert.ok(Object.hasOwn(manifest.protected_files,path),path);
  assert.ok(!Object.hasOwn(manifest.approved_changes,path),`Unexpected Duty change: ${path}`);
 }
 assert.ok(Object.keys(manifest.protected_files).length>=80);
 for(const [path,productionBlob] of Object.entries(manifest.protected_files)){
  if(productionBlob===null){
   assert.equal(git('ls-tree',manifest.production_base,'--',path),'',path);
   assert.ok(Object.hasOwn(manifest.approved_changes,path),`New file is unpinned: ${path}`);
  }else assert.equal(git('rev-parse',`${manifest.production_base}:${path}`),productionBlob,path);
  const approvedBlob=git('rev-parse',`${manifest.approved_source}:${path}`);
  assert.equal(Object.hasOwn(manifest.approved_changes,path),approvedBlob!==productionBlob,`Incorrect change declaration: ${path}`);
  if(approvedBlob!==productionBlob)assert.equal(manifest.approved_changes[path],approvedBlob,path);
 }
 for(const path of Object.keys(manifest.approved_changes))assert.ok(Object.hasOwn(manifest.protected_files,path),`Unprotected approval: ${path}`);
});

test('release retains the protected files with only the pinned sign-in updates',()=>{
 assert.deepEqual(Object.keys(login.changes).sort(),['PHARMFLOW_CURRENT_CHECKPOINT.md','index.html','js/auth.js','vite.config.js']);
 for(const file of Object.keys(login.changes)){
  assert.equal(git('rev-parse',`${login.production_base}:${file}`),manifest.approved_changes[file] ?? manifest.protected_files[file]);
 }
 assert.deepEqual(Object.keys(activation.changes).sort(),[
  'PHARMFLOW_CURRENT_CHECKPOINT.md','css/identity.css','css/settings-workspace.css','index.html','js/app-version.js','js/auth.js','vite.config.js'
 ]);
 for(const file of Object.keys(activation.changes)){
  assert.equal(git('rev-parse',`${activation.production_base}:${file}`),login.changes[file] ?? manifest.approved_changes[file] ?? manifest.protected_files[file]);
 }
 verifyRelease();
});

test('Receiving History release only changes its declared protected surfaces',()=>{
 assert.deepEqual(Object.keys(itemHistory.changes).sort(),[
  'PHARMFLOW_CURRENT_CHECKPOINT.md','css/receiving-history.css','index.html',
  'js/auth.js','js/orders.js','js/receiving-history.js','js/session.js','vite.config.js'
 ]);
 for(const file of Object.keys(itemHistory.changes)){
  assert.ok(Object.hasOwn(manifest.protected_files,file),file);
 }
});

test('transfer pilot only changes its declared protected surfaces',()=>{
 assert.deepEqual(Object.keys(transfer.changes).sort(),[
  'PHARMFLOW_CURRENT_CHECKPOINT.md','css/receiving-history.css','index.html','js/config.js',
  'js/permissions.js','js/receiving-history.js','vite.config.js'
 ]);
 for(const [file, expected] of Object.entries(transfer.changes))assert.equal(blobHash(fs.readFileSync(file)),currentProductionChanges[file] ?? activeOrderClose.changes[file] ?? movementSpeed.changes[file] ?? productionHistoryHotfix.changes[file] ?? productionTransfer.changes[file] ?? expected,file);
});

test('production handoff preserves accepted Staging runtime except for declared activation files',()=>{
 assert.deepEqual(Object.keys(productionTransfer.changes).sort(),[
  'PHARMFLOW_CURRENT_CHECKPOINT.md','index.html','js/config.js','js/item-transfer-staging.js','js/receiving-history.js'
 ]);
 for(const [file, expected] of Object.entries(productionTransfer.changes)){
  assert.equal(blobHash(fs.readFileSync(file)),currentProductionChanges[file] ?? activeOrderClose.changes[file] ?? movementSpeed.changes[file] ?? productionHistoryHotfix.changes[file] ?? expected,file);
 }
 for(const [file, expected] of Object.entries(productionTransfer.sql)){
  assert.equal(blobHash(fs.readFileSync(file)),expected,file);
 }
});

test('history and update notice hotfix only changes its declared protected files',()=>{
 assert.deepEqual(Object.keys(productionHistoryHotfix.changes).sort(),[
  'PHARMFLOW_CURRENT_CHECKPOINT.md','css/identity.css','index.html','js/app-version.js','js/receiving-history.js'
 ]);
 for(const [file, expected] of Object.entries(productionHistoryHotfix.changes)){
  assert.ok(Object.hasOwn(manifest.protected_files,file),file);
  assert.equal(blobHash(fs.readFileSync(file)),currentProductionChanges[file] ?? activeOrderClose.changes[file] ?? movementSpeed.changes[file] ?? expected,file);
 }
});

test('movement speed preview only changes its declared runtime surfaces',()=>{
 assert.deepEqual(Object.keys(movementSpeed.changes).sort(),[
   ".github/workflows/deploy.yml",
   "PHARMFLOW_CURRENT_CHECKPOINT.md",
   "css/pharmflow-next.css",
   "css/receiving-history.css",
   "index.html",
   "js/app-version.js",
   "js/config.js",
   "js/item-transfer-parser.js",
   "js/item-transfer-staging.js",
   "js/item-transfer-worker.js",
   "js/permissions.js",
   "js/receiving-history.js",
   "js/router.js",
   "js/session.js",
   "js/settings-workspace.js",
   "vite.config.js"
 ]);
 for(const [file, expected] of Object.entries(movementSpeed.changes)){
  assert.equal(blobHash(fs.readFileSync(file)),currentProductionChanges[file] ?? activeOrderClose.changes[file] ?? expected,file);
 }
});

test('Active Order close only changes its declared protected files',()=>{
 assert.deepEqual(Object.keys(activeOrderClose.changes).sort(),[
  '.github/workflows/security-production-release.yml','index.html','ui.js'
 ]);
 git('merge-base','--is-ancestor',activeOrderClose.production_base,'HEAD');
 for(const [file, expected] of Object.entries(activeOrderClose.changes)){
  assert.ok(Object.hasOwn(manifest.protected_files,file),file);
  assert.equal(blobHash(fs.readFileSync(file)),currentProductionChanges[file] ?? expected,file);
 }
 for(const [file, expected] of Object.entries(activeOrderClose.sql)){
  assert.equal(blobHash(fs.readFileSync(file)),expected,file);
 }
});

test('Manage Orders Excel reader hotfix matches its reviewed files',()=>{
 assert.deepEqual(Object.keys(orderExcelReader.changes).sort(),[
  'PHARMFLOW_CHANGELOG.md','PHARMFLOW_CURRENT_CHECKPOINT.md','index.html','js/excel.js','tests/sec001-excel-security.test.cjs'
 ]);
 git('merge-base','--is-ancestor',orderExcelReader.production_base,'HEAD');
 for(const [file, expected] of Object.entries(orderExcelReader.changes)){
  assert.equal(blobHash(fs.readFileSync(file)),expiryQuick.changes[file] ?? orderCycleClientFix.changes[file] ?? deltaV4.changes[file] ?? onboardingDocs.changes[file] ?? expiryDesktopSave.changes[file] ?? expected,file);
 }
});

test('Desktop Expiry save hotfix matches its reviewed files',()=>{
 assert.deepEqual(Object.keys(expiryDesktopSave.changes).sort(),[
  'PHARMFLOW_CHANGELOG.md','PHARMFLOW_CURRENT_CHECKPOINT.md','index.html','js/expiry-active-session.js',
  'js/expiry-evidence.js','js/expiry.js','tests/expiry-desktop-reconciliation.test.cjs','tests/expiry-desktop-save-session.test.cjs'
 ]);
 git('merge-base','--is-ancestor',expiryDesktopSave.production_base,'HEAD');
 for(const [file, expected] of Object.entries(expiryDesktopSave.changes)){
  assert.equal(blobHash(fs.readFileSync(file)),expiryQuick.changes[file] ?? orderCycleClientFix.changes[file] ?? deltaV4.changes[file] ?? onboardingDocs.changes[file] ?? expected,file);
 }
});

test('Claude onboarding documentation release changes only its declared documentation files',()=>{
 assert.deepEqual(Object.keys(onboardingDocs.changes).sort(),['PHARMFLOW_CHANGELOG.md','PHARMFLOW_CURRENT_CHECKPOINT.md']);
 git('merge-base','--is-ancestor',onboardingDocs.production_base,'HEAD');
 for(const [file, expected] of Object.entries(onboardingDocs.changes)){
  assert.equal(blobHash(fs.readFileSync(file)),expiryQuick.changes[file] ?? orderCycleClientFix.changes[file] ?? deltaV4.changes[file] ?? expected,file);
 }
});

test('Receiving Delta V4 Staging change set matches its reviewed files',()=>{
 assert.deepEqual(Object.keys(deltaV4.changes).sort(),[
  'PHARMFLOW_CHANGELOG.md','PHARMFLOW_CURRENT_CHECKPOINT.md','cloud-workspace.js','index.html','js/app.js','js/auth.js','js/master-gtin.js','js/orders.js','js/permissions.js','js/receiving-recovery.js','js/reports.js','js/session.js','tests/receiving-duplicate-line-allocation.test.cjs','tests/receiving-final-projection.test.cjs','ui.js'
 ]);
 git('merge-base','--is-ancestor',deltaV4.production_base,'HEAD');
 for(const [file, expected] of Object.entries(deltaV4.changes))assert.equal(blobHash(fs.readFileSync(file)),expiryQuick.changes[file] ?? orderCycleClientFix.changes[file] ?? expected,file);
});

test('Order Cycle Identity browser fix matches its reviewed files',()=>{
 assert.deepEqual(Object.keys(orderCycleClientFix.changes).sort(),[
  'CLAUDE.md','PHARMFLOW_CHANGELOG.md','PHARMFLOW_CURRENT_CHECKPOINT.md','PHARMFLOW_DECISION_REGISTER.md','PHARMFLOW_TEST_MATRIX.md','cloud-workspace.js','index.html','js/excel.js','js/receiving-release.js','js/state.js','ui.js'
 ]);
 git('merge-base','--is-ancestor',orderCycleClientFix.production_base,'HEAD');
 for(const [file, expected] of Object.entries(orderCycleClientFix.changes))assert.equal(blobHash(fs.readFileSync(file)),expiryQuick.changes[file] ?? expected,file);
});

test('Receiving → Expiry quick add Staging change set matches its reviewed files',()=>{
 git('merge-base','--is-ancestor',expiryQuick.production_base,'HEAD');
 for(const [file, expected] of Object.entries(expiryQuick.changes))assert.equal(blobHash(fs.readFileSync(file)),expected,file);
 for(const path of ['css/duty.css','js/duty.js','js/duty-model.js','.github/workflows/deploy.yml','cloud-workspace.js','js/state.js'])assert.ok(!Object.hasOwn(expiryQuick.changes,path),path);
});

test('release isolation rejects mutations to Duty, deployment, and accepted Receiving files',()=>{
 for(const path of ['js/duty.js','.github/workflows/deploy.yml','js/receiving.js']){
  assert.throws(()=>verifyRelease(p=>p===path?Buffer.concat([fs.readFileSync(p),Buffer.from('\nmutation')]):fs.readFileSync(p)),error=>error.code==='ERR_ASSERTION'&&error.message.includes(path));
 }
});
