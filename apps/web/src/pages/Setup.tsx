import { useNavigate } from 'react-router-dom';
import { useSetup, SetupStep } from '../lib/setup';
import { Stepper } from '../components/Stepper';
import { WelcomeStep } from './setup/WelcomeStep';
import { InfisicalStep } from './setup/InfisicalStep';
import { ProxmoxStep } from './setup/ProxmoxStep';
import { EmailStep } from './setup/EmailStep';
import { AdminStep } from './setup/AdminStep';
import { CompleteStep } from './setup/CompleteStep';
import { Loader2 } from 'lucide-react';

const STEPS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'infisical', label: 'Infisical' },
  { id: 'proxmox', label: 'Proxmox' },
  { id: 'email', label: 'Email' },
  { id: 'admin', label: 'Admin' },
  { id: 'complete', label: 'Complete' },
];

export default function Setup() {
  const navigate = useNavigate();
  const { status, isLoading, currentStep, setCurrentStep, completeWelcome } = useSetup();

  const handleWelcomeNext = async () => {
    await completeWelcome();
  };

  const handleBack = () => {
    const stepIndex = STEPS.findIndex((s) => s.id === currentStep);
    if (stepIndex > 0) {
      setCurrentStep(STEPS[stepIndex - 1].id as SetupStep);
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
      case 'infisical':
        return <InfisicalStep onNext={handleNext} onBack={handleBack} />;
      case 'proxmox':
        return <ProxmoxStep onNext={handleNext} onBack={handleBack} />;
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
            steps={STEPS}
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
