import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Database,
  Server,
  Globe,
  Settings,
  ChevronRight,
  ChevronLeft,
  Check,
  Rocket,
  Layers,
  Network,
  Shield,
  Play,
  Search,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Loader2,
  HardDrive,
  Cpu,
  MemoryStick,
} from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';

// Types
interface Tenant {
  id: string;
  name: string;
  email: string;
  status: string;
  secretProvider: string;
}

interface DeploymentOption {
  value: string;
  label: string;
  description: string;
}

interface DeploymentOptions {
  architectures: DeploymentOption[];
  ordsServerTypes: DeploymentOption[];
  oracleVersions: DeploymentOption[];
  oracleEditions: DeploymentOption[];
  apexVersions: Array<{ value: string; label: string }>;
}

interface ApexDeployment {
  id: string;
  tenantId: string;
  architecture: string;
  ordsServerType: string;
  oracleVersion: string;
  oracleEdition: string;
  apexVersion: string;
  status: string;
  domain: string | null;
  workspaceName: string | null;
}

// VM Analysis types from deployment planner
interface VMAnalysis {
  vmid: number;
  name: string;
  node: string;
  status: string;
  specs: {
    cpus: number;
    memory: number;
    disk: number;
  };
  suitableFor: string[];
  issues: string[];
  score: number;
}

interface DeploymentPlan {
  architecture: 'all-in-one' | 'separate';
  existingVMs: {
    vmid: number;
    name: string;
    role: string | null;
    canBeConfigured: boolean;
    reason?: string;
  }[];
  newVMs: {
    role: string;
    specs: { cpus: number; memory: number; disk: number };
  }[];
  configurationNeeded: {
    vmid: number;
    actions: string[];
  }[];
}

type WizardStep = 'tenant' | 'architecture' | 'vmdetection' | 'components' | 'network' | 'features' | 'review';
const STEPS: WizardStep[] = ['tenant', 'architecture', 'vmdetection', 'components', 'network', 'features', 'review'];

const STEP_LABELS: Record<WizardStep, string> = {
  tenant: 'Tenant',
  architecture: 'Architecture',
  vmdetection: 'VM Detection',
  components: 'Components',
  network: 'Network',
  features: 'Features',
  review: 'Review',
};

