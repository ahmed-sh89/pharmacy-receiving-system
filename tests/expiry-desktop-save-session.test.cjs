const test = require('node:test');
const assert = require('node:assert/strict');
const {harness} = require('./expiry-capture-review.test.cjs');

const draftScope = 'user1/isolated-test';
const saveRpc = 'save_pharmflow_expiry_desktop_capture_v1';
const reserveRpc = 'reserve_pharmflow_expiry_capture_v1';
const getSessionRpc = 'get_pharmflow_expiry_auth_session_v1';

function rejected(message){
  return Object.assign(new Error(message), {serverRejected:true,httpStatus:400});
}

async function startCapture(){
  const h = harness(false);
  h.c.console = {error(){},warn(){}};
  await h.c.resolveExpiryScannedValue('(01)04065272072977(17)270831(10)GS1-BATCH');
  return h;
}

test('A new desktop draft ignores stale browser session metadata and saves in the authoritative session', async()=>{
  const h = harness(false);
  h.session.set('pharmflow_expiry_active_v1_user1/isolated-test/synthetic-device',JSON.stringify({
    id:'old',scope:draftScope,deviceId:'synthetic-device',serverOpened:true
  }));
  await h.c.resolveExpiryScannedValue('(01)04065272072977(17)270831(10)GS1-BATCH');
  await h.c.saveExpiryCapture();
  assert.deepEqual(h.calls.map(call=>call.name), [getSessionRpc,saveRpc]);
  assert.equal(h.calls[1].payload.p_session_id,'signed-session');
});

test('Expiry session rejections keep the original operation through sign-in and one explicit retry', async()=>{
  for(const message of ['Session scope mismatch','Signed session scope mismatch']){
    const h = await startCapture();
    const rpc = h.c.authRpc;
    h.c.authRpc = async(name,args)=>{
      if(name===saveRpc)throw rejected(message);
      return rpc(name,args);
    };
    await h.c.saveExpiryCapture();
    const before = h.drafts.get(draftScope).operation;
    assert.equal(before.sessionRecoveryRequired,true);
    assert.equal(before.payload.batch_no,'GS1-BATCH');
    assert.equal(h.receipts.size,0);
    const retryCalls = [];
    h.c.authRpc = async(name,args)=>{
      retryCalls.push(name);
      if(name===getSessionRpc)return {session_id:'new-session',status:'OPEN'};
      return rpc(name,args);
    };
    await h.c.saveExpiryCapture();
    assert.deepEqual(retryCalls,[getSessionRpc,reserveRpc,saveRpc]);
    assert.equal(h.receipts.size,1);
    assert.equal(h.receipts.get(before.id).session_id,'new-session');
    assert.equal(h.drafts.size,0);
  }
});

test('A legacy rejected draft whose payload was cleared can recover without a new operation ID', async()=>{
  const h = await startCapture();
  const oldId = h.c.engine.operation.id;
  h.c.engine.operation.sessionId = 'old-session';
  h.c.engine.operation.payload = null;
  await h.c.saveExpiryCapture();
  assert.equal(h.receipts.size,1);
  assert.equal(h.receipts.get(oldId).session_id,'signed-session');
});

test('An already committed operation shows the previous outcome without sending another save', async()=>{
  const h = await startCapture();
  const {id} = h.c.engine.operation;
  h.c.engine.operation.sessionId = 'old-session';
  const rpc = h.c.authRpc;
  h.c.authRpc = async(name,args)=>{
    if(name===reserveRpc)return {operation_id:id,status:'COMMITTED',result:{operation_id:id,state_id:'state',event_id:'event'}};
    if(name===saveRpc)assert.fail('Duplicate save request');
    return rpc(name,args);
  };
  await h.c.saveExpiryCapture();
  assert.match(h.e('expiryDesktopStatus').textContent,/ORIGINAL SAVE ALREADY RECORDED/);
  assert.equal(h.drafts.size,0);
});

test('A concurrent commit during rebind is reconciled without a second save on retry', async()=>{
  const h = await startCapture();
  const {id} = h.c.engine.operation;
  h.c.engine.operation.sessionId = 'old-session';
  let committed = false;
  let saveRequests = 0;
  const rpc = h.c.authRpc;
  h.c.authRpc = async(name,args)=>{
    if(name===saveRpc){
      saveRequests++;
      committed = true;
      throw rejected('Operation belongs to another session');
    }
    if(name===reserveRpc && committed){
      return {operation_id:id,status:'COMMITTED',result:{operation_id:id,state_id:'state',event_id:'event'}};
    }
    return rpc(name,args);
  };
  await h.c.saveExpiryCapture();
  assert.equal(h.drafts.get(draftScope).operation.sessionRecoveryRequired,true);
  await h.c.saveExpiryCapture();
  assert.equal(saveRequests,1);
  assert.match(h.e('expiryDesktopStatus').textContent,/ORIGINAL SAVE ALREADY RECORDED/);
  assert.equal(h.drafts.size,0);
});

test('A failed check or changed account keeps the draft without sending a save', async()=>{
  for(const failure of ['offline','account changed']){
    const h = await startCapture();
    h.c.engine.operation.sessionId = 'old-session';
    const rpc = h.c.authRpc;
    h.c.authRpc = async(name,args)=>{
      if(name===saveRpc)assert.fail('Unverified save request');
      if(name===reserveRpc){
        if(failure==='offline')throw new Error('Offline');
        h.c.AuthState.context.pharmacy_id='other';
      }
      return rpc(name,args);
    };
    await h.c.saveExpiryCapture();
    assert.equal(h.drafts.get(draftScope).operation.sessionId,'old-session');
    assert.equal(h.receipts.size,0);
  }
});
