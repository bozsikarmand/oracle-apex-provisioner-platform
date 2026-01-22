import { useState } from 'react';
import { CheckCircle, Loader2, Shield, Server, Mail, UserCircle, ArrowRight } from 'lucide-react';
import { useSetup } from '../../lib/setup';

interface CompleteStepProps {
  onComplete: () => void;
}

export function CompleteStep({ onComplete }: CompleteStepProps) {
  const { status, completeSetup } = useSetup();
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleComplete = async () => {
    setCompleting(true);
    setError(null);

    try {
      await completeSetup();
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete setup');
    }

    setCompleting(false);
  };

  const configuredItems = [
    {
      icon: Shield,
      label: 'Infisical Secrets Manager',
      configured: status?.providers.infisical,
      color: 'purple',
    },
    {
      icon: Server,
      label: 'Proxmox VE Server',
      configured: status?.providers.proxmox,
      color: 'orange',
    },
    {
      icon: Mail,
      label: 'Email Notifications',
      configured: status?.providers.email,
      optional: true,
      color: 'green',
    },
    {
      icon: UserCircle,
      label: 'Admin Account',
      configured: status?.hasAdmin,
      color: 'blue',
    },
  ];

  return (
    <div className="space-y-8">
      <div className="text-center">
        <div className="inline-flex items-center justify-center w-16 h-16 bg-green-100 rounded-full mb-4">
          <CheckCircle className="h-10 w-10 text-green-600" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900">Setup Complete!</h2>
        <p className="mt-2 text-gray-600">
          Your APEX Provisioner Platform is ready to use.
        </p>
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Configuration Summary</h3>
        <ul className="space-y-3">
          {configuredItems.map((item) => (
            <li key={item.label} className="flex items-center gap-3">
              <div
                className={`p-1.5 rounded-lg ${
                  item.configured
                    ? `bg-${item.color}-100`
                    : 'bg-gray-100'
                }`}
              >
                <item.icon
                  className={`h-5 w-5 ${
                    item.configured
                      ? `text-${item.color}-600`
                      : 'text-gray-400'
                  }`}
                />
              </div>
              <span className={item.configured ? 'text-gray-900' : 'text-gray-500'}>
                {item.label}
              </span>
              {item.configured ? (
                <CheckCircle className="h-5 w-5 text-green-500 ml-auto" />
              ) : item.optional ? (
                <span className="text-sm text-gray-400 ml-auto">Skipped</span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
        <h3 className="text-lg font-semibold text-blue-900 mb-2">What's Next?</h3>
        <ul className="space-y-2 text-blue-800">
          <li className="flex items-start gap-2">
            <span className="font-medium">1.</span>
            Log in with your admin credentials
          </li>
          <li className="flex items-start gap-2">
            <span className="font-medium">2.</span>
            Create your first tenant
          </li>
          <li className="flex items-start gap-2">
            <span className="font-medium">3.</span>
            Configure an APEX deployment
          </li>
          <li className="flex items-start gap-2">
            <span className="font-medium">4.</span>
            Start provisioning!
          </li>
        </ul>
      </div>

      {/* Error message */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">
          {error}
        </div>
      )}

      <div className="flex justify-center pt-4">
        <button
          onClick={handleComplete}
          disabled={completing}
          className="px-8 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 text-lg"
        >
          {completing ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Finishing...
            </>
          ) : (
            <>
              Go to Login
              <ArrowRight className="h-5 w-5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