export default function ApexDeployment() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [currentStep, setCurrentStep] = useState<WizardStep>('tenant');
  const [formData, setFormData] = useState<Record<string, any>>({
    architecture: 'MULTI_VM',
    ordsServerType: 'TOMCAT',
    oracleVersion: 'ORACLE_26AI',
    oracleEdition: 'free',
    apexVersion: '24.2',
    ordsVersion: '25.1',
    tomcatVersion: '9.0.113',
    dbSource: 'NEW',
    webSource: 'NEW',
    proxySource: 'NEW',
    privateNetworkBridge: 'vmbr1',
    privateNetworkSubnet: '192.168.100.0/24',
    vmNamePrefix: 'apex-prod',
    useCloudflare: true,
    enableLandingPage: false,
    warpAccessEnabled: false,
    enableLibSchema: false,
    enablePortfolioApi: false,
    dbCores: 4,
    dbMemory: 16384,
    dbDisk: 50,
    dbDataDisk: 100,
    webCores: 2,
    webMemory: 4096,
    webDisk: 30,
    proxyCores: 1,
    proxyMemory: 1024,
    proxyDisk: 20,
    // VM selection for roles
    selectedDbVm: null as number | null,
    selectedWebVm: null as number | null,
    selectedProxyVm: null as number | null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deploymentPlan, setDeploymentPlan] = useState<DeploymentPlan | null>(null);

  // Queries
  const { data: options } = useQuery<DeploymentOptions>({
    queryKey: ['apex-options'],
    queryFn: () => api.get('/apex/options'),
  });

  const { data: tenants } = useQuery<Tenant[]>({
    queryKey: ['tenants'],
    queryFn: () => api.get('/tenants'),
  });

  const { data: existingDeployment, refetch: refetchDeployment } = useQuery<ApexDeployment>({
    queryKey: ['apex-deployment', formData.tenantId],
    queryFn: () => api.get(`/apex/deployment/${formData.tenantId}`),
    enabled: !!formData.tenantId,
    retry: false,
  });

  // VM Analysis query - enabled when on vmdetection step
  const { data: vmAnalyses, isLoading: isLoadingVMs, refetch: refetchVMs } = useQuery<VMAnalysis[]>({
    queryKey: ['vm-analyses'],
    queryFn: () => api.get('/apex/plan/analyze'),
    enabled: currentStep === 'vmdetection',
    staleTime: 30000,
  });

  // Create deployment plan mutation
  const createPlanMutation = useMutation({
    mutationFn: async (data: { architecture: string; selectedVMs: Record<string, number | null> }): Promise<DeploymentPlan> =>
      api.post('/apex/plan', data) as Promise<DeploymentPlan>,
    onSuccess: (plan: DeploymentPlan) => {
      setDeploymentPlan(plan);
      toast.success('Deployment plan created');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to create deployment plan');
    },
  });

  // Mutations
  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/apex/deployment', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['apex-deployment'] });
      toast.success('APEX deployment configured successfully');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to create deployment');
    },
  });

  const deployMutation = useMutation({
    mutationFn: ({ tenantId, deployType }: { tenantId: string; deployType: string }) =>
      api.post(`/apex/deployment/${tenantId}/deploy`, { deployType }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      toast.success('APEX deployment started! Check Jobs page for progress.');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to start deployment');
    },
  });

  // Filter active tenants
  const activeTenants = tenants?.filter((t) => t.status === 'ACTIVE') || [];

  // Update field
  const updateField = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  // Validate step
  const validateStep = (step: WizardStep): boolean => {
    const newErrors: Record<string, string> = {};

    switch (step) {
      case 'tenant':
        if (!formData.tenantId) {
          newErrors.tenantId = 'Please select a tenant';
        }
        break;

      case 'components':
        if (formData.dbSource === 'EXISTING' && !formData.dbHostname) {
          newErrors.dbHostname = 'Database hostname is required';
        }
        if (formData.webSource === 'EXISTING' && !formData.webOrdsEndpoint) {
          newErrors.webOrdsEndpoint = 'ORDS endpoint is required';
        }
        if (formData.proxySource === 'EXISTING' && !formData.proxySharedIp) {
          newErrors.proxySharedIp = 'Shared proxy IP is required';
        }
        break;

      case 'network':
        if (!formData.privateNetworkSubnet) {
          newErrors.privateNetworkSubnet = 'Subnet is required';
        }
        if (!formData.vmNamePrefix) {
          newErrors.vmNamePrefix = 'VM name prefix is required';
        }
        break;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Navigation
  const nextStep = () => {
    if (!validateStep(currentStep)) return;
    const idx = STEPS.indexOf(currentStep);
    if (idx < STEPS.length - 1) {
      setCurrentStep(STEPS[idx + 1]);
    }
  };

  const prevStep = () => {
    const idx = STEPS.indexOf(currentStep);
    if (idx > 0) {
      setCurrentStep(STEPS[idx - 1]);
    }
  };

  // Submit
  const handleSubmit = () => {
    if (!validateStep('review')) return;

    const payload = {
      tenantId: formData.tenantId,
      architecture: formData.architecture,
      ordsServerType: formData.ordsServerType,
      oracleVersion: formData.oracleVersion,
      oracleEdition: formData.oracleEdition,
      apexVersion: formData.apexVersion,
      ordsVersion: formData.ordsVersion,
      tomcatVersion: formData.tomcatVersion,
      privateNetworkBridge: formData.privateNetworkBridge,
      privateNetworkSubnet: formData.privateNetworkSubnet,
      vmNamePrefix: formData.vmNamePrefix,
      domain: formData.domain || null,
      useCloudflare: formData.useCloudflare,
      cloudflareTunnelToken: formData.cloudflareTunnelToken || null,
      enableLandingPage: formData.enableLandingPage,
      warpAccessEnabled: formData.warpAccessEnabled,
      workspaceName: formData.workspaceName || null,
      adminEmail: formData.adminEmail || null,
      enableLibSchema: formData.enableLibSchema,
      enablePortfolioApi: formData.enablePortfolioApi,
      dbConfig: {
        source: formData.selectedDbVm ? 'EXISTING_VM' : formData.dbSource,
        existingVmId: formData.selectedDbVm || null,
        vmCores: formData.dbCores,
        vmMemoryMb: formData.dbMemory,
        vmDiskGb: formData.dbDisk,
        vmDataDiskGb: formData.dbDataDisk,
        ipAddress: formData.dbIp || null,
        hostname: formData.dbHostname || null,
        port: formData.dbPort || 1521,
        serviceName: formData.dbService || null,
      },
      webConfig: {
        source: formData.selectedWebVm ? 'EXISTING_VM' : formData.webSource,
        existingVmId: formData.selectedWebVm || null,
        vmCores: formData.webCores,
        vmMemoryMb: formData.webMemory,
        vmDiskGb: formData.webDisk,
        ipAddress: formData.webIp || null,
        ordsEndpoint: formData.webOrdsEndpoint || null,
      },
      proxyConfig: {
        source: formData.selectedProxyVm ? 'EXISTING_VM' : formData.proxySource,
        existingVmId: formData.selectedProxyVm || null,
        vmCores: formData.proxyCores,
        vmMemoryMb: formData.proxyMemory,
        vmDiskGb: formData.proxyDisk,
        ipAddress: formData.proxyIp || null,
        useSharedProxy: formData.proxySource === 'EXISTING',
        sharedProxyIp: formData.proxySharedIp || null,
      },
    };

    createMutation.mutate(payload);
  };

  // Deploy
  const handleDeploy = (deployType: string) => {
    if (!formData.tenantId) return;
    deployMutation.mutate({ tenantId: formData.tenantId, deployType });
  };

  const stepIndex = STEPS.indexOf(currentStep);

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Oracle APEX Deployment</h1>
        {existingDeployment && (
          <span
            className={`px-3 py-1 rounded-full text-sm font-medium ${
              existingDeployment.status === 'RUNNING'
                ? 'bg-green-100 text-green-800'
                : existingDeployment.status === 'DEPLOYING'
                ? 'bg-yellow-100 text-yellow-800'
                : existingDeployment.status === 'ERROR'
                ? 'bg-red-100 text-red-800'
                : 'bg-gray-100 text-gray-800'
            }`}
          >
            {existingDeployment.status}
          </span>
        )}
      </div>

      {/* Progress Steps */}
      <div className="flex items-center justify-between mb-8 px-4">
        {STEPS.map((step, idx) => (
          <div key={step} className="flex items-center">
            <button
              onClick={() => idx < stepIndex && setCurrentStep(step)}
              disabled={idx > stepIndex}
              className={`flex flex-col items-center ${idx <= stepIndex ? 'cursor-pointer' : 'cursor-not-allowed'}`}
            >
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                  idx < stepIndex
                    ? 'bg-green-500 text-white'
                    : idx === stepIndex
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-200 text-gray-500'
                }`}
              >
                {idx < stepIndex ? <Check size={18} /> : idx + 1}
              </div>
              <span className={`mt-2 text-xs ${idx === stepIndex ? 'text-blue-600 font-medium' : 'text-gray-500'}`}>
                {STEP_LABELS[step]}
              </span>
            </button>
            {idx < STEPS.length - 1 && (
              <div className={`w-16 h-1 mx-2 mt-[-20px] ${idx < stepIndex ? 'bg-green-500' : 'bg-gray-200'}`} />
            )}
          </div>
        ))}
      </div>

      {/* Step Content */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        {currentStep === 'tenant' && (
          <TenantStep
            tenants={activeTenants}
            value={formData.tenantId}
            onChange={(v) => updateField('tenantId', v)}
            error={errors.tenantId}
            existingDeployment={existingDeployment}
          />
        )}

        {currentStep === 'architecture' && (
          <ArchitectureStep options={options} formData={formData} onChange={updateField} />
        )}

        {currentStep === 'vmdetection' && (
          <VMDetectionStep
            vmAnalyses={vmAnalyses || []}
            isLoading={isLoadingVMs}
            formData={formData}
            onChange={updateField}
            deploymentPlan={deploymentPlan}
            onRefresh={() => refetchVMs()}
            onCreatePlan={() => {
              createPlanMutation.mutate({
                architecture: formData.architecture === 'MULTI_VM' ? 'separate' : 'all-in-one',
                selectedVMs: {
                  db: formData.selectedDbVm,
                  web: formData.selectedWebVm,
                  proxy: formData.selectedProxyVm,
                },
              });
            }}
            isPlanningPending={createPlanMutation.isPending}
          />
        )}

        {currentStep === 'components' && (
          <ComponentsStep formData={formData} onChange={updateField} errors={errors} />
        )}

        {currentStep === 'network' && (
          <NetworkStep formData={formData} onChange={updateField} errors={errors} />
        )}

        {currentStep === 'features' && <FeaturesStep formData={formData} onChange={updateField} />}

        {currentStep === 'review' && (
          <ReviewStep
            formData={formData}
            options={options}
            tenants={activeTenants}
            existingDeployment={existingDeployment}
            onDeploy={handleDeploy}
            isDeploying={deployMutation.isPending}
          />
        )}
      </div>

      {/* Navigation */}
      <div className="flex justify-between">
        <button
          onClick={prevStep}
          disabled={stepIndex === 0}
          className="flex items-center gap-2 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <ChevronLeft size={20} />
          Previous
        </button>

        {currentStep === 'review' ? (
          <button
            onClick={handleSubmit}
            disabled={createMutation.isPending || !!existingDeployment}
            className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Settings size={20} />
            {createMutation.isPending ? 'Saving...' : existingDeployment ? 'Already Configured' : 'Save Configuration'}
          </button>
        ) : (
          <button
            onClick={nextStep}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            Next
            <ChevronRight size={20} />
          </button>
        )}
      </div>
    </div>
  );
}

// ============================================
// Step Components
// ============================================

function TenantStep({
  tenants,
  value,
  onChange,
  error,
  existingDeployment,
}: {
  tenants: Tenant[];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  existingDeployment?: ApexDeployment;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-2">Select Tenant</h2>
      <p className="text-gray-600 mb-6">Choose which tenant to configure APEX deployment for.</p>

      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Tenant <span className="text-red-500">*</span>
        </label>
        <select
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          className={`block w-full rounded-md shadow-sm focus:ring-2 ${
            error ? 'border-red-300 focus:border-red-500 focus:ring-red-500' : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
          }`}
        >
          <option value="">Select a tenant...</option>
          {tenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.email})
            </option>
          ))}
        </select>
        {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      </div>

      {existingDeployment && (
        <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="flex items-center gap-2 text-blue-800 font-medium mb-2">
            <Settings size={18} />
            Existing Configuration Found
          </div>
          <div className="text-sm text-blue-700 space-y-1">
            <p>Architecture: {existingDeployment.architecture}</p>
            <p>Oracle: {existingDeployment.oracleVersion} ({existingDeployment.oracleEdition})</p>
            <p>APEX: {existingDeployment.apexVersion}</p>
            <p>Status: {existingDeployment.status}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function ArchitectureStep({
  options,
  formData,
  onChange,
}: {
  options?: DeploymentOptions;
  formData: Record<string, any>;
  onChange: (field: string, value: any) => void;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-2">Architecture & Versions</h2>
      <p className="text-gray-600 mb-6">Select deployment architecture and software versions.</p>

      {/* Architecture */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">Deployment Architecture</label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {options?.architectures.map((arch) => (
            <OptionCard
              key={arch.value}
              icon={arch.value === 'SINGLE_VM' ? <Server size={24} /> : <Layers size={24} />}
              label={arch.label}
              description={arch.description}
              selected={formData.architecture === arch.value}
              onClick={() => onChange('architecture', arch.value)}
            />
          ))}
        </div>
      </div>

      {/* ORDS Server Type */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">ORDS Server Type</label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {options?.ordsServerTypes.map((type) => (
            <OptionCard
              key={type.value}
              icon={<Settings size={24} />}
              label={type.label}
              description={type.description}
              selected={formData.ordsServerType === type.value}
              onClick={() => onChange('ordsServerType', type.value)}
            />
          ))}
        </div>
      </div>

      {/* Versions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Oracle Version</label>
          <select
            value={formData.oracleVersion}
            onChange={(e) => onChange('oracleVersion', e.target.value)}
            className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
          >
            {options?.oracleVersions.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label} - {v.description}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Oracle Edition</label>
          <select
            value={formData.oracleEdition}
            onChange={(e) => onChange('oracleEdition', e.target.value)}
            className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
          >
            {options?.oracleEditions.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label} - {v.description}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">APEX Version</label>
          <select
            value={formData.apexVersion}
            onChange={(e) => onChange('apexVersion', e.target.value)}
            className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
          >
            {options?.apexVersions.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

function VMDetectionStep({
  vmAnalyses,
  isLoading,
  formData,
  onChange,
  deploymentPlan,
  onRefresh,
  onCreatePlan,
  isPlanningPending,
}: {
  vmAnalyses: VMAnalysis[];
  isLoading: boolean;
  formData: Record<string, any>;
  onChange: (field: string, value: any) => void;
  deploymentPlan: DeploymentPlan | null;
  onRefresh: () => void;
  onCreatePlan: () => void;
  isPlanningPending: boolean;
}) {
  const roles = formData.architecture === 'MULTI_VM'
    ? ['db', 'web', 'proxy']
    : ['all-in-one'];

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'db': return 'Database';
      case 'web': return 'Web Server (ORDS)';
      case 'proxy': return 'Reverse Proxy';
      case 'all-in-one': return 'All-in-One';
      default: return role;
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'db': return <Database size={18} />;
      case 'web': return <Globe size={18} />;
      case 'proxy': return <Shield size={18} />;
      default: return <Server size={18} />;
    }
  };

  const getSelectedVmKey = (role: string) => {
    switch (role) {
      case 'db': return 'selectedDbVm';
      case 'web': return 'selectedWebVm';
      case 'proxy': return 'selectedProxyVm';
      default: return 'selectedDbVm';
    }
  };

  const getSuitableVMs = (role: string) => {
    return vmAnalyses.filter(vm => vm.suitableFor.includes(role));
  };

  const formatMemory = (mb: number) => {
    if (mb >= 1024) {
      return `${(mb / 1024).toFixed(1)} GB`;
    }
    return `${mb} MB`;
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-lg font-semibold">VM Detection</h2>
        <button
          onClick={onRefresh}
          disabled={isLoading}
          className="flex items-center gap-2 px-3 py-1.5 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50"
        >
          {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
          Scan Proxmox
        </button>
      </div>
      <p className="text-gray-600 mb-6">
        Select existing VMs to use for each role, or leave unselected to create new VMs.
      </p>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="flex items-center gap-3 text-gray-500">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span>Scanning Proxmox for existing VMs...</span>
          </div>
        </div>
      ) : vmAnalyses.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          <Server size={48} className="mx-auto mb-4 opacity-50" />
          <p>No VMs found in Proxmox.</p>
          <p className="text-sm mt-2">New VMs will be created for all components.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Role Selection */}
          {roles.map(role => {
            const suitableVMs = getSuitableVMs(role);
            const selectedVmId = formData[getSelectedVmKey(role)];
            const selectedVM = vmAnalyses.find(vm => vm.vmid === selectedVmId);

            return (
              <div key={role} className="border rounded-lg p-4">
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-blue-600">{getRoleIcon(role)}</span>
                  <h3 className="font-medium">{getRoleLabel(role)}</h3>
                  {selectedVM && (
                    <span className="ml-auto text-sm text-green-600 flex items-center gap-1">
                      <CheckCircle size={14} />
                      Using existing VM
                    </span>
                  )}
                  {!selectedVM && (
                    <span className="ml-auto text-sm text-gray-500 flex items-center gap-1">
                      <AlertTriangle size={14} />
                      Will create new VM
                    </span>
                  )}
                </div>

                <div className="mb-4">
                  <select
                    value={selectedVmId || ''}
                    onChange={(e) => onChange(getSelectedVmKey(role), e.target.value ? parseInt(e.target.value) : null)}
                    className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                  >
                    <option value="">Create new VM</option>
                    {suitableVMs.length > 0 && (
                      <optgroup label="Suitable VMs">
                        {suitableVMs.map(vm => (
                          <option key={vm.vmid} value={vm.vmid}>
                            {vm.name} (ID: {vm.vmid}) - {vm.specs.cpus} CPU, {formatMemory(vm.specs.memory)}, {vm.specs.disk}GB
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {vmAnalyses.filter(vm => !vm.suitableFor.includes(role)).length > 0 && (
                      <optgroup label="Other VMs (may need configuration)">
                        {vmAnalyses.filter(vm => !vm.suitableFor.includes(role)).map(vm => (
                          <option key={vm.vmid} value={vm.vmid}>
                            {vm.name} (ID: {vm.vmid}) - {vm.specs.cpus} CPU, {formatMemory(vm.specs.memory)}, {vm.specs.disk}GB
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {selectedVM && (
                  <div className="bg-gray-50 rounded-lg p-3">
                    <div className="grid grid-cols-3 gap-4 text-sm">
                      <div className="flex items-center gap-2">
                        <Cpu size={14} className="text-gray-400" />
                        <span>{selectedVM.specs.cpus} cores</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <MemoryStick size={14} className="text-gray-400" />
                        <span>{formatMemory(selectedVM.specs.memory)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <HardDrive size={14} className="text-gray-400" />
                        <span>{selectedVM.specs.disk} GB</span>
                      </div>
                    </div>
                    {selectedVM.issues.length > 0 && (
                      <div className="mt-3 pt-3 border-t">
                        <div className="text-sm text-amber-600">
                          <span className="font-medium">Configuration needed:</span>
                          <ul className="list-disc list-inside mt-1">
                            {selectedVM.issues.map((issue, idx) => (
                              <li key={idx}>{issue}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!selectedVM && suitableVMs.length > 0 && (
                  <div className="text-sm text-blue-600 bg-blue-50 p-3 rounded-lg">
                    <span className="font-medium">Recommendation:</span> {suitableVMs.length} suitable VM(s) found.
                    Consider using "{suitableVMs[0].name}" to avoid creating new infrastructure.
                  </div>
                )}
              </div>
            );
          })}

          {/* Summary */}
          <div className="border-t pt-6">
            <h3 className="font-medium mb-4">Deployment Summary</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                <div className="flex items-center gap-2 text-green-700 font-medium mb-2">
                  <CheckCircle size={18} />
                  Existing VMs to Use
                </div>
                <ul className="text-sm text-green-600">
                  {roles.map(role => {
                    const selectedVmId = formData[getSelectedVmKey(role)];
                    const selectedVM = vmAnalyses.find(vm => vm.vmid === selectedVmId);
                    if (selectedVM) {
                      return (
                        <li key={role} className="flex justify-between">
                          <span>{getRoleLabel(role)}:</span>
                          <span>{selectedVM.name}</span>
                        </li>
                      );
                    }
                    return null;
                  }).filter(Boolean)}
                  {roles.every(role => !formData[getSelectedVmKey(role)]) && (
                    <li className="text-gray-500 italic">None selected</li>
                  )}
                </ul>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <div className="flex items-center gap-2 text-blue-700 font-medium mb-2">
                  <Server size={18} />
                  New VMs to Create
                </div>
                <ul className="text-sm text-blue-600">
                  {roles.map(role => {
                    const selectedVmId = formData[getSelectedVmKey(role)];
                    if (!selectedVmId) {
                      return (
                        <li key={role}>{getRoleLabel(role)}</li>
                      );
                    }
                    return null;
                  }).filter(Boolean)}
                  {roles.every(role => formData[getSelectedVmKey(role)]) && (
                    <li className="text-gray-500 italic">None (using all existing)</li>
                  )}
                </ul>
              </div>
            </div>
          </div>

          {/* Generate Plan Button */}
          <div className="flex justify-center pt-4">
            <button
              onClick={onCreatePlan}
              disabled={isPlanningPending}
              className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {isPlanningPending ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  Generating Plan...
                </>
              ) : (
                <>
                  <Settings size={18} />
                  Generate Deployment Plan
                </>
              )}
            </button>
          </div>

          {/* Deployment Plan Display */}
          {deploymentPlan && (
            <div className="mt-6 border-t pt-6">
              <h3 className="font-medium mb-4 flex items-center gap-2">
                <Check size={18} className="text-green-600" />
                Deployment Plan Ready
              </h3>
              <div className="bg-gray-50 rounded-lg p-4 text-sm">
                <div className="space-y-2">
                  <p><span className="font-medium">Architecture:</span> {deploymentPlan.architecture}</p>
                  <p><span className="font-medium">Existing VMs to use:</span> {deploymentPlan.existingVMs.filter(v => v.role).length}</p>
                  <p><span className="font-medium">New VMs to create:</span> {deploymentPlan.newVMs.length}</p>
                  {deploymentPlan.configurationNeeded.length > 0 && (
                    <p><span className="font-medium">VMs needing configuration:</span> {deploymentPlan.configurationNeeded.length}</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ComponentsStep({
  formData,
  onChange,
  errors,
}: {
  formData: Record<string, any>;
  onChange: (field: string, value: any) => void;
  errors: Record<string, string>;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-2">Component Configuration</h2>
      <p className="text-gray-600 mb-6">Configure each component: provision new or use existing infrastructure.</p>

      {/* Database */}
      <ComponentConfig
        title="Database"
        icon={<Database size={20} />}
        source={formData.dbSource}
        onSourceChange={(v) => onChange('dbSource', v)}
        newConfig={
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <InputField label="CPU Cores" type="number" value={formData.dbCores} onChange={(v) => onChange('dbCores', v)} />
            <InputField label="Memory (MB)" type="number" value={formData.dbMemory} onChange={(v) => onChange('dbMemory', v)} />
            <InputField label="OS Disk (GB)" type="number" value={formData.dbDisk} onChange={(v) => onChange('dbDisk', v)} />
            <InputField label="Data Disk (GB)" type="number" value={formData.dbDataDisk} onChange={(v) => onChange('dbDataDisk', v)} />
            <InputField label="IP Address" value={formData.dbIp || ''} onChange={(v) => onChange('dbIp', v)} placeholder="Auto-assign" />
          </div>
        }
        existingConfig={
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <InputField
              label="Hostname"
              value={formData.dbHostname || ''}
              onChange={(v) => onChange('dbHostname', v)}
              error={errors.dbHostname}
              required
            />
            <InputField label="Port" type="number" value={formData.dbPort || 1521} onChange={(v) => onChange('dbPort', v)} />
            <InputField label="Service Name" value={formData.dbService || ''} onChange={(v) => onChange('dbService', v)} placeholder="FREEPDB1" />
          </div>
        }
      />

      {/* Web */}
      <ComponentConfig
        title="Web Server (ORDS)"
        icon={<Globe size={20} />}
        source={formData.webSource}
        onSourceChange={(v) => onChange('webSource', v)}
        newConfig={
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <InputField label="CPU Cores" type="number" value={formData.webCores} onChange={(v) => onChange('webCores', v)} />
            <InputField label="Memory (MB)" type="number" value={formData.webMemory} onChange={(v) => onChange('webMemory', v)} />
            <InputField label="Disk (GB)" type="number" value={formData.webDisk} onChange={(v) => onChange('webDisk', v)} />
            <InputField label="IP Address" value={formData.webIp || ''} onChange={(v) => onChange('webIp', v)} placeholder="Auto-assign" />
          </div>
        }
        existingConfig={
          <InputField
            label="ORDS Endpoint"
            value={formData.webOrdsEndpoint || ''}
            onChange={(v) => onChange('webOrdsEndpoint', v)}
            error={errors.webOrdsEndpoint}
            placeholder="http://existing-server:8080/ords"
            required
          />
        }
      />

      {/* Proxy */}
      <ComponentConfig
        title="Reverse Proxy"
        icon={<Shield size={20} />}
        source={formData.proxySource}
        onSourceChange={(v) => onChange('proxySource', v)}
        newConfig={
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <InputField label="CPU Cores" type="number" value={formData.proxyCores} onChange={(v) => onChange('proxyCores', v)} />
            <InputField label="Memory (MB)" type="number" value={formData.proxyMemory} onChange={(v) => onChange('proxyMemory', v)} />
            <InputField label="Disk (GB)" type="number" value={formData.proxyDisk} onChange={(v) => onChange('proxyDisk', v)} />
            <InputField label="IP Address" value={formData.proxyIp || ''} onChange={(v) => onChange('proxyIp', v)} placeholder="Auto-assign" />
          </div>
        }
        existingConfig={
          <InputField
            label="Shared Proxy IP"
            value={formData.proxySharedIp || ''}
            onChange={(v) => onChange('proxySharedIp', v)}
            error={errors.proxySharedIp}
            placeholder="192.168.100.10"
            required
          />
        }
      />
    </div>
  );
}

function NetworkStep({
  formData,
  onChange,
  errors,
}: {
  formData: Record<string, any>;
  onChange: (field: string, value: any) => void;
  errors: Record<string, string>;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-2">Network & Domain</h2>
      <p className="text-gray-600 mb-6">Configure network settings and public access.</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <InputField
          label="Private Network Bridge"
          value={formData.privateNetworkBridge}
          onChange={(v) => onChange('privateNetworkBridge', v)}
        />
        <InputField
          label="Private Network Subnet"
          value={formData.privateNetworkSubnet}
          onChange={(v) => onChange('privateNetworkSubnet', v)}
          error={errors.privateNetworkSubnet}
          placeholder="192.168.100.0/24"
        />
        <InputField
          label="VM Name Prefix"
          value={formData.vmNamePrefix}
          onChange={(v) => onChange('vmNamePrefix', v)}
          error={errors.vmNamePrefix}
        />
        <InputField
          label="Domain"
          value={formData.domain || ''}
          onChange={(v) => onChange('domain', v)}
          placeholder="apex.example.com"
        />
      </div>

      <div className="border-t pt-4">
        <h3 className="text-md font-medium mb-4">Cloudflare Integration</h3>
        <div className="space-y-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.useCloudflare}
              onChange={(e) => onChange('useCloudflare', e.target.checked)}
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Use Cloudflare Tunnel</span>
          </label>

          {formData.useCloudflare && (
            <InputField
              label="Cloudflare Tunnel Token"
              type="password"
              value={formData.cloudflareTunnelToken || ''}
              onChange={(v) => onChange('cloudflareTunnelToken', v)}
              placeholder="Enter token (will be stored in secrets)"
            />
          )}
        </div>
      </div>
    </div>
  );
}

function FeaturesStep({
  formData,
  onChange,
}: {
  formData: Record<string, any>;
  onChange: (field: string, value: any) => void;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-2">Optional Features</h2>
      <p className="text-gray-600 mb-6">Configure APEX workspace and additional schemas.</p>

      <div className="space-y-6">
        {/* Workspace */}
        <div className="border rounded-lg p-4">
          <h3 className="text-md font-medium mb-4">APEX Workspace</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <InputField
              label="Workspace Name"
              value={formData.workspaceName || ''}
              onChange={(v) => onChange('workspaceName', v)}
              placeholder="Leave empty for default"
            />
            <InputField
              label="Admin Email"
              type="email"
              value={formData.adminEmail || ''}
              onChange={(v) => onChange('adminEmail', v)}
              placeholder="admin@example.com"
            />
          </div>
        </div>

        {/* Access Features */}
        <div className="border rounded-lg p-4">
          <h3 className="text-md font-medium mb-4">Access Features</h3>
          <div className="space-y-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.enableLandingPage}
                onChange={(e) => onChange('enableLandingPage', e.target.checked)}
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Enable Landing Page (public portfolio)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.warpAccessEnabled}
                onChange={(e) => onChange('warpAccessEnabled', e.target.checked)}
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Enable WARP Access (direct HTTPS without tunnel)</span>
            </label>
          </div>
        </div>

        {/* Custom Schemas */}
        <div className="border rounded-lg p-4">
          <h3 className="text-md font-medium mb-4">Custom Schemas</h3>
          <div className="space-y-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.enableLibSchema}
                onChange={(e) => onChange('enableLibSchema', e.target.checked)}
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Enable LIB Schema (shared business logic)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.enablePortfolioApi}
                onChange={(e) => onChange('enablePortfolioApi', e.target.checked)}
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Enable Portfolio API (public REST endpoint)</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReviewStep({
  formData,
  options,
  tenants,
  existingDeployment,
  onDeploy,
  isDeploying,
}: {
  formData: Record<string, any>;
  options?: DeploymentOptions;
  tenants: Tenant[];
  existingDeployment?: ApexDeployment;
  onDeploy: (type: string) => void;
  isDeploying: boolean;
}) {
  const tenant = tenants.find((t) => t.id === formData.tenantId);
  const oracleVersion = options?.oracleVersions.find((v) => v.value === formData.oracleVersion);

  return (
    <div>
      <h2 className="text-lg font-semibold mb-2">Review Configuration</h2>
      <p className="text-gray-600 mb-6">Review your configuration before saving.</p>

      <div className="space-y-4">
        <ReviewSection title="Tenant">
          <ReviewItem label="Name" value={tenant?.name || '-'} />
          <ReviewItem label="Email" value={tenant?.email || '-'} />
        </ReviewSection>

        <ReviewSection title="Architecture">
          <ReviewItem label="Type" value={formData.architecture} />
          <ReviewItem label="ORDS Server" value={formData.ordsServerType} />
          <ReviewItem label="Oracle" value={`${oracleVersion?.label || formData.oracleVersion} (${formData.oracleEdition})`} />
          <ReviewItem label="APEX" value={formData.apexVersion} />
        </ReviewSection>

        <ReviewSection title="Components">
          <ReviewItem label="Database" value={formData.dbSource === 'NEW' ? `New VM (${formData.dbCores} cores, ${formData.dbMemory}MB)` : `Existing: ${formData.dbHostname}`} />
          <ReviewItem label="Web Server" value={formData.webSource === 'NEW' ? `New VM (${formData.webCores} cores, ${formData.webMemory}MB)` : `Existing: ${formData.webOrdsEndpoint}`} />
          <ReviewItem label="Proxy" value={formData.proxySource === 'NEW' ? `New VM (${formData.proxyCores} cores)` : `Shared: ${formData.proxySharedIp}`} />
        </ReviewSection>

        <ReviewSection title="Network">
          <ReviewItem label="Subnet" value={formData.privateNetworkSubnet} />
          <ReviewItem label="VM Prefix" value={formData.vmNamePrefix} />
          <ReviewItem label="Domain" value={formData.domain || 'Not set'} />
          <ReviewItem label="Cloudflare" value={formData.useCloudflare ? 'Enabled' : 'Disabled'} />
        </ReviewSection>

        <ReviewSection title="Features">
          <ReviewItem label="Workspace" value={formData.workspaceName || 'Default'} />
          <ReviewItem label="Landing Page" value={formData.enableLandingPage ? 'Enabled' : 'Disabled'} />
          <ReviewItem label="WARP Access" value={formData.warpAccessEnabled ? 'Enabled' : 'Disabled'} />
          <ReviewItem label="LIB Schema" value={formData.enableLibSchema ? 'Enabled' : 'Disabled'} />
          <ReviewItem label="Portfolio API" value={formData.enablePortfolioApi ? 'Enabled' : 'Disabled'} />
        </ReviewSection>
      </div>

      {/* Deploy Actions */}
      {existingDeployment && existingDeployment.status !== 'DEPLOYING' && (
        <div className="mt-6 pt-6 border-t">
          <h3 className="text-md font-medium mb-4">Deploy Actions</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <button
              onClick={() => onDeploy('FULL')}
              disabled={isDeploying}
              className="flex items-center justify-center gap-2 p-3 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
            >
              <Rocket size={18} />
              Full Deploy
            </button>
            <button
              onClick={() => onDeploy('DB')}
              disabled={isDeploying}
              className="flex items-center justify-center gap-2 p-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              <Database size={18} />
              DB Only
            </button>
            <button
              onClick={() => onDeploy('WEB')}
              disabled={isDeploying}
              className="flex items-center justify-center gap-2 p-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              <Globe size={18} />
              Web Only
            </button>
            <button
              onClick={() => onDeploy('CONFIGURE')}
              disabled={isDeploying}
              className="flex items-center justify-center gap-2 p-3 bg-gray-600 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50"
            >
              <Settings size={18} />
              Configure
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================
// Helper Components
// ============================================

function OptionCard({
  icon,
  label,
  description,
  selected,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  selected: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`p-4 border-2 rounded-lg text-left transition-colors ${
        disabled
          ? 'opacity-50 cursor-not-allowed border-gray-200 bg-gray-50'
          : selected
          ? 'border-blue-500 bg-blue-50'
          : 'border-gray-200 hover:border-gray-300'
      }`}
    >
      <div className={`mb-2 ${selected ? 'text-blue-600' : 'text-gray-400'}`}>{icon}</div>
      <div className="font-medium">{label}</div>
      <div className="text-sm text-gray-500">{description}</div>
    </button>
  );
}

function ComponentConfig({
  title,
  icon,
  source,
  onSourceChange,
  newConfig,
  existingConfig,
}: {
  title: string;
  icon: React.ReactNode;
  source: string;
  onSourceChange: (v: string) => void;
  newConfig: React.ReactNode;
  existingConfig: React.ReactNode;
}) {
  return (
    <div className="border rounded-lg p-4 mb-4">
      <div className="flex items-center gap-2 mb-4">
        <span className="text-gray-600">{icon}</span>
        <h3 className="text-md font-medium">{title}</h3>
      </div>

      <div className="flex gap-4 mb-4">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="radio"
            name={`${title}-source`}
            checked={source === 'NEW'}
            onChange={() => onSourceChange('NEW')}
            className="text-blue-600 focus:ring-blue-500"
          />
          <span>Provision New</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="radio"
            name={`${title}-source`}
            checked={source === 'EXISTING'}
            onChange={() => onSourceChange('EXISTING')}
            className="text-blue-600 focus:ring-blue-500"
          />
          <span>Use Existing</span>
        </label>
      </div>

      {source === 'NEW' ? newConfig : existingConfig}
    </div>
  );
}

function InputField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  error,
  required,
}: {
  label: string;
  value: string | number;
  onChange: (v: any) => void;
  type?: string;
  placeholder?: string;
  error?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(type === 'number' ? parseInt(e.target.value) || 0 : e.target.value)}
        placeholder={placeholder}
        className={`block w-full rounded-md shadow-sm focus:ring-2 ${
          error ? 'border-red-300 focus:border-red-500 focus:ring-red-500' : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
        }`}
      />
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}

function ReviewSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border rounded-lg p-4">
      <h3 className="font-medium mb-3 text-gray-700">{title}</h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function ReviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-gray-500">{label}:</span>
      <span className="font-medium text-gray-900">{value}</span>
    </div>
  );
}
