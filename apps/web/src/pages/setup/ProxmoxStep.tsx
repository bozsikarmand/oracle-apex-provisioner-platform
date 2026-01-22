import { useState } from 'react';
import { Server, Check, X, Loader2, ExternalLink } from 'lucide-react';
import { useSetup, ProxmoxConfig } from '../../lib/setup';

interface ProxmoxStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function ProxmoxStep({ onNext, onBack }: ProxmoxStepProps) {
  const { testProxmox, saveProxmox } = useSetup();

  const [config, setConfig] = useState<ProxmoxConfig>({
    endpoint: '',
    apiToken: '',
    node: 'pve',
  });

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);

    const result = await testProxmox(config);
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
      await saveProxmox(config);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }

    setSaving(false);
  };

  const isValid = config.endpoint && config.apiToken;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-orange-100 rounded-lg">
          <Server className="h-6 w-6 text-orange-600" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Proxmox Configuration</h2>
          <p className="text-gray-600">
            Configure your Proxmox VE server for VM provisioning
          </p>
        </div>
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
        <p className="text-sm text-gray-700">
          Proxmox VE is used to create and manage virtual machines for your deployments.
          You'll need an API token with VM creation permissions.{' '}
          <a
            href="https://pve.proxmox.com/wiki/Proxmox_VE_API#API_Tokens"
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
          <label htmlFor="endpoint" className="block text-sm font-medium text-gray-700 mb-1">
            API Endpoint <span className="text-red-500">*</span>
          </label>
          <input
            id="endpoint"
            type="url"
            value={config.endpoint}
            onChange={(e) => {
              setConfig({ ...config, endpoint: e.target.value });
              setTestResult(null);
            }}
            placeholder="https://proxmox.example.com:8006"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <p className="mt-1 text-sm text-gray-500">
            The URL of your Proxmox VE web interface (including port)
          </p>
        </div>

        <div>
          <label htmlFor="apiToken" className="block text-sm font-medium text-gray-700 mb-1">
            API Token <span className="text-red-500">*</span>
          </label>
          <input
            id="apiToken"
            type="password"
            value={config.apiToken}
            onChange={(e) => {
              setConfig({ ...config, apiToken: e.target.value });
              setTestResult(null);
            }}
            placeholder="user@pam!tokenname=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <p className="mt-1 text-sm text-gray-500">
            Format: user@realm!tokenid=secret
          </p>
        </div>

        <div>
          <label htmlFor="node" className="block text-sm font-medium text-gray-700 mb-1">
            Default Node
          </label>
          <input
            id="node"
            type="text"
            value={config.node}
            onChange={(e) => {
              setConfig({ ...config, node: e.target.value });
              setTestResult(null);
            }}
            placeholder="pve"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <p className="mt-1 text-sm text-gray-500">
            The default Proxmox node to use for deployments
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
