import { Server, Shield, Database, Mail } from 'lucide-react';

interface WelcomeStepProps {
  onNext: () => void;
}

export function WelcomeStep({ onNext }: WelcomeStepProps) {
  return (
    <div className="space-y-8">
      <div className="text-center">
        <h1 className="text-3xl font-bold text-gray-900">Welcome to APEX Provisioner Platform</h1>
        <p className="mt-3 text-lg text-gray-600">
          Let's set up your platform to manage Oracle APEX deployments.
        </p>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
        <h2 className="text-lg font-semibold text-blue-900 mb-4">Before you begin</h2>
        <p className="text-blue-800 mb-4">
          Make sure you have the following information ready:
        </p>
        <ul className="space-y-3">
          <li className="flex items-start gap-3">
            <Shield className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
            <div>
              <span className="font-medium text-blue-900">Infisical Credentials</span>
              <p className="text-sm text-blue-700">
                Machine Identity Client ID and Secret from your Infisical account
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <Server className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
            <div>
              <span className="font-medium text-blue-900">Proxmox API Access</span>
              <p className="text-sm text-blue-700">
                API endpoint URL and API token for your Proxmox VE server
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <Mail className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
            <div>
              <span className="font-medium text-blue-900">Email Settings (Optional)</span>
              <p className="text-sm text-blue-700">
                SMTP server details for sending notifications
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <Database className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
            <div>
              <span className="font-medium text-blue-900">Admin Account</span>
              <p className="text-sm text-blue-700">
                Choose a secure email and password for the admin account
              </p>
            </div>
          </li>
        </ul>
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">What you'll be able to do</h2>
        <ul className="space-y-2 text-gray-700">
          <li className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            Create and manage tenants for multi-tenant deployments
          </li>
          <li className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            Deploy Oracle APEX environments with a few clicks
          </li>
          <li className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            Automatically generate and store secrets securely
          </li>
          <li className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            Monitor job progress in real-time
          </li>
          <li className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            Track provisioned infrastructure resources
          </li>
        </ul>
      </div>

      <div className="flex justify-end pt-4">
        <button
          onClick={onNext}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors"
        >
          Get Started
        </button>
      </div>
    </div>
  );
}
