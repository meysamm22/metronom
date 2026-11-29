import { useState } from 'react';
import { supabase } from '../supabase';
import { reportAuthError } from '../report';
import { Wordmark, TAGLINE } from './Brand';

interface Props {
  onContinueOffline: () => void;
}

export default function Auth({ onContinueOffline }: Props) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setMessage('Check your email to confirm your account.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err: unknown) {
      reportAuthError(err, isSignUp ? 'auth.sign-up' : 'auth.sign-in');
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full bg-slate-800 border border-slate-600 rounded-lg px-4 py-3 text-white focus:border-indigo-500 focus:outline-none placeholder-slate-500';

  return (
    <div className="flex flex-col items-center justify-center h-full bg-slate-900 px-6">
      <div className="w-full max-w-sm">
        <h1 className="flex justify-center mb-3">
          <Wordmark size="lg" />
        </h1>
        <p className="text-sm text-slate-400 text-center mb-10">{TAGLINE}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="email"
            className={inputClass}
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
          <input
            type="password"
            className={inputClass}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
          />

          {error && (
            <p className="text-red-400 text-sm text-center">{error}</p>
          )}
          {message && (
            <p className="text-green-400 text-sm text-center">{message}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-lg transition-colors disabled:opacity-50"
          >
            {loading ? '...' : isSignUp ? 'Sign up' : 'Log in'}
          </button>
        </form>

        <button
          onClick={() => {
            setIsSignUp(!isSignUp);
            setError(null);
            setMessage(null);
          }}
          className="w-full mt-4 text-sm text-slate-500 hover:text-slate-300 text-center transition-colors"
        >
          {isSignUp
            ? 'Already have an account? Log in'
            : "Don't have an account? Sign up"}
        </button>

        <div className="flex items-center gap-3 my-6">
          <div className="flex-1 h-px bg-slate-800" />
          <span className="text-xs text-slate-600">or</span>
          <div className="flex-1 h-px bg-slate-800" />
        </div>

        <button
          onClick={onContinueOffline}
          className="w-full py-3 rounded-xl border border-slate-700 text-slate-400 hover:text-white hover:border-slate-500 font-medium transition-colors"
        >
          Continue offline
        </button>
        <p className="text-xs text-slate-600 text-center mt-2">
          Songs stay on this device and sync when you log in later.
        </p>
      </div>
    </div>
  );
}
