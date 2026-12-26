'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import { ArrowRight, BookOpen, BriefcaseBusiness, Eye, EyeOff, FilePenLine } from 'lucide-react';
import { ThemeToggle } from './components/theme-toggle';

const client = createAuthClient();

export function Login({ configured }: { configured: boolean }) {
  const [registering, setRegistering] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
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
        : await client.signIn.email({ email, password, rememberMe });
      if (result.error) setError(result.error.message ?? 'Could not sign in.');
      else window.location.reload();
    } catch {
      setError('Could not reach the sign-in service. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-heading">
        <div className="login-binding" aria-hidden="true" />
        <div className="login-scholar" aria-hidden="true" />
        <header>
          <div className="brand"><BookOpen size={25} /> DocSamvaad</div>
          <ThemeToggle />
        </header>
        <h1 key={registering ? "register" : "login"} id="login-heading">{registering ? 'Create your account' : 'Welcome back'}</h1>
        <ul className="login-tools" aria-label="What you can do in DocSamvaad">
          <li><BookOpen aria-hidden="true" />Study PDFs with flashcards and quizzes</li>
          <li><BriefcaseBusiness aria-hidden="true" />Match your resume to a job description</li>
          <li><FilePenLine aria-hidden="true" />Edit, preview and export your CV</li>
        </ul>
        {configured ? (
          <>
            <form method="post" onSubmit={submit} className="login-form">
              {registering && (
                <label>Name<input name="name" placeholder="Your name" autoComplete="name" required maxLength={100} /></label>
              )}
              <label>Email<input name="email" placeholder="you@example.com" type="email" autoComplete="email" required maxLength={254} /></label>
              <div className="login-password">
                <label htmlFor="login-password">Password</label>
                <input id="login-password" name="password" type={showPassword ? 'text' : 'password'}
                  autoComplete={registering ? 'new-password' : 'current-password'} required minLength={8} maxLength={128}
                  aria-describedby={registering ? 'password-hint' : undefined} />
                <button type="button" className="icon-button" aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {registering ? (
                <small id="password-hint">Use 8–128 characters.</small>
              ) : (
                <label className="remember-row">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)}
                  />
                  <span>Keep me signed in (up to 4 hours)</span>
                </label>
              )}
              {error && <p role="alert" className="error">{error}</p>}
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'} <ArrowRight size={17} />
              </button>
            </form>
            <footer>
              {registering ? 'Already have an account?' : 'New to DocSamvaad?'}{' '}
              <button type="button" disabled={busy} onClick={() => {
                setRegistering(!registering);
                setShowPassword(false);
                setError('');
              }}>
                {registering ? 'Sign in' : 'Create an account'}
              </button>
            </footer>
          </>
        ) : <p className="error">Configure the database and login in your local environment to get started.</p>}
      </section>
    </main>
  );
}
