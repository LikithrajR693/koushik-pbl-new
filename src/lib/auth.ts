import type { UserRole } from '../types/domain';
import { uid } from './utils';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  assignedShopId: string | 'all';
  createdAt: string;
}

interface StoredAccount extends AuthUser {
  passwordSalt: string;
  passwordHash: string;
}

export interface AuthSession {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  assignedShopId: string | 'all';
  token: string;
  issuedAt: number;
  expiresAt: number;
}

const ACCOUNTS_KEY = 'smartstock_2_0_accounts_v1';
const SESSION_KEY = 'smartstock_2_0_session_v1';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Pure-JS fallback hash in case crypto.subtle is unavailable on non-secure origins
function fallbackHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const payload = `${salt}:${password}`;
  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(payload);
      const buf = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if Web Crypto digest fails
  }
  return fallbackHash(payload);
}

function generateSalt(): string {
  try {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const bytes = new Uint8Array(12);
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export interface DemoAccountInfo {
  name: string;
  email: string;
  role: UserRole;
  assignedShopId: string | 'all';
  shopLabel: string;
}

export const DEMO_ACCOUNTS: DemoAccountInfo[] = [
  {
    name: 'Raghavendra Rao',
    email: 'owner@smartstock.local',
    role: 'owner',
    assignedShopId: 'all',
    shopLabel: 'All shops',
  },
  {
    name: 'Anitha Nair',
    email: 'manager@smartstock.local',
    role: 'manager',
    assignedShopId: 'shop_blr',
    shopLabel: 'Nandi Provisions (BLR)',
  },
  {
    name: 'Vikram Joshi',
    email: 'cashier@smartstock.local',
    role: 'cashier',
    assignedShopId: 'shop_blr',
    shopLabel: 'Nandi Provisions (BLR)',
  },
];

// Default demo passphrase used only for local sandbox seeding
const DEMO_DEFAULT_PASS = 'smart123';

async function loadAccounts(): Promise<StoredAccount[]> {
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredAccount[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }

  // Seed default local demo accounts with salted hashes (never plaintext passwords)
  const seeded: StoredAccount[] = [];
  for (const demo of DEMO_ACCOUNTS) {
    const salt = generateSalt();
    const passwordHash = await hashPassword(DEMO_DEFAULT_PASS, salt);
    seeded.push({
      id: uid('usr'),
      name: demo.name,
      email: demo.email,
      role: demo.role,
      assignedShopId: demo.assignedShopId,
      createdAt: new Date().toISOString(),
      passwordSalt: salt,
      passwordHash,
    });
  }
  saveAccounts(seeded);
  return seeded;
}

function saveAccounts(accounts: StoredAccount[]): void {
  try {
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore quota errors
  }
}

function createSession(account: StoredAccount): AuthSession {
  const now = Date.now();
  const session: AuthSession = {
    userId: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    assignedShopId: account.assignedShopId,
    token: `ss_${generateSalt()}_${now.toString(36)}`,
    issuedAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
  return session;
}

export function loadActiveSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    if (!session || !session.token || !session.expiresAt) return null;
    if (Date.now() > session.expiresAt) {
      window.localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function clearActiveSession(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (!password || password.length < 4) {
    return { ok: false, error: 'Enter your password (at least 4 characters).' };
  }

  const accounts = await loadAccounts();
  const account = accounts.find((a) => a.email.toLowerCase() === normalizedEmail);
  if (!account) {
    return { ok: false, error: 'No account found with that email address.' };
  }

  const attemptedHash = await hashPassword(password, account.passwordSalt);
  if (attemptedHash !== account.passwordHash) {
    return { ok: false, error: 'Incorrect password. Please try again.' };
  }

  return { ok: true, session: createSession(account) };
}

export async function signInAsDemo(
  email: string
): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string }> {
  const accounts = await loadAccounts();
  const account = accounts.find((a) => a.email.toLowerCase() === email.toLowerCase());
  if (!account) {
    return { ok: false, error: 'Demo account unavailable.' };
  }
  return { ok: true, session: createSession(account) };
}

export async function registerLocalAccount(params: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  assignedShopId: string | 'all';
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string }> {
  const cleanName = params.name.trim();
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!cleanName || cleanName.length < 2) {
    return { ok: false, error: 'Enter your full name.' };
  }
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (!params.password || params.password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const accounts = await loadAccounts();
  if (accounts.some((a) => a.email.toLowerCase() === normalizedEmail)) {
    return { ok: false, error: 'An account with that email already exists.' };
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword(params.password, salt);
  const newAccount: StoredAccount = {
    id: uid('usr'),
    name: cleanName,
    email: normalizedEmail,
    role: params.role,
    assignedShopId: params.role === 'owner' ? 'all' : params.assignedShopId,
    createdAt: new Date().toISOString(),
    passwordSalt: salt,
    passwordHash,
  };

  saveAccounts([...accounts, newAccount]);
  return { ok: true, session: createSession(newAccount) };
}
