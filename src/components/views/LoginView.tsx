import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { Shop, UserRole } from '../../types/domain';
import {
  DEMO_ACCOUNTS,
  signInAsDemo,
  signInLocal,
  type AuthSession,
} from '../../lib/auth';
import { Button, FieldLabel, Input, Select, StatusText } from '../ui/Primitives';

export function LoginView({
  shops,
  onAuthenticated,
}: {
  shops: Shop[];
  onAuthenticated: (session: AuthSession) => void;
}) {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [local, setLocal] = useState(false);
  const [notice, setNotice] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('owner');
  const [shopId, setShopId] = useState(shops[0]?.id || '');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      setNotice('');
      const register = mode === 'register';
      if (register && (name.trim().length < 2 || name.trim().length > 120)) {
        setError('Enter a name of 2 to 120 characters.');
        return;
      }
      const res = !register && (local || email.trim().toLowerCase().endsWith('@smartstock.local'))
        ? await signInLocal(email, password)
        : await (await import('../../lib/cloud')).authenticate(email,password,
          register ? {name:name.trim(),role,shop:role === 'owner' ? 'all' : shopId} : undefined);
      if (!res.ok) {
        if (register && /already has an account|already in use/i.test(res.error)) {
          setMode('signin');
          setLocal(false);
          setPassword('');
          setNotice('This email is already registered. Sign in below or reset the password if needed.');
          setError('');
        } else {
          setError(res.error);
        }
      } else {
        onAuthenticated(res.session);
      }
    } catch {
      setError('Unable to connect. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (demoEmail: string) => {
    setError('');
    setSubmitting(true);
    try {
      const res = await signInAsDemo(demoEmail);
      if (!res.ok) {
        setError(res.error);
      } else {
        onAuthenticated(res.session);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F8] flex flex-col lg:flex-row">
      {/* Left context panel */}
      <div className="lg:w-[44%] bg-[#0f5c52] text-white px-8 py-10 lg:px-14 lg:py-16 flex flex-col justify-between shrink-0">
        <div>
          <p
            className="text-xl font-bold tracking-tight text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            SmartStock 2.0
          </p>
          <p className="text-xs text-emerald-100/80 mt-1">
            Retail Inventory, Billing & Procurement Workspace
          </p>
        </div>

        <div className="my-10 lg:my-0 max-w-md space-y-6">
          <h1
            className="text-3xl lg:text-4xl font-semibold tracking-tight leading-tight text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Run billing, stock, and procurement from one isolated workspace.
          </h1>
          <p className="text-sm text-emerald-50/90 leading-relaxed">
            Sign in to access your assigned shop, generate GST-ready customer invoices, receive purchase orders, and plan seasonal replenishment inside your budget.
          </p>

          <div className="pt-4 border-t border-emerald-200/20 grid grid-cols-3 gap-4 text-xs">
            <div>
              <p className="font-mono text-lg font-semibold text-white tabular-nums">
                {shops.length}
              </p>
              <p className="text-emerald-100/80 mt-0.5">Sample shops</p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-white tabular-nums">
                3
              </p>
              <p className="text-emerald-100/80 mt-0.5">Access roles</p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-white tabular-nums">
                12h
              </p>
              <p className="text-emerald-100/80 mt-0.5">Session TTL</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-emerald-100/75 leading-relaxed">
          Registered accounts sync a private workspace across devices with Firebase. Demo accounts and older local accounts keep their data on this browser.
        </p>
      </div>

      {/* Right auth card */}
      <div className="flex-1 flex items-center justify-center px-6 py-10 lg:px-12">
        <div className="w-full max-w-md">
          <div className="bg-white border border-slate-200 rounded-lg p-7 sm:p-8">
            <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  {mode === 'signin' ? 'Sign in' : 'Create account'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {mode === 'signin'
                    ? 'Enter your credentials to open your workspace.'
                    : 'Create a private workspace with sample data. Roles control the view in your own workspace.'}
                </p>
              </div>
              <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    mode === 'signin'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setLocal(false);
                    setNotice('');
                    setError('');
                    setEmail('');
                    setPassword('');
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Register
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {notice && (
                <p
                  role="status"
                  className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-3 py-2.5"
                >
                  {notice}
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2.5"
                >
                  {error}
                </p>
              )}

              {mode === 'register' && (
                <div>
                  <FieldLabel htmlFor="auth-name">Full Name</FieldLabel>
                  <Input
                    id="auth-name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Suresh Kulkarni"
                    required
                  />
                </div>
              )}

              <div>
                <FieldLabel htmlFor="auth-email">Email Address</FieldLabel>
                <Input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@shop.example"
                  required
                />
              </div>

              <div>
                <FieldLabel
                  htmlFor="auth-password"
                  hint={mode === 'register' ? 'min 6 characters' : undefined}
                >
                  Password
                </FieldLabel>
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signin' ? 'Enter password' : 'Create password'}
                    className="pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="auth-role">Role</FieldLabel>
                    <Select
                      id="auth-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                    >
                      <option value="owner">Owner (All shops)</option>
                      <option value="manager">Manager</option>
                      <option value="cashier">Cashier (Billing)</option>
                    </Select>
                  </div>
                  {role !== 'owner' && (
                    <div>
                      <FieldLabel htmlFor="auth-shop">Assigned Shop</FieldLabel>
                      <Select
                        id="auth-shop"
                        value={shopId}
                        onChange={(e) => setShopId(e.target.value)}
                      >
                        {shops.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>
              )}

              {mode === 'signin' && (
                <div className="space-y-2 text-xs">
                  <label className="flex items-center gap-2 text-slate-600">
                    <input type="checkbox" checked={local} onChange={e => {
                      setLocal(e.target.checked); setNotice(''); setError('');
                    }} />
                    Use an older browser-only account
                  </label>
                  {!local && <button type="button" className="font-medium text-teal-800 hover:underline"
                    disabled={submitting} onClick={async () => {
                      setNotice(''); setError('');
                      if (!email.trim() || !email.includes('@') || email.endsWith('.local')) {
                        setError('Enter your registered email address first.'); return;
                      }
                      setSubmitting(true);
                      try {
                        await (await import('../../lib/cloud')).resetPassword(email);
                        setNotice('If this address is registered, check your inbox for a reset link.');
                      } catch { setError('Could not request a reset. Check your email address and try later.'); }
                      finally { setSubmitting(false); }
                    }}>Forgot password?</button>}
                  {notice && <p role="status" className="text-teal-800">{notice}</p>}
                </div>
              )}
              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="w-full"
              >
                {submitting
                  ? 'Please wait...'
                  : mode === 'signin'
                    ? 'Sign in to Workspace'
                    : 'Create Account'}
              </Button>
            </form>

            {/* Quick demo workspace access */}
            {mode === 'signin' && (
              <div className="mt-6 pt-5 border-t border-slate-200">
                <p className="text-xs font-medium text-slate-600 mb-2.5">
                  Quick demo access (local accounts)
                </p>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md overflow-hidden">
                  {DEMO_ACCOUNTS.map((acct) => (
                    <button
                      key={acct.email}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickDemo(acct.email)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">
                          {acct.name} · {acct.shopLabel}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 truncate">
                          {acct.email}
                        </p>
                      </div>
                      <StatusText tone="brand">
                        {acct.role.charAt(0).toUpperCase() + acct.role.slice(1)}
                      </StatusText>
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  Choose Register for a separate account that syncs across devices.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
