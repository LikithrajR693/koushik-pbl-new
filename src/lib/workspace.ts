import {
  Bytes, doc, onSnapshot, runTransaction, serverTimestamp,
  type Firestore, type DocumentReference, type Transaction,
} from 'firebase/firestore';
import type { SmartStockState, UserRole } from '../types/domain';
import { freshWorkspace } from './storage';

export interface Profile {
  name: string;
  role: UserRole;
  shop: string;
}
type Version = Profile & {revision: number; parts: number};
export type SyncStatus = 'saved' | 'saving' | 'offline' | 'conflict' | 'error' | 'full';
const PART_BYTES = 240000;
const MAX_PARTS = 32;
class ChangedElsewhere extends Error {}
class TooLarge extends Error {}

// One atomic version across billing, stock, payments and purchase orders.
// Split UTF-8 bytes so neither nested data nor a long invoice history hits
// the Firestore per-document limit. A commit writes only changed parts.
function encode(state: SmartStockState) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  if (bytes.length > MAX_PARTS * PART_BYTES) throw new TooLarge();
  const parts: Bytes[] = [];
  for (let i = 0; i < bytes.length; i += PART_BYTES) {
    parts.push(Bytes.fromUint8Array(bytes.subarray(i, i + PART_BYTES)));
  }
  return parts;
}

function decode(parts: Bytes[]): SmartStockState {
  const bytes = new Uint8Array(parts.length * PART_BYTES);
  let n = 0;
  for (const part of parts) {
    const block = part.toUint8Array();
    bytes.set(block, n);
    n += block.length;
  }
  const state = JSON.parse(new TextDecoder().decode(bytes.subarray(0,n)));
  if (!state?.shops?.length || !Array.isArray(state.products)) throw new Error('Invalid workspace');
  return state;
}

async function readParts(tx: Transaction, ref: DocumentReference, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_PARTS) throw new Error('Invalid workspace size');
  const snapshots = await Promise.all(Array.from({length: count}, (_, i) =>
    tx.get(doc(ref, 'parts', String(i)))));
  return snapshots.map(item => item.get('payload') as Bytes);
}

function writeParts(tx: Transaction, ref: DocumentReference, profile: Profile,
                    revision: number, previous: Bytes[], parts: Bytes[]) {
  tx.set(ref, {name: profile.name, role: profile.role, shop: profile.shop,
    revision, parts: parts.length, updatedAt: serverTimestamp()});
  parts.forEach((payload,i) => {
    if (!previous[i]?.isEqual(payload)) tx.set(doc(ref, 'parts', String(i)), {payload});
  });
  for (let i = parts.length; i < previous.length; i++) tx.delete(doc(ref,'parts',String(i)));
}

export async function openWorkspace(db: Firestore, uid: string, defaults: Profile) {
  const ref = doc(db, 'workspaces', uid);
  const first = await runTransaction(db, async tx => {
    const snapshot = await tx.get(ref);
    if (snapshot.exists()) {
      const meta = snapshot.data() as Version;
      const parts = await readParts(tx,ref,meta.parts);
      return {meta, parts, state: decode(parts)};
    }
    const state = freshWorkspace();
    state.activeRole = defaults.role;
    if (defaults.shop !== 'all') state.activeShopId = defaults.shop;
    const parts = encode(state);
    writeParts(tx,ref,defaults,1,[],parts);
    return {meta:{...defaults, revision:1, parts:parts.length}, parts, state};
  });

  let revision = first.meta.revision;
  let previous = first.parts;
  let saved = first.state;
  let latest = saved;
  let busy = false;
  let closed = false;
  let connected = true;
  let target = revision;
  let status: (value: SyncStatus) => void = () => {};
  let replace: (state: SmartStockState) => void = () => {};

  async function flush() {
    if (busy || closed) return;
    busy = true;
    try {
      while (!closed && (latest !== saved || target > revision)) {
        if (!navigator.onLine) { status('offline'); return; }
        if (latest !== saved) {
          const current = latest;
          const next = encode(current);
          status('saving');
          await runTransaction(db, async tx => {
            const meta = await tx.get(ref);
            if (meta.get('revision') !== revision) throw new ChangedElsewhere();
            writeParts(tx,ref,first.meta,revision+1,previous,next);
          });
          previous = next;
          revision++;
          saved = current;
        } else {
          const remote = await runTransaction(db, async tx => {
            const meta = (await tx.get(ref)).data() as Version;
            return {meta, parts: await readParts(tx,ref,meta.parts)};
          });
          if (closed) return;
          if (latest !== saved) throw new ChangedElsewhere();
          if (remote.meta.revision < target) throw new Error('Outdated version');
          const state = decode(remote.parts);
          revision = remote.meta.revision;
          previous = remote.parts;
          latest = saved = state;
          replace(state);
        }
      }
      status(connected ? 'saved' : 'offline');
    } catch (err) {
      status(err instanceof ChangedElsewhere ? 'conflict' : err instanceof TooLarge ? 'full'
        : navigator.onLine ? 'error' : 'offline');
    } finally {
      busy = false;
    }
  }
  return {
    profile: first.meta,
    initial: first.state,
    dirty: () => latest !== saved,
    save(state: SmartStockState) {
      latest = state;
      if (latest !== saved) void flush();
    },
    retry: flush,
    subscribe(onStatus: typeof status, onRemote: typeof replace) {
      closed = false;
      status = onStatus;
      replace = onRemote;
      const unsubscribe = onSnapshot(ref, {includeMetadataChanges:true}, snapshot => {
        if (snapshot.metadata.hasPendingWrites) return;
        connected = !snapshot.metadata.fromCache;
        if (snapshot.exists()) target = Math.max(target, snapshot.get('revision'));
        if (!busy && (target > revision || latest === saved || connected)) void flush();
      }, () => status('error'));
      const offline = () => { connected = false; status('offline'); };
      window.addEventListener('online',flush);
      window.addEventListener('offline',offline);
      return () => {
        closed = true;
        unsubscribe();
        window.removeEventListener('online',flush);
        window.removeEventListener('offline',offline);
      };
    },
  };
}
export type CloudWorkspace = Awaited<ReturnType<typeof openWorkspace>>;
