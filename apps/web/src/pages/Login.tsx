import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';

interface OidcConfig {
  enabled: boolean;
  issuerUrl?: string;
  clientId?: string;
}

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, loginWithOidc, isAuthenticated } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [oidcConfig, setOidcConfig] = useState<OidcConfig | null>(null);
  const [oidcLoading, setOidcLoading] = useState(true);

  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated) {
      navigate('/');
    }
  }, [isAuthenticated, navigate]);

  // Fetch OIDC configuration
  useEffect(() => {
    api.getOidcConfig()
      .then(setOidcConfig)
      .catch(() => setOidcConfig({ enabled: false }))
      .finally(() => setOidcLoading(false));
  }, []);

  // Handle OIDC callback (code flow)
  const handleOidcCallback = useCallback(async () => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const storedState = sessionStorage.getItem('oidc_state');

    if (code && state && state === storedState) {
      setIsLoading(true);
      setError('');
      sessionStorage.removeItem('oidc_state');
      sessionStorage.removeItem('oidc_nonce');

      try {
        // Exchange code for token using PKCE
        const codeVerifier = sessionStorage.getItem('oidc_code_verifier');
        sessionStorage.removeItem('oidc_code_verifier');

        if (!codeVerifier || !oidcConfig?.issuerUrl || !oidcConfig?.clientId) {
          throw new Error('Missing OIDC configuration');
        }

        // Get token from Keycloak
        const tokenResponse = await fetch(`${oidcConfig.issuerUrl}/protocol/openid-connect/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: oidcConfig.clientId,
            code,
            redirect_uri: `${window.location.origin}/login`,
            code_verifier: codeVerifier,
          }),
        });

        if (!tokenResponse.ok) {
          throw new Error('Failed to exchange code for token');
        }

        const tokenData = await tokenResponse.json();

        // Exchange OIDC token for local session
        await loginWithOidc(tokenData.access_token);
        navigate('/');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'OIDC login failed');
        // Clear URL params on error
        window.history.replaceState({}, '', '/login');
      } finally {
        setIsLoading(false);
      }
    }
  }, [searchParams, oidcConfig, loginWithOidc, navigate]);

  useEffect(() => {
    if (oidcConfig?.enabled) {
      handleOidcCallback();
    }
  }, [oidcConfig, handleOidcCallback]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      if (mode === 'register') {
        await api.register(email, password, name);
        await login(email, password);
      } else {
        await login(email, password);
      }
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : mode === 'register' ? 'Registration failed' : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'register' : 'login');
    setError('');
  };

  // Generate PKCE code verifier and challenge
  const generatePkce = async () => {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    const codeVerifier = btoa(String.fromCharCode(...array))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    const encoder = new TextEncoder();
    const data = encoder.encode(codeVerifier);
    const hash = await crypto.subtle.digest('SHA-256', data);
    const codeChallenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    return { codeVerifier, codeChallenge };
  };

  const handleOidcLogin = async () => {
    if (!oidcConfig?.enabled || !oidcConfig.issuerUrl || !oidcConfig.clientId) {
      return;
    }

    try {
      // Generate state for CSRF protection
      const state = crypto.randomUUID();
      const nonce = crypto.randomUUID();
      const { codeVerifier, codeChallenge } = await generatePkce();

      // Store for callback verification
      sessionStorage.setItem('oidc_state', state);
      sessionStorage.setItem('oidc_nonce', nonce);
      sessionStorage.setItem('oidc_code_verifier', codeVerifier);

      // Build authorization URL
      const authUrl = new URL(`${oidcConfig.issuerUrl}/protocol/openid-connect/auth`);
      authUrl.searchParams.set('client_id', oidcConfig.clientId);
      authUrl.searchParams.set('redirect_uri', `${window.location.origin}/login`);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', 'openid email profile');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('nonce', nonce);
      authUrl.searchParams.set('code_challenge', codeChallenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');

      // Redirect to Keycloak
      window.location.href = authUrl.toString();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate OIDC login');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <div className="bg-white p-8 rounded-lg shadow-md w-full max-w-md">
        <h1 className="text-2xl font-bold text-center mb-6">APEX Provisioner</h1>
        <h2 className="text-lg text-gray-600 text-center mb-8">
          {mode === 'login' ? 'Sign in to your account' : 'Create a new account'}
        </h2>

        {error && (
          <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4">
            {error}
          </div>
        )}

        {/* OIDC Login Button */}
        {!oidcLoading && oidcConfig?.enabled && (
          <>
            <button
              onClick={handleOidcLogin}
              disabled={isLoading}
              className="w-full bg-indigo-600 text-white py-2 px-4 rounded-md hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50 flex items-center justify-center gap-2 mb-4"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/>
              </svg>
              Sign in with SSO
            </button>
            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-300"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-gray-500">Or continue with email</span>
              </div>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-gray-700">
                Name
              </label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-gray-700">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-gray-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'register' ? 8 : undefined}
              className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {mode === 'register' && (
              <p className="text-xs text-gray-400 mt-1">Minimum 8 characters</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50"
          >
            {isLoading ? (mode === 'register' ? 'Creating account...' : 'Signing in...') : (mode === 'register' ? 'Create Account' : 'Sign in')}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-gray-500">
          {mode === 'login' ? (
            <>Don't have an account?{' '}<button onClick={switchMode} className="text-blue-600 hover:text-blue-700 font-medium">Register</button></>
          ) : (
            <>Already have an account?{' '}<button onClick={switchMode} className="text-blue-600 hover:text-blue-700 font-medium">Sign in</button></>
          )}
        </p>
      </div>
    </div>
  );
}
