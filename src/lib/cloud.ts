import {initializeApp} from 'firebase/app';
import {initializeAuth, browserSessionPersistence, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, sendPasswordResetEmail, type User} from 'firebase/auth';
import {getFirestore} from 'firebase/firestore';
import {openWorkspace, type Profile} from './workspace';
import {clearActiveSession, type AuthSession} from './auth';

async function connect() {
  const response = await fetch('/__/firebase/init.json', {signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error('Configuration unavailable');
  const config = await response.json();
  if (config.projectId !== 'smart-stock-2' || !config.apiKey) throw new Error('Invalid configuration');
  const app = initializeApp(config);
  const auth = initializeAuth(app,{persistence:browserSessionPersistence});
  await auth.authStateReady();
  return {auth,db:getFirestore(app)};
}
let client: ReturnType<typeof connect> | undefined;
function services() {
  return client ??= connect().catch(error => {client=undefined; throw error});
}

const marker = 'smartstock-cloud-until';
async function sessionFor(user: User, expiresAt: number, profile?: Profile) {
  const {db} = await services();
  const cloud = await openWorkspace(db,user.uid,profile ?? {
    name:user.displayName || user.email?.split('@')[0].slice(0,120) || 'Owner',
    role:'owner', shop:'all',
  });
  clearActiveSession();
  sessionStorage.setItem(marker,String(expiresAt));
  const session: AuthSession = {
    userId:user.uid, email:user.email!, name:cloud.profile.name,
    role:cloud.profile.role, assignedShopId:cloud.profile.shop,
    issuedAt:expiresAt - 43200000, expiresAt, cloud,
  };
  return session;
}

export async function restoreCloud() {
  const until = Number(sessionStorage.getItem(marker));
  const {auth} = await services();
  if (!auth.currentUser || !(until > Date.now())) {
    await leaveCloud();
    return null;
  }
  return sessionFor(auth.currentUser,until);
}

export async function leaveCloud() {
  sessionStorage.removeItem(marker);
  const {auth} = await services();
  await signOut(auth);
}

export async function authenticate(email: string, password: string, registration?: Profile) {
  let created = false;
  try {
    const {auth} = await services();
    const normalized = email.trim().toLowerCase();
    const {user} = registration
      ? await createUserWithEmailAndPassword(auth,normalized,password)
      : await signInWithEmailAndPassword(auth,normalized,password);
    created = !!registration;
    const session = await sessionFor(user,Date.now()+43200000,registration);
    return {ok:true as const, session};
  } catch (e) {
    const code = (e as {code?:string}).code ?? '';
    const messages: Record<string,string> = {
      'auth/invalid-credential':'Check your email and password. For an older browser-only account, select local sign-in.',
      'auth/email-already-in-use':'That email already has an account. Sign in or reset your password.',
      'auth/invalid-email':'Enter a valid email address.',
      'auth/weak-password':'Choose a stronger password of at least 6 characters.',
      'auth/too-many-requests':'Too many attempts. Wait a few minutes before trying again.',
      'auth/network-request-failed':'Could not reach Firebase. Check your connection and retry.',
    };
    return {ok:false as const,error:created
      ? 'Your account was created but the workspace could not load. Try signing in again.'
      : messages[code] ?? 'Could not open the cloud workspace. Check your connection and try again.'};
  }
}

export async function resetPassword(email:string) {
  await sendPasswordResetEmail((await services()).auth,email.trim());
}
