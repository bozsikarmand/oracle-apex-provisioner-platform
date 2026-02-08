import { useState } from 'react';
import { Globe, Check, X, Loader2, ExternalLink } from 'lucide-react';
import { useSetup, OidcConfig } from '../../lib/setup';

interface OidcStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function OidcStep({ onNext, onBack }: OidcStepProps) {
  const { testOidc, saveOidc } = useSetup();

  const [config, setConfig] = useState<OidcConfig>({
    issuerUrl: '',
    clientId: '',
    clientSecret: '',
  });

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);

    const result = await testOidc(config);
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
      await saveOidc(config);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }

    setSaving(false);
  };

  const isValid = config.issuerUrl && config.clientId;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-indigo-100 rounded-lg">
          <Globe className="h-6 w-6 text-indigo-600" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-gray-900">OIDC Configuration</h2>
          <p className="text-gray-600">
            Configure your Keycloak or OIDC provider for single sign-on
          </p>
        </div>
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
        <p className="text-sm text-gray-700">
          Connect to Keycloak or any OIDC-compliant identity provider. Users will be able to sign in
          using their corporate credentials.{' '}
          <a
            href="https://www.keycloak.org/docs/latest/securing_apps/"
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
          <label htmlFor="issuerUrl" className="block text-sm font-medium text-gray-700 mb-1">
            Issuer URL <span className="text-red-500">*</span>
          </label>
          <input
            id="issuerUrl"
            type="url"
            value={config.issuerUrl}
            onChange={(e) => {
              setConfig({ ...config, issuerUrl: e.target.value });
              setTestResult(null);
            }}
            placeholder="https://keycloak.example.com/realms/apex-provisioner"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
          <p className="mt-1 text-sm text-gray-500">
            The full realm URL including /realms/your-realm
          </p>
        </div>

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
            placeholder="apex-provisioner"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
        </div>

        <div>
          <label htmlFor="clientSecret" className="block text-sm font-medium text-gray-700 mb-1">
            Client Secret <span className="text-gray-400">(optional for public clients)</span>
          </label>
          <input
            id="clientSecret"
            type="password"
            value={config.clientSecret}
            onChange={(e) => {
              setConfig({ ...config, clientSecret: e.target.value });
              setTestResult(null);
            }}
            placeholder="Enter client secret if using confidential client"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
          <p className="mt-1 text-sm text-gray-500">
            Leave empty for public clients using PKCE (recommended for SPAs)
          </p>
        </div>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
        <h4 className="text-sm font-medium text-amber-800 mb-2">Role Mapping</h4>
        <p className="text-sm text-amber-700">
          Configure these roles in your OIDC provider to control access:
        </p>
        <ul className="text-sm text-amber-700 mt-2 space-y-1">
          <li><code className="bg-amber-100 px-1 rounded">admin</code> - Full platform access</li>
          <li><code className="bg-amber-100 px-1 rounded">operator</code> - Manage deployments</li>
          <li><code className="bg-amber-100 px-1 rounded">viewer</code> - Read-only access (default)</li>
        </ul>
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
          className="px-6 py-2 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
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
