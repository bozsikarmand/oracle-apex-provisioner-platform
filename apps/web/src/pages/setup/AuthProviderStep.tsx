import { useState } from 'react';
import { Lock, Globe, Loader2 } from 'lucide-react';
import { useSetup, AuthProvider } from '../../lib/setup';

interface AuthProviderStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function AuthProviderStep({ onNext, onBack }: AuthProviderStepProps) {
  const { selectAuthProvider } = useSetup();
  const [selected, setSelected] = useState<AuthProvider | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async () => {
    if (!selected) return;

    setIsLoading(true);
    setError(null);

    try {
      await selectAuthProvider(selected);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set auth provider');
    } finally {
      setIsLoading(false);
    }
  };

  const providers = [
    {
      id: 'local' as AuthProvider,
      name: 'Local Authentication',
      description: 'Use email and password stored in the local database. Simple setup, no external dependencies.',
      icon: Lock,
      color: 'green',
    },
    {
      id: 'oidc' as AuthProvider,
      name: 'Single Sign-On (OIDC)',
      description: 'Use Keycloak or another OIDC provider for centralized identity management. Supports SSO and MFA.',
      icon: Globe,
      color: 'indigo',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-gray-900">Authentication</h2>
        <p className="text-gray-600 mt-1">
          Choose how users will authenticate to the platform
        </p>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <p className="text-sm text-blue-800">
          Both options support local admin accounts. OIDC adds the ability to use an external identity provider
          while keeping local authentication as a fallback.
        </p>
      </div>

      <div className="grid gap-4">
        {providers.map((provider) => {
          const Icon = provider.icon;
          const isSelected = selected === provider.id;
          const colorMap = {
            green: {
              bg: 'bg-green-100',
              icon: 'text-green-600',
              border: 'border-green-500',
              ring: 'ring-green-500',
              dot: 'bg-green-600',
            },
            indigo: {
              bg: 'bg-indigo-100',
              icon: 'text-indigo-600',
              border: 'border-indigo-500',
              ring: 'ring-indigo-500',
              dot: 'bg-indigo-600',
            },
          };
          const colorClasses = colorMap[provider.color as keyof typeof colorMap];

          return (
            <button
              key={provider.id}
              onClick={() => setSelected(provider.id)}
              className={`p-4 rounded-lg border-2 text-left transition-all ${
                isSelected
                  ? `${colorClasses.border} ${colorClasses.ring} ring-2`
                  : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              <div className="flex items-start gap-4">
                <div className={`p-2 rounded-lg ${colorClasses.bg}`}>
                  <Icon className={`h-6 w-6 ${colorClasses.icon}`} />
                </div>
                <div className="flex-1">
                  <h3 className="font-medium text-gray-900">{provider.name}</h3>
                  <p className="text-sm text-gray-600 mt-1">{provider.description}</p>
                </div>
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                  isSelected ? colorClasses.border : 'border-gray-300'
                }`}>
                  {isSelected && (
                    <div className={`w-2.5 h-2.5 rounded-full ${colorClasses.dot}`} />
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
          {error}
        </div>
      )}

      <div className="flex justify-between pt-4 border-t">
        <button
          onClick={onBack}
          className="px-4 py-2 text-gray-700 hover:text-gray-900"
        >
          Back
        </button>
        <button
          onClick={handleContinue}
          disabled={!selected || isLoading}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            'Continue'
          )}
        </button>
      </div>
    </div>
  );
}
