import { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

// Types
export type SetupStep = 'welcome' | 'secrets' | 'infisical' | 'openbao' | 'proxmox' | 'auth' | 'oidc' | 'email' | 'admin' | 'complete';

export type SecretsProvider = 'infisical' | 'openbao';
export type AuthProvider = 'local' | 'oidc';

export interface SetupStatus {
  isComplete: boolean;
  currentStep: SetupStep;
  completedSteps: string[];
  providers: {
    infisical: boolean;
    openbao: boolean;
    proxmox: boolean;
    email: boolean;
    oidc: boolean;
  };
  hasAdmin: boolean;
}

export interface InfisicalConfig {
  clientId: string;
  clientSecret: string;
  siteUrl: string;
}

export interface OpenBaoConfig {
  address: string;
  roleId: string;
  secretId: string;
  mountPath?: string;
  basePath?: string;
}

export interface OidcConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret?: string;
}

export interface ProxmoxConfig {
  endpoint: string;
  apiToken: string;
  node?: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
  secure?: boolean;
}

export interface AdminConfig {
  name: string;
  email: string;
  password: string;
}

export interface TestResult {
  success: boolean;
  error?: string;
}

interface SetupContextType {
  status: SetupStatus | null;
  isLoading: boolean;
  error: string | null;
  currentStep: SetupStep;
  setCurrentStep: (step: SetupStep) => void;

  // Provider selections
  secretsProvider: SecretsProvider;
  authProvider: AuthProvider;

  // Actions
  completeWelcome: () => Promise<void>;
  selectSecretsProvider: (provider: SecretsProvider) => Promise<void>;
  testInfisical: (config: InfisicalConfig) => Promise<TestResult>;
  saveInfisical: (config: InfisicalConfig) => Promise<void>;
  testOpenBao: (config: OpenBaoConfig) => Promise<TestResult>;
  saveOpenBao: (config: OpenBaoConfig) => Promise<void>;
  testProxmox: (config: ProxmoxConfig) => Promise<TestResult>;
  saveProxmox: (config: ProxmoxConfig) => Promise<void>;
  selectAuthProvider: (provider: AuthProvider) => Promise<void>;
  testOidc: (config: OidcConfig) => Promise<TestResult>;
  saveOidc: (config: OidcConfig) => Promise<void>;
  testEmail: (config: SmtpConfig) => Promise<TestResult>;
  saveEmail: (config: SmtpConfig | null) => Promise<void>;
  createAdmin: (config: AdminConfig) => Promise<void>;
  completeSetup: () => Promise<void>;

  // Refresh status
  refreshStatus: () => Promise<void>;
}

const SetupContext = createContext<SetupContextType | null>(null);

