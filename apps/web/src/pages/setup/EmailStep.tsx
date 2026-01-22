import { useState } from 'react';
import { Mail, Check, X, Loader2, SkipForward } from 'lucide-react';
import { useSetup, SmtpConfig } from '../../lib/setup';

interface EmailStepProps {
  onNext: () => void;
  onBack: () => void;
}

export function EmailStep({ onNext, onBack }: EmailStepProps) {
  const { testEmail, saveEmail } = useSetup();

  const [config, setConfig] = useState<SmtpConfig>({
    host: '',
    port: 587,
    user: '',
    password: '',
    from: '',
    secure: false,
  });

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);

    const result = await testEmail(config);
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
      await saveEmail(config);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }

    setSaving(false);
  };

  const handleSkip = async () => {
    setSkipping(true);
    setError(null);

    try {
      await saveEmail(null);
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to skip step');
    }

    setSkipping(false);
  };

  const isValid = config.host && config.port && config.user && config.password && config.from;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-green-100 rounded-lg">
          <Mail className="h-6 w-6 text-green-600" />
        </div>
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Email Configuration</h2>
          <p className="text-gray-600">
            Configure SMTP for sending notifications (optional)
          </p>
        </div>
      </div>

      <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
        <p className="text-sm text-yellow-800">
          <strong>This step is optional.</strong> Email notifications will be disabled if you skip this step.
          You can configure email later in the settings.
        </p>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="host" className="block text-sm font-medium text-gray-700 mb-1">
              SMTP Host
            </label>
            <input
              id="host"
              type="text"
              value={config.host}
              onChange={(e) => {
                setConfig({ ...config, host: e.target.value });
                setTestResult(null);
              }}
              placeholder="smtp.example.com"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          <div>
            <label htmlFor="port" className="block text-sm font-medium text-gray-700 mb-1">
              Port
            </label>
            <input
              id="port"
              type="number"
              value={config.port}
              onChange={(e) => {
                setConfig({ ...config, port: parseInt(e.target.value) || 587 });
                setTestResult(null);
              }}
              placeholder="587"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="user" className="block text-sm font-medium text-gray-700 mb-1">
            Username
          </label>
          <input
            id="user"
            type="text"
            value={config.user}
            onChange={(e) => {
              setConfig({ ...config, user: e.target.value });
              setTestResult(null);
            }}
            placeholder="your-email@example.com"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
            Password
          </label>
          <input
            id="password"
            type="password"
            value={config.password}
            onChange={(e) => {
              setConfig({ ...config, password: e.target.value });
              setTestResult(null);
            }}
            placeholder="App password or SMTP password"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div>
          <label htmlFor="from" className="block text-sm font-medium text-gray-700 mb-1">
            From Address
          </label>
          <input
            id="from"
            type="email"
            value={config.from}
            onChange={(e) => {
              setConfig({ ...config, from: e.target.value });
              setTestResult(null);
            }}
            placeholder="noreply@example.com"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <input
            id="secure"
            type="checkbox"
            checked={config.secure}
            onChange={(e) => {
              setConfig({ ...config, secure: e.target.checked });
              setTestResult(null);
            }}
            className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
          />
          <label htmlFor="secure" className="text-sm text-gray-700">
            Use SSL/TLS (for port 465)
          </label>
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

        <div className="flex gap-3">
          <button
            onClick={handleSkip}
            disabled={skipping}
            className="px-4 py-2 border border-gray-300 rounded-lg font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 flex items-center gap-2"
          >
            {skipping ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Skipping...
              </>
            ) : (
              <>
                <SkipForward className="h-4 w-4" />
                Skip
              </>
            )}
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
    </div>
  );
}
