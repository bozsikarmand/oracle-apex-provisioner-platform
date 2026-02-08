import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { api, getStoredUser, getStoredTokens, clearStoredTokens } from './api';

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId?: string;
  tenantName?: string;
}

export interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  loginWithOidc: (token: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Check for existing session
    const tokens = getStoredTokens();
    const storedUser = getStoredUser();

    if (tokens && storedUser) {
      setUser(storedUser);
      setToken(tokens.accessToken);
    }

    setIsLoading(false);
  }, []);

  const login = async (email: string, password: string) => {
    const { user } = await api.login(email, password);
    setUser(user);
    const tokens = getStoredTokens();
    setToken(tokens?.accessToken ?? null);
  };

  const loginWithOidc = async (oidcToken: string) => {
    const { user } = await api.loginWithOidcToken(oidcToken);
    setUser(user);
    const tokens = getStoredTokens();
    setToken(tokens?.accessToken ?? null);
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setToken(null);
      clearStoredTokens();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        isAdmin: user?.role === 'ADMIN',
        token,
        login,
        loginWithOidc,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
