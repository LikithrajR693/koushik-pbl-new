// Opt-in integration test. Two temporary users, no access to existing accounts.
import {initializeApp, deleteApp, type FirebaseApp} from 'firebase/app';
import {getAuth, createUserWithEmailAndPassword, deleteUser,
  signInWithEmailAndPassword, signOut} from 'firebase/auth';
import {getFirestore, doc, getDoc, writeBatch, setDoc} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {openWorkspace, type SyncStatus} from '../src/lib/workspace';
import {randomUUID} from 'node:crypto';

if (process.env.SMARTSTOCK_TEST_PROJECT !== 'smart-stock-2') throw new Error('Opt in before running this live test');
const config = await (await fetch('https://smart-stock-2.web.app/__/firebase/init.json')).json();
assert.equal(config.projectId, 'smart-stock-2');
Object.defineProperty(globalThis, 'window', {value: new EventTarget()});
Object.defineProperty(globalThis.navigator, 'onLine', {value:true});
const apps: FirebaseApp[] = [];
const cleanup: (() => Promise<void>)[] = [];
const profile = {name:'Sync test', role:'owner' as const, shop:'all'};
const create = async () => {
  const app = initializeApp(config, randomUUID());
  apps.push(app);
  const auth = getAuth(app);
  const email = 'smartstock-test-' + randomUUID() + '@example.com';
  const password = randomUUID();
  const {user} = await createUserWithEmailAndPassword(auth,email,password);
  const db = getFirestore(app);
  const ref = doc(db,'workspaces',user.uid);
  cleanup.push(async () => {
    if (!auth.currentUser) await signInWithEmailAndPassword(auth,email,password);
    assert.equal(auth.currentUser?.uid, user.uid);
    const meta = await getDoc(ref);
    if (meta.exists()) {
      const batch = writeBatch(db);
      for(let n=0; n<meta.get('parts');n++) batch.delete(doc(ref,'parts',String(n)));
      batch.delete(ref);
      await batch.commit();
    }
    await deleteUser(auth.currentUser!);
  });
  return {db,auth,ref,email,password,uid:user.uid};
};
try {
  const first = await create();
  const w = await openWorkspace(first.db, first.uid, profile);
  console.log('Created private workspace');
  const second = await create();
  const foreign = doc(second.db, 'workspaces',first.uid);
  for (const path of [foreign,doc(foreign,'parts','0')]) {
    await assert.rejects(getDoc(path),{code:'permission-denied'});
    await assert.rejects(setDoc(path,{payload:'invalid'}),{code:'permission-denied'});
  }
  console.log('Cross-account reads and writes denied');
  const other = initializeApp(config,randomUUID());
  apps.push(other);
  const otherDb = getFirestore(other);
  await assert.rejects(getDoc(doc(otherDb,first.ref.path)), {code:'permission-denied'});
  await signInWithEmailAndPassword(getAuth(other),first.email,first.password);
  const remote = await openWorkspace(otherDb,first.uid,profile);
  const stale = await openWorkspace(otherDb,first.uid,profile);
  let received = false;
  let conflict = false;
  const stopRemote = remote.subscribe(()=>{},state=>{received=state.shops[0].name==='Sync check'});
  const status: SyncStatus[] = [];
  const stop = w.subscribe(s=>status.push(s),()=>{});
  const next = structuredClone(w.initial);
  next.shops[0].name = 'Sync check';
  next.shops[0].address = 'ಮಾರುಕಟ್ಟೆ'.repeat(12000);
  w.save(next);
  const wait = async (condition: ()=>boolean) => {
    for(let i=0;i<180 && !condition();i++) await new Promise(resolve=>setTimeout(resolve,150));
    assert.ok(condition(),'Sync timed out. Status ' + status.join(','));
  };
  await wait(()=>received && !w.dirty());
  assert.ok((await getDoc(first.ref)).get('parts')>1);
  const stopStale = stale.subscribe(s=>{if(s==='conflict') conflict=true},()=>{});
  stale.save({...stale.initial,activeRole:'cashier'});
  await wait(()=>conflict);
  stopStale();stop();stopRemote();
  await signOut(first.auth);
  await signInWithEmailAndPassword(first.auth, first.email, first.password);
  const reload = await openWorkspace(first.db,first.uid,profile);
  assert.deepEqual(reload.initial, JSON.parse(JSON.stringify(next)));
  console.log('Realtime update, multiple parts, stale-write protection and fresh sign-in passed');
} finally {
  for (const remove of cleanup.reverse()) await remove().then(()=>console.log('Removed test user and data'));
  await Promise.all(apps.map(app=>deleteApp(app)));
}