export function SetupProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<SetupStep>('welcome');
  const [secretsProvider, setSecretsProvider] = useState<SecretsProvider>('infisical');
  const [authProvider, setAuthProvider] = useState<AuthProvider>('local');

  // Fetch setup status
  const { data: status, isLoading, refetch } = useQuery<SetupStatus>({
    queryKey: ['setup-status'],
    queryFn: async () => {
      const response = await api.get<SetupStatus>('/setup/status');
      return response;
    },
    retry: false,
    staleTime: 30000, // 30 seconds
  });

  // Update current step when status changes
  if (status && status.currentStep !== currentStep && !status.isComplete) {
    setCurrentStep(status.currentStep);
  }

  // Complete welcome step
  const completeWelcome = useCallback(async () => {
    try {
      setError(null);
      await api.post('/setup/welcome', {});
      await refetch();
      setCurrentStep('secrets');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to complete welcome step';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Select secrets provider
  const selectSecretsProvider = useCallback(async (provider: SecretsProvider) => {
    try {
      setError(null);
      await api.post('/setup/secrets-provider', { provider });
      setSecretsProvider(provider);
      await refetch();
      setCurrentStep(provider === 'infisical' ? 'infisical' : 'openbao');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to set secrets provider';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Test Infisical connection
  const testInfisical = useCallback(async (config: InfisicalConfig): Promise<TestResult> => {
    try {
      setError(null);
      const result = await api.post<TestResult>('/setup/infisical/test', config);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection test failed';
      return { success: false, error: message };
    }
  }, []);

  // Save Infisical configuration
  const saveInfisical = useCallback(async (config: InfisicalConfig) => {
    try {
      setError(null);
      await api.post('/setup/infisical', config);
      await refetch();
      setCurrentStep('proxmox');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save configuration';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Test OpenBao connection
  const testOpenBao = useCallback(async (config: OpenBaoConfig): Promise<TestResult> => {
    try {
      setError(null);
      const result = await api.post<TestResult>('/setup/openbao/test', config);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection test failed';
      return { success: false, error: message };
    }
  }, []);

  // Save OpenBao configuration
  const saveOpenBao = useCallback(async (config: OpenBaoConfig) => {
    try {
      setError(null);
      await api.post('/setup/openbao', config);
      await refetch();
      setCurrentStep('proxmox');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save configuration';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Test Proxmox connection
  const testProxmox = useCallback(async (config: ProxmoxConfig): Promise<TestResult> => {
    try {
      setError(null);
      const result = await api.post<TestResult>('/setup/proxmox/test', config);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection test failed';
      return { success: false, error: message };
    }
  }, []);

  // Save Proxmox configuration
  const saveProxmox = useCallback(async (config: ProxmoxConfig) => {
    try {
      setError(null);
      await api.post('/setup/proxmox', config);
      await refetch();
      setCurrentStep('auth');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save configuration';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Select auth provider
  const selectAuthProvider = useCallback(async (provider: AuthProvider) => {
    try {
      setError(null);
      await api.post('/setup/auth-provider', { provider });
      setAuthProvider(provider);
      await refetch();
      setCurrentStep(provider === 'oidc' ? 'oidc' : 'email');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to set auth provider';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Test OIDC connection
  const testOidc = useCallback(async (config: OidcConfig): Promise<TestResult> => {
    try {
      setError(null);
      const result = await api.post<TestResult>('/setup/oidc/test', config);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection test failed';
      return { success: false, error: message };
    }
  }, []);

  // Save OIDC configuration
  const saveOidc = useCallback(async (config: OidcConfig) => {
    try {
      setError(null);
      await api.post('/setup/oidc', config);
      await refetch();
      setCurrentStep('email');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save configuration';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Test Email connection
  const testEmail = useCallback(async (config: SmtpConfig): Promise<TestResult> => {
    try {
      setError(null);
      const result = await api.post<TestResult>('/setup/email/test', config);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection test failed';
      return { success: false, error: message };
    }
  }, []);

  // Save Email configuration (or skip)
  const saveEmail = useCallback(async (config: SmtpConfig | null) => {
    try {
      setError(null);
      if (config) {
        await api.post('/setup/email', config);
      } else {
        await api.post('/setup/email', { skip: true });
      }
      await refetch();
      setCurrentStep('admin');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save configuration';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Create admin account
  const createAdmin = useCallback(async (config: AdminConfig) => {
    try {
      setError(null);
      await api.post('/setup/admin', config);
      await refetch();
      setCurrentStep('complete');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create admin account';
      setError(message);
      throw err;
    }
  }, [refetch]);

  // Complete setup
  const completeSetup = useCallback(async () => {
    try {
      setError(null);
      await api.post('/setup/complete', {});
      await refetch();
      // Invalidate all queries to refresh with new config
      queryClient.invalidateQueries();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to complete setup';
      setError(message);
      throw err;
    }
  }, [refetch, queryClient]);

  // Refresh status
  const refreshStatus = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const value: SetupContextType = {
    status: status || null,
    isLoading,
    error,
    currentStep,
    setCurrentStep,
    secretsProvider,
    authProvider,
    completeWelcome,
    selectSecretsProvider,
    testInfisical,
    saveInfisical,
    testOpenBao,
    saveOpenBao,
    testProxmox,
    saveProxmox,
    selectAuthProvider,
    testOidc,
    saveOidc,
    testEmail,
    saveEmail,
    createAdmin,
    completeSetup,
    refreshStatus,
  };

  return <SetupContext.Provider value={value}>{children}</SetupContext.Provider>;
}

export function useSetup(): SetupContextType {
  const context = useContext(SetupContext);
  if (!context) {
    throw new Error('useSetup must be used within a SetupProvider');
  }
  return context;
}
