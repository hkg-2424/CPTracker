'use client';

import { ArrowRight, CodeXml, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { client, errorMessage } from '@/lib/api';
import { Notice } from './ui';

export function Auth({ configured, recovery, onRecovered }: { configured: boolean; recovery: boolean; onRecovered: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(() => {
    const hash = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.slice(1));
    return hash.get('error_description') ? { text: hash.get('error_description')!, error: true } : null;
  });
  const title = recovery ? 'Set a new password' : mode === 'signup' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in to Practice Log';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    try {
      const auth = client().auth;
      const returnTo = window.location.origin + '/';
      if (recovery) {
        const { error } = await auth.updateUser({ password });
        if (error) throw error;
        onRecovered();
      } else if (mode === 'signup') {
        const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: returnTo } });
        if (error) throw error;
        if (!data.session) setMessage({ text: 'Check your email for the confirmation link.' });
      } else if (mode === 'reset') {
        const { error } = await auth.resetPasswordForEmail(email, { redirectTo: returnTo });
        if (error) throw error;
        setMessage({ text: 'If the address is registered, you’ll receive a password reset link.' });
      } else {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (error) {
      setMessage({ text: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <div className="auth-card panel">
      <div className="brand"><span className="brand-icon"><CodeXml size={24} /></span><span>Practice Log<small>Competitive programming</small></span></div>
      <h1>{configured ? title : 'Connect your tracker'}</h1>
      {configured ? <>
        <p className="muted">{recovery ? 'Choose a password with at least eight characters.' : mode === 'reset' ? 'Enter the email address for your account.' : 'Keep your problem sets, progress, and revisits in one place.'}</p>
        <form className="form-stack" onSubmit={submit}>
          {!recovery && <label>Email<input required name="email" type="email" autoComplete="email" placeholder="you@example.com" /></label>}
          {(mode !== 'reset' || recovery) && <label>Password<input required name="password" type="password"
            minLength={recovery || mode === 'signup' ? 8 : undefined}
            autoComplete={recovery || mode === 'signup' ? 'new-password' : 'current-password'} /></label>}
          {message && <Notice kind={message.error ? 'error' : 'success'}>{message.text}</Notice>}
          <button className="button primary" disabled={busy} type="submit">
            {busy ? 'Please wait…' : recovery ? 'Save password' : mode === 'reset' ? 'Send reset link' : mode === 'signup' ? 'Sign up' : 'Sign in'}
            <ArrowRight size={17} />
          </button>
        </form>
        {!recovery && <div className="auth-links">
          <button onClick={() => { setMessage(null); setMode(mode === 'login' ? 'signup' : 'login'); }}>
            {mode === 'login' ? 'Create an account' : 'Back to sign in'}
          </button>
          {mode === 'login' && <button onClick={() => { setMessage(null); setMode('reset'); }}>Forgot your password?</button>}
        </div>}
      </> : <Notice kind="info">
        Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in <code>.env.local</code>.
        Apply the migrations in <code>supabase/migrations</code> and restart the app.
      </Notice>}
      <div className="auth-footer"><ShieldCheck size={16} /> Private to your account</div>
    </div>
  </main>;
}
