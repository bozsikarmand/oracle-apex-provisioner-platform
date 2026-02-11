import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Rocket, CheckCircle, ArrowRight, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';

interface FormData {
  workspaceName: string;
  plan: 'LITE' | 'FULL';
  requestedSubdomain: string;
}

const steps = ['Workspace Name', 'Plan', 'Review'];

export default function WorkspaceOrder() {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormData>({
    workspaceName: '',
    plan: 'LITE',
    requestedSubdomain: '',
  });
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const toast = useToast();

  const submitMutation = useMutation({
    mutationFn: () => api.post('/workspace-requests', {
      workspaceName: form.workspaceName,
      plan: form.plan,
      requestedSubdomain: form.requestedSubdomain || undefined,
    }),
    onSuccess: () => {
      toast.success('Workspace request submitted! An admin will review it shortly.');
      navigate('/my-workspaces');
    },
    onError: (err: Error) => {
      setError(err.message);
      toast.error(err.message);
    },
  });

  const validateStep = () => {
    setError('');
    if (step === 0) {
      if (!form.workspaceName) {
        setError('Workspace name is required');
        return false;
      }
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(form.workspaceName)) {
        setError('Must start with a letter, only letters/numbers/underscores');
        return false;
      }
      if (form.workspaceName.length > 30) {
        setError('Maximum 30 characters');
        return false;
      }
    }
    return true;
  };

  const nextStep = () => {
    if (validateStep()) setStep(step + 1);
  };

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Request New Workspace</h1>
        <p className="text-gray-500 mt-1">Request an Oracle APEX workspace on our shared infrastructure</p>
      </div>

      {/* Step indicators */}
      <div className="flex items-center gap-2 mb-8">
        {steps.map((label, i) => (
          <div key={label} className="flex items-center gap-2">
            <div className={`flex items-center justify-center w-8 h-8 rounded-full text-sm font-medium ${
              i < step ? 'bg-green-500 text-white' : i === step ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-500'
            }`}>
              {i < step ? <CheckCircle size={16} /> : i + 1}
            </div>
            <span className={`text-sm ${i === step ? 'font-medium text-gray-900' : 'text-gray-500'}`}>{label}</span>
            {i < steps.length - 1 && <ArrowRight size={16} className="text-gray-300 mx-2" />}
          </div>
        ))}
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-lg text-sm">{error}</div>
        )}

        {/* Step 0: Workspace Name */}
        {step === 0 && (
          <div>
            <h2 className="text-lg font-semibold mb-4">Choose a Workspace Name</h2>
            <p className="text-sm text-gray-500 mb-4">
              This will be used as your Oracle schema name and APEX workspace identifier.
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Workspace Name</label>
              <input
                type="text"
                value={form.workspaceName}
                onChange={(e) => setForm({ ...form, workspaceName: e.target.value })}
                placeholder="e.g. MY_APP"
                maxLength={30}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <p className="text-xs text-gray-400 mt-1">Letters, numbers, underscores. Max 30 chars.</p>
            </div>
            <div className="mt-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Custom Subdomain (optional)</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={form.requestedSubdomain}
                  onChange={(e) => setForm({ ...form, requestedSubdomain: e.target.value.toLowerCase() })}
                  placeholder="myapp"
                  maxLength={30}
                  className="w-48 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                <span className="text-sm text-gray-500">.apex.armands.dev</span>
              </div>
            </div>
          </div>
        )}

        {/* Step 1: Plan Selection */}
        {step === 1 && (
          <div>
            <h2 className="text-lg font-semibold mb-4">Select Your Plan</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                onClick={() => setForm({ ...form, plan: 'LITE' })}
                className={`p-6 border-2 rounded-lg text-left transition-colors ${
                  form.plan === 'LITE' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <h3 className="text-lg font-semibold">Lite</h3>
                <p className="text-sm text-gray-500 mt-2">Empty workspace with basic schema and privileges.</p>
                <ul className="mt-3 space-y-1 text-sm text-gray-600">
                  <li>Oracle schema with standard grants</li>
                  <li>APEX workspace + developer account</li>
                  <li>Path-based ORDS access</li>
                </ul>
              </button>
              <button
                onClick={() => setForm({ ...form, plan: 'FULL' })}
                className={`p-6 border-2 rounded-lg text-left transition-colors ${
                  form.plan === 'FULL' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <h3 className="text-lg font-semibold">Full</h3>
                <p className="text-sm text-gray-500 mt-2">Everything in Lite plus shared libraries.</p>
                <ul className="mt-3 space-y-1 text-sm text-gray-600">
                  <li>Everything in Lite</li>
                  <li>LIB + LIB_LOG schemas</li>
                  <li>13 PL/SQL packages</li>
                  <li>Java class access</li>
                </ul>
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Review & Submit */}
        {step === 2 && (
          <div>
            <h2 className="text-lg font-semibold mb-4">Review Your Request</h2>
            <dl className="space-y-3">
              <div className="flex justify-between py-2 border-b">
                <dt className="text-sm text-gray-500">Workspace Name</dt>
                <dd className="text-sm font-medium text-gray-900">{form.workspaceName}</dd>
              </div>
              <div className="flex justify-between py-2 border-b">
                <dt className="text-sm text-gray-500">Plan</dt>
                <dd className="text-sm font-medium text-gray-900">{form.plan}</dd>
              </div>
              {form.requestedSubdomain && (
                <div className="flex justify-between py-2 border-b">
                  <dt className="text-sm text-gray-500">Custom Subdomain</dt>
                  <dd className="text-sm font-medium text-gray-900">{form.requestedSubdomain}.apex.armands.dev</dd>
                </div>
              )}
            </dl>
            <p className="mt-4 text-sm text-gray-500">
              After submission, an administrator will review your request. You will be notified once it is approved.
            </p>
          </div>
        )}

        {/* Navigation */}
        <div className="flex justify-between mt-6 pt-4 border-t">
          <button
            onClick={() => step > 0 ? setStep(step - 1) : navigate('/my-workspaces')}
            className="flex items-center gap-1 px-4 py-2 text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft size={16} /> {step > 0 ? 'Back' : 'Cancel'}
          </button>
          {step < steps.length - 1 ? (
            <button
              onClick={nextStep}
              className="flex items-center gap-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              Next <ArrowRight size={16} />
            </button>
          ) : (
            <button
              onClick={() => submitMutation.mutate()}
              disabled={submitMutation.isPending}
              className="flex items-center gap-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
            >
              <Rocket size={16} /> {submitMutation.isPending ? 'Submitting...' : 'Submit Request'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
