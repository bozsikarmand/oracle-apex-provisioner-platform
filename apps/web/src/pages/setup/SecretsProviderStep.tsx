import { useState } from 'react';
import { Shield, Key, Loader2 } from 'lucide-react';
import { useSetup, SecretsProvider } from '../../lib/setup';

interface SecretsProviderStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function SecretsProviderStep({ onNext, onBack }: SecretsProviderStepProps) {
  const { selectSecretsProvider } = useSetup();
  const [selected, setSelected] = useState<SecretsProvider | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async () => {
    if (!selected) return;

    setIsLoading(true);
    setError(null);

    try {
      await selectSecretsProvider(selected);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set secrets provider');
    } finally {
      setIsLoading(false);
    }
  };

  const providers = [
    {
      id: 'openbao' as SecretsProvider,
      name: 'OpenBao (Recommended)',
      description: 'Self-hosted secrets manager deployed with the platform. No external dependencies, AppRole authentication.',
      icon: Key,
      color: 'blue',
    },
    {
      id: 'infisical' as SecretsProvider,
      name: 'Infisical',
      description: 'Cloud-native secrets management with easy setup. Great for teams using Infisical Cloud or self-hosted.',
      icon: Shield,
      color: 'purple',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-gray-900">Secrets Management</h2>
        <p className="text-gray-600 mt-1">
          Choose how you want to manage secrets for your deployments
        </p>
      </div>

      <div className="grid gap-4">
        {providers.map((provider) => {
          const Icon = provider.icon;
          const isSelected = selected === provider.id;
          const colorMap = {
            purple: {
              bg: 'bg-purple-100',
              icon: 'text-purple-600',
              border: 'border-purple-500',
              ring: 'ring-purple-500',
            },
            blue: {
              bg: 'bg-blue-100',
              icon: 'text-blue-600',
              border: 'border-blue-500',
              ring: 'ring-blue-500',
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
                    <div className={`w-2.5 h-2.5 rounded-full ${colorClasses.bg.replace('100', '600')}`} />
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
