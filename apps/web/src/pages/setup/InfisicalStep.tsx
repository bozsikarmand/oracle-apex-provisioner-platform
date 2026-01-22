import { useState } from 'react';
import { Shield, Check, X, Loader2, ExternalLink } from 'lucide-react';
import { useSetup, InfisicalConfig } from '../../lib/setup';

interface InfisicalStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function InfisicalStep({ onNext, onBack }: InfisicalStepProps) {
  const { testInfisical, saveInfisical } = useSetup();

  const [config, setConfig] = useState<InfisicalConfig>({
    clientId: '',
    clientSecret: '',
    siteUrl: 'https://app.infisical.com',
  });

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);

    const result = await testInfisical(config);
    setTestResult(result.success);

    if (!result.success) {
      setError(result.error || 'Connection test failed');
    }

    setTesting(false);
  };

  const handleSubmit = async () => {
    if (!testResult) {
      setError('Please test the connection first');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      await saveInfisical(config);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }

    setSaving(false);
  };

  const isValid = config.clientId && config.clientSecret && config.siteUrl;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-purple-100 rounded-lg">
          <Shield className="h-6 w-6 text-purple-600" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Infisical Configuration</h2>
          <p className="text-gray-600">
            Configure your Infisical credentials for secrets management
          </p>
        </div>
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
        <p className="text-sm text-gray-700">
          Infisical is used to securely store and manage secrets for your deployments.
          You'll need a Machine Identity with appropriate permissions.{' '}
          <a
            href="https://infisical.com/docs/documentation/platform/identities/machine-identities"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:underline inline-flex items-center gap-1"
          >
            Learn more <ExternalLink className="h-3 w-3" />
          </a>
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="clientId" className="block text-sm font-medium text-gray-700 mb-1">
            Client ID <span className="text-red-500">*</span>
          </label>
          <input
            id="clientId"
            type="text"
            value={config.clientId}
            onChange={(e) => {
              setConfig({ ...config, clientId: e.target.value });
              setTestResult(null);
            }}
            placeholder="Enter Machine Identity Client ID"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="clientSecret" className="block text-sm font-medium text-gray-700 mb-1">
            Client Secret <span className="text-red-500">*</span>
          </label>
          <input
            id="clientSecret"
            type="password"
            value={config.clientSecret}
            onChange={(e) => {
              setConfig({ ...config, clientSecret: e.target.value });
              setTestResult(null);
            }}
            placeholder="Enter Machine Identity Client Secret"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="siteUrl" className="block text-sm font-medium text-gray-700 mb-1">
            Site URL
          </label>
          <input
            id="siteUrl"
            type="url"
            value={config.siteUrl}
            onChange={(e) => {
              setConfig({ ...config, siteUrl: e.target.value });
              setTestResult(null);
            }}
            placeholder="https://app.infisical.com"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <p className="mt-1 text-sm text-gray-500">
            Leave default for Infisical Cloud, or enter your self-hosted URL
          </p>
        </div>
      </div>

      {/* Test connection button and result */}
      <div className="flex items-center gap-4">
        <button
          onClick={handleTest}
          disabled={testing || !isValid}
          className="px-4 py-2 border border-gray-300 rounded-lg font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {testing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Testing...
            </>
          ) : (
            'Test Connection'
          )}
        </button>

        {testResult === true && (
          <span className="flex items-center gap-1 text-green-600">
            <Check className="h-5 w-5" />
            Connection successful
          </span>
        )}

        {testResult === false && (
          <span className="flex items-center gap-1 text-red-600">
            <X className="h-5 w-5" />
            Connection failed
          </span>
        )}
      </div>

      {/* Error message */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
          {error}
        </div>
      )}

      {/* Navigation buttons */}
      <div className="flex justify-between pt-4 border-t">
        <button
          onClick={onBack}
          className="px-4 py-2 text-gray-700 hover:text-gray-900"
        >
          Back
        </button>
        <button
          onClick={handleSubmit}
          disabled={!testResult || saving}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {saving ? (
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
