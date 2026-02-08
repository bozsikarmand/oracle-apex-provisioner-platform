import { useNavigate } from 'react-router-dom';
import { useSetup, SetupStep } from '../lib/setup';
import { Stepper } from '../components/Stepper';
import { WelcomeStep } from './setup/WelcomeStep';
import { SecretsProviderStep } from './setup/SecretsProviderStep';
import { InfisicalStep } from './setup/InfisicalStep';
import { OpenBaoStep } from './setup/OpenBaoStep';
import { ProxmoxStep } from './setup/ProxmoxStep';
import { AuthProviderStep } from './setup/AuthProviderStep';
import { OidcStep } from './setup/OidcStep';
import { EmailStep } from './setup/EmailStep';
import { AdminStep } from './setup/AdminStep';
import { CompleteStep } from './setup/CompleteStep';
import { Loader2 } from 'lucide-react';

// Dynamic steps based on provider selection
const getSteps = (secretsProvider: 'infisical' | 'openbao', authProvider: 'local' | 'oidc') => {
  const steps = [
    { id: 'welcome', label: 'Welcome' },
    { id: 'secrets', label: 'Secrets' },
  ];

  // Add secrets provider step
  if (secretsProvider === 'infisical') {
    steps.push({ id: 'infisical', label: 'Infisical' });
  } else {
    steps.push({ id: 'openbao', label: 'OpenBao' });
  }

  steps.push({ id: 'proxmox', label: 'Proxmox' });
  steps.push({ id: 'auth', label: 'Auth' });

  // Add OIDC step if selected
  if (authProvider === 'oidc') {
    steps.push({ id: 'oidc', label: 'OIDC' });
  }

  steps.push({ id: 'email', label: 'Email' });
  steps.push({ id: 'admin', label: 'Admin' });
  steps.push({ id: 'complete', label: 'Complete' });

  return steps;
};

export default function Setup() {
  const navigate = useNavigate();
  const { status, isLoading, currentStep, setCurrentStep, completeWelcome, secretsProvider, authProvider } = useSetup();

  const STEPS = getSteps(secretsProvider, authProvider);

  const handleWelcomeNext = async () => {
    await completeWelcome();
  };

  const handleBack = () => {
    const stepIndex = STEPS.findIndex((s) => s.id === currentStep);
    if (stepIndex > 0) {
      // Find the previous step that exists in current flow
      for (let i = stepIndex - 1; i >= 0; i--) {
        const prevStep = STEPS[i];
        // Skip provider-specific steps if not selected
        if (prevStep.id === 'infisical' && secretsProvider !== 'infisical') continue;
        if (prevStep.id === 'openbao' && secretsProvider !== 'openbao') continue;
        if (prevStep.id === 'oidc' && authProvider !== 'oidc') continue;
        setCurrentStep(prevStep.id as SetupStep);
        break;
      }
    }
  };

  const handleNext = () => {
    const stepIndex = STEPS.findIndex((s) => s.id === currentStep);
    if (stepIndex < STEPS.length - 1) {
      setCurrentStep(STEPS[stepIndex + 1].id as SetupStep);
    }
  };

  const handleComplete = () => {
    // Redirect to login after setup is complete
    navigate('/login');
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex items-center gap-3 text-gray-500">
          <Loader2 className="h-6 w-6 animate-spin" />
          <span>Loading setup...</span>
        </div>
      </div>
    );
  }

  // If setup is complete, redirect to login
  if (status?.isComplete) {
    navigate('/login');
    return null;
  }

  const renderStep = () => {
    switch (currentStep) {
      case 'welcome':
        return <WelcomeStep onNext={handleWelcomeNext} />;
      case 'secrets':
        return <SecretsProviderStep onNext={handleNext} onBack={handleBack} />;
      case 'infisical':
        return <InfisicalStep onNext={handleNext} onBack={handleBack} />;
      case 'openbao':
        return <OpenBaoStep onNext={handleNext} onBack={handleBack} />;
      case 'proxmox':
        return <ProxmoxStep onNext={handleNext} onBack={handleBack} />;
      case 'auth':
        return <AuthProviderStep onNext={handleNext} onBack={handleBack} />;
      case 'oidc':
        return <OidcStep onNext={handleNext} onBack={handleBack} />;
      case 'email':
        return <EmailStep onNext={handleNext} onBack={handleBack} />;
      case 'admin':
        return <AdminStep onNext={handleNext} onBack={handleBack} />;
      case 'complete':
        return <CompleteStep onComplete={handleComplete} />;
      default:
        return <WelcomeStep onNext={handleWelcomeNext} />;
    }
  };

  // Filter visible steps for stepper display
  const visibleSteps = STEPS.filter((step) => {
    // Always show non-conditional steps
    if (!['infisical', 'openbao', 'oidc'].includes(step.id)) return true;
    // Show based on provider selection
    if (step.id === 'infisical') return secretsProvider === 'infisical';
    if (step.id === 'openbao') return secretsProvider === 'openbao';
    if (step.id === 'oidc') return authProvider === 'oidc';
    return true;
  });

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto">
        {/* Logo/Header */}
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">APEX Provisioner Platform</h1>
          <p className="text-gray-600">Initial Setup</p>
        </div>

        {/* Stepper */}
        <div className="mb-8 overflow-x-auto pb-4">
          <Stepper
            steps={visibleSteps}
            currentStep={currentStep}
            completedSteps={status?.completedSteps || []}
          />
        </div>

        {/* Step Content */}
        <div className="bg-white shadow-lg rounded-xl p-8">
          {renderStep()}
        </div>

        {/* Footer */}
        <div className="text-center mt-8 text-sm text-gray-500">
          Need help?{' '}
          <a
            href="https://github.com/your-repo/apex-provisioner-platform"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:underline"
          >
            View documentation
          </a>
        </div>
      </div>
    </div>
  );
}
