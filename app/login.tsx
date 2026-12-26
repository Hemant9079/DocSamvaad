'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import { ArrowRight, BookOpen } from 'lucide-react';

const client = createAuthClient();

export function Login({ configured }: { configured: boolean }) {
  const [registering, setRegistering] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email')).trim();
    const password = String(form.get('password'));
    setError('');
    setBusy(true);
    try {
      const result = registering
        ? await client.signUp.email({ name: String(form.get('name')).trim(), email, password })
        : await client.signIn.email({ email, password });
      if (result.error) setError(result.error.message ?? 'Could not sign in.');
      else window.location.reload();
    } catch {
      setError('Could not reach the sign-in service. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <section className="card login-card" aria-labelledby="login-heading">
      <div className="brand"><div className="brand-icon"><BookOpen size={22} /></div><div>DocSamvaad<span>Student workspace</span></div></div>
      <h1 id="login-heading">{registering ? 'Create your account' : 'Sign in to your study desk'}</h1>
      <p>Your PDFs and conversations are saved to your account.</p>
      {configured ? <>
        <form method="post" onSubmit={submit} className="login-form">
          {registering && <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <label>Password<input name="password" type={showPassword ? "text" : "password"} autoComplete={registering ? 'new-password' : 'current-password'} required minLength={8} maxLength={128} /></label>
          <button type="button" className="link-button" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide password" : "Show password"}</button>
          {registering && <small>Use 8–128 characters.</small>}
          {error && <p role="alert" className="error">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait...' : registering ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></button>
        </form>
        <button className="sample" disabled={busy} onClick={() => { setRegistering(!registering); setError(''); }}>
          {registering ? 'Already have an account? Sign in' : 'New to DocSamvaad? Create an account'}
        </button>
      </> : <p className="error">Configure the database and login in your local environment to get started.</p>}
    </section>
  </main>;
}
