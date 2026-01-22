import { Check } from 'lucide-react';

interface Step {
  id: string;
  label: string;
}

interface StepperProps {
  steps: Step[];
  currentStep: string;
  completedSteps: string[];
}

export function Stepper({ steps, currentStep, completedSteps }: StepperProps) {
  const currentIndex = steps.findIndex((s) => s.id === currentStep);

  return (
    <nav aria-label="Progress">
      <ol className="flex items-center">
        {steps.map((step, index) => {
          const isCompleted = completedSteps.includes(step.id);
          const isCurrent = step.id === currentStep;
          const isPast = index < currentIndex || isCompleted;

          return (
            <li
              key={step.id}
              className={`relative ${index !== steps.length - 1 ? 'pr-8 sm:pr-20 flex-1' : ''}`}
            >
              <div className="flex items-center">
                {/* Step circle */}
                <div
                  className={`
                    relative flex h-8 w-8 items-center justify-center rounded-full
                    ${isCompleted
                      ? 'bg-blue-600'
                      : isCurrent
                        ? 'border-2 border-blue-600 bg-white'
                        : 'border-2 border-gray-300 bg-white'
                    }
                  `}
                >
                  {isCompleted ? (
                    <Check className="h-5 w-5 text-white" />
                  ) : (
                    <span
                      className={`text-sm font-medium ${
                        isCurrent ? 'text-blue-600' : 'text-gray-500'
                      }`}
                    >
                      {index + 1}
                    </span>
                  )}
                </div>

                {/* Step label */}
                <span
                  className={`ml-3 text-sm font-medium ${
                    isCurrent ? 'text-blue-600' : isPast ? 'text-gray-900' : 'text-gray-500'
                  }`}
                >
                  {step.label}
                </span>

                {/* Connector line */}
                {index !== steps.length - 1 && (
                  <div className="absolute top-4 left-8 -ml-px mt-0.5 h-0.5 w-full sm:w-20">
                    <div
                      className={`h-full ${
                        isPast || isCompleted ? 'bg-blue-600' : 'bg-gray-300'
                      }`}
                    />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
