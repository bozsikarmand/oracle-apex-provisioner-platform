import { useState } from 'react';
import { Key, Check, X, Loader2, ExternalLink } from 'lucide-react';
import { useSetup, OpenBaoConfig } from '../../lib/setup';

interface OpenBaoStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function OpenBaoStep({ onNext, onBack }: OpenBaoStepProps) {
  const { testOpenBao, saveOpenBao } = useSetup();

  const [config, setConfig] = useState<OpenBaoConfig>({
    address: 'http://localhost:8200',
    roleId: '',
    secretId: '',
    mountPath: 'secret',
    basePath: 'apex-provisioner',
  });

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);

    const result = await testOpenBao(config);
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
      await saveOpenBao(config);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }

    setSaving(false);
  };

  const isValid = config.address && config.roleId && config.secretId;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-blue-100 rounded-lg">
          <Key className="h-6 w-6 text-blue-600" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-gray-900">OpenBao Configuration</h2>
          <p className="text-gray-600">
            Configure your OpenBao instance for secrets management
          </p>
        </div>
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
        <p className="text-sm text-gray-700">
          OpenBao (Vault fork) is used to securely store and manage secrets for your deployments.
          You'll need an AppRole with appropriate permissions.{' '}
          <a
            href="https://openbao.org/docs/auth/approle"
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
          <label htmlFor="address" className="block text-sm font-medium text-gray-700 mb-1">
            OpenBao Address <span className="text-red-500">*</span>
          </label>
          <input
            id="address"
            type="url"
            value={config.address}
            onChange={(e) => {
              setConfig({ ...config, address: e.target.value });
              setTestResult(null);
            }}
            placeholder="http://localhost:8200"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="roleId" className="block text-sm font-medium text-gray-700 mb-1">
            AppRole Role ID <span className="text-red-500">*</span>
          </label>
          <input
            id="roleId"
            type="text"
            value={config.roleId}
            onChange={(e) => {
              setConfig({ ...config, roleId: e.target.value });
              setTestResult(null);
            }}
            placeholder="Enter AppRole Role ID"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="secretId" className="block text-sm font-medium text-gray-700 mb-1">
            AppRole Secret ID <span className="text-red-500">*</span>
          </label>
          <input
            id="secretId"
            type="password"
            value={config.secretId}
            onChange={(e) => {
              setConfig({ ...config, secretId: e.target.value });
              setTestResult(null);
            }}
            placeholder="Enter AppRole Secret ID"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="mountPath" className="block text-sm font-medium text-gray-700 mb-1">
              KV Mount Path
            </label>
            <input
              id="mountPath"
              type="text"
              value={config.mountPath}
              onChange={(e) => {
                setConfig({ ...config, mountPath: e.target.value });
                setTestResult(null);
              }}
              placeholder="secret"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          <div>
            <label htmlFor="basePath" className="block text-sm font-medium text-gray-700 mb-1">
              Base Path
            </label>
            <input
              id="basePath"
              type="text"
              value={config.basePath}
              onChange={(e) => {
                setConfig({ ...config, basePath: e.target.value });
                setTestResult(null);
              }}
              placeholder="apex-provisioner"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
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
