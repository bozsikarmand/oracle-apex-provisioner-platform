import { createContext, useContext, useState, ReactNode } from 'react';

type Language = 'en' | 'hu';

interface Translations {
  [key: string]: string | Translations;
}

const translations: Record<Language, Translations> = {
  en: {
    common: {
      save: 'Save',
      cancel: 'Cancel',
      delete: 'Delete',
      edit: 'Edit',
      create: 'Create',
      refresh: 'Refresh',
      search: 'Search',
      filter: 'Filter',
      loading: 'Loading...',
      noData: 'No data',
      error: 'Error',
      success: 'Success',
      confirm: 'Confirm',
      close: 'Close',
      back: 'Back',
      next: 'Next',
      submit: 'Submit',
      actions: 'Actions',
      status: 'Status',
      name: 'Name',
      email: 'Email',
      password: 'Password',
      role: 'Role',
      active: 'Active',
      inactive: 'Inactive',
    },
    nav: {
      dashboard: 'Dashboard',
      tenants: 'Tenants',
      jobs: 'Jobs',
      resources: 'Resources',
      users: 'Users',
      auditLog: 'Audit Log',
      monitoring: 'Monitoring',
      settings: 'Settings',
      signOut: 'Sign out',
    },
    dashboard: {
      title: 'Dashboard',
      totalTenants: 'Total Tenants',
      runningJobs: 'Running Jobs',
      completed: 'Completed',
      failed: 'Failed',
      recentActivity: 'Recent Activity',
      viewAll: 'View all',
      quickActions: 'Quick Actions',
      createTenant: 'Create Tenant',
      addNewApex: 'Add a new APEX environment',
      viewJobs: 'View Jobs',
      monitorProgress: 'Monitor provisioning progress',
      comingSoon: 'Coming soon',
    },
    tenants: {
      title: 'Tenants',
      createNew: 'Create Tenant',
      name: 'Tenant Name',
      email: 'Contact Email',
      subdomain: 'Subdomain',
      secretProvider: 'Secret Provider',
      status: 'Status',
      created: 'Created',
      actions: 'Actions',
      provision: 'Provision',
      delete: 'Delete',
      confirmDelete: 'Are you sure you want to delete this tenant?',
    },
    jobs: {
      title: 'Jobs',
      allJobs: 'All Jobs',
      details: 'Job Details',
      type: 'Type',
      tenant: 'Tenant',
      duration: 'Duration',
      started: 'Started',
      retry: 'Retry',
      cancel: 'Cancel',
      confirmCancel: 'Are you sure you want to cancel this job?',
      confirmRetry: 'Are you sure you want to retry this job?',
      selectJob: 'Select a job to view details and logs',
      noJobs: 'No jobs yet.',
    },
    users: {
      title: 'Users',
      createNew: 'Create User',
      editUser: 'Edit User',
      resetPassword: 'Reset Password',
      newPassword: 'New Password',
      confirmPassword: 'Confirm Password',
      selectTenant: 'Select Tenant',
      noTenant: 'No Tenant (Platform Admin only)',
      confirmDelete: 'Are you sure you want to delete this user?',
    },
    settings: {
      title: 'Settings',
      profile: 'Profile',
      appearance: 'Appearance',
      theme: 'Theme',
      themeLight: 'Light',
      themeDark: 'Dark',
      themeSystem: 'System',
      language: 'Language',
      selectLanguage: 'Select Language',
      changePassword: 'Change Password',
      currentPassword: 'Current Password',
      newPassword: 'New Password',
      confirmPassword: 'Confirm New Password',
      systemStatus: 'System Status',
      database: 'Database',
      emailNotifications: 'Email Notifications',
      emailDisabled: 'Email notifications are disabled. Set SMTP_HOST environment variable to enable.',
    },
    monitoring: {
      title: 'Monitoring',
      systemStatus: 'System Status',
      uptime: 'Uptime',
      memoryUsage: 'Memory Usage',
      activeJobs: 'Active Jobs',
      waiting: 'waiting',
      services: 'Services',
      queueStatistics: 'Queue Statistics',
      jobPerformance: 'Job Performance (Last 24 Hours)',
      completedJobs: 'Completed Jobs',
      avgDuration: 'Avg Duration',
      jobTypes: 'Job Types',
      byJobType: 'By Job Type',
      noCompletedJobs: 'No completed jobs in the last 24 hours',
    },
    audit: {
      title: 'Audit Log',
      timestamp: 'Timestamp',
      user: 'User',
      action: 'Action',
      resource: 'Resource',
      details: 'Details',
      fromDate: 'From Date',
      toDate: 'To Date',
      allActions: 'All Actions',
      allResources: 'All Resources',
      clearFilters: 'Clear all filters',
      noLogs: 'No audit logs found',
    },
    roles: {
      admin: 'Platform Admin',
      tenantAdmin: 'Tenant Admin',
      tenantUser: 'Tenant User',
    },
    statuses: {
      pending: 'Pending',
      active: 'Active',
      provisioning: 'Provisioning',
      failed: 'Failed',
      deleted: 'Deleted',
      queued: 'Queued',
      running: 'Running',
      completed: 'Completed',
      cancelled: 'Cancelled',
      connected: 'Connected',
      disconnected: 'Disconnected',
      configured: 'Configured',
      disabled: 'Disabled',
    },
    setup: {
      title: 'Setup Wizard',
      welcome: {
        title: 'Welcome to APEX Provisioner',
        description: 'Let\'s configure your platform. This wizard will help you set up the essential services needed to run the APEX Provisioner Platform.',
        requirements: 'Requirements',
        requirementInfisical: 'Infisical account with Machine Identity credentials',
        requirementProxmox: 'Proxmox server with API access',
        requirementSmtp: 'SMTP server for email notifications (optional)',
        getStarted: 'Get Started',
      },
      infisical: {
        title: 'Infisical Configuration',
        description: 'Configure your Infisical Machine Identity credentials for secrets management.',
        clientId: 'Client ID',
        clientIdPlaceholder: 'Enter your Machine Identity Client ID',
        clientSecret: 'Client Secret',
        clientSecretPlaceholder: 'Enter your Machine Identity Client Secret',
        siteUrl: 'Site URL',
        siteUrlHint: 'Leave default for Infisical Cloud, or enter your self-hosted URL',
        testConnection: 'Test Connection',
        testing: 'Testing...',
        connectionSuccess: 'Connection successful',
        connectionFailed: 'Connection failed',
        saveAndContinue: 'Save & Continue',
      },
      proxmox: {
        title: 'Proxmox Configuration',
        description: 'Configure your Proxmox VE server connection for VM provisioning.',
        endpoint: 'API Endpoint',
        endpointPlaceholder: 'https://proxmox.example.com:8006',
        apiToken: 'API Token',
        apiTokenPlaceholder: 'user@pam!tokenname=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
        apiTokenHint: 'Format: user@realm!tokenid=secret',
        defaultNode: 'Default Node',
        defaultNodePlaceholder: 'pve',
        defaultNodeHint: 'Optional - will be auto-detected if not specified',
        testConnection: 'Test Connection',
        testing: 'Testing...',
        connectionSuccess: 'Connection successful',
        connectionFailed: 'Connection failed',
        saveAndContinue: 'Save & Continue',
      },
      email: {
        title: 'Email Configuration',
        description: 'Configure SMTP settings for email notifications. This step is optional.',
        host: 'SMTP Host',
        hostPlaceholder: 'smtp.example.com',
        port: 'SMTP Port',
        portPlaceholder: '587',
        user: 'Username',
        userPlaceholder: 'user@example.com',
        password: 'Password',
        passwordPlaceholder: 'Enter SMTP password',
        fromAddress: 'From Address',
        fromAddressPlaceholder: 'noreply@example.com',
        secure: 'Use TLS/SSL',
        testConnection: 'Test Connection',
        testing: 'Testing...',
        connectionSuccess: 'Connection successful',
        connectionFailed: 'Connection failed',
        skip: 'Skip this step',
        skipHint: 'You can configure email later in Settings',
        saveAndContinue: 'Save & Continue',
      },
      admin: {
        title: 'Create Admin Account',
        description: 'Create the first administrator account for the platform.',
        name: 'Full Name',
        namePlaceholder: 'Enter your name',
        email: 'Email Address',
        emailPlaceholder: 'admin@example.com',
        password: 'Password',
        passwordPlaceholder: 'Enter a secure password',
        confirmPassword: 'Confirm Password',
        confirmPasswordPlaceholder: 'Confirm your password',
        passwordRequirements: 'Password must be at least 8 characters',
        passwordMismatch: 'Passwords do not match',
        createAccount: 'Create Account',
        creating: 'Creating...',
      },
      complete: {
        title: 'Setup Complete!',
        description: 'Your APEX Provisioner Platform is ready to use.',
        summary: 'Configuration Summary',
        infisicalConfigured: 'Infisical configured',
        proxmoxConfigured: 'Proxmox configured',
        emailConfigured: 'Email configured',
        emailSkipped: 'Email skipped',
        adminCreated: 'Admin account created',
        goToDashboard: 'Go to Dashboard',
      },
      steps: {
        welcome: 'Welcome',
        infisical: 'Infisical',
        proxmox: 'Proxmox',
        email: 'Email',
        admin: 'Admin',
        complete: 'Complete',
      },
    },
  },
  hu: {
    common: {
      save: 'Mentés',
      cancel: 'Mégse',
      delete: 'Törlés',
      edit: 'Szerkesztés',
      create: 'Létrehozás',
      refresh: 'Frissítés',
      search: 'Keresés',
      filter: 'Szűrő',
      loading: 'Betöltés...',
      noData: 'Nincs adat',
      error: 'Hiba',
      success: 'Sikeres',
      confirm: 'Megerősítés',
      close: 'Bezárás',
      back: 'Vissza',
      next: 'Következő',
      submit: 'Küldés',
      actions: 'Műveletek',
      status: 'Állapot',
      name: 'Név',
      email: 'Email',
      password: 'Jelszó',
      role: 'Szerepkör',
      active: 'Aktív',
      inactive: 'Inaktív',
    },
    nav: {
      dashboard: 'Irányítópult',
      tenants: 'Bérlők',
      jobs: 'Feladatok',
      resources: 'Erőforrások',
      users: 'Felhasználók',
      auditLog: 'Audit napló',
      monitoring: 'Monitoring',
      settings: 'Beállítások',
      signOut: 'Kijelentkezés',
    },
    dashboard: {
      title: 'Irányítópult',
      totalTenants: 'Összes bérlő',
      runningJobs: 'Futó feladatok',
      completed: 'Befejezett',
      failed: 'Sikertelen',
      recentActivity: 'Legutóbbi tevékenység',
      viewAll: 'Összes megtekintése',
      quickActions: 'Gyors műveletek',
      createTenant: 'Bérlő létrehozása',
      addNewApex: 'Új APEX környezet hozzáadása',
      viewJobs: 'Feladatok megtekintése',
      monitorProgress: 'Provisioning folyamat figyelése',
      comingSoon: 'Hamarosan',
    },
    tenants: {
      title: 'Bérlők',
      createNew: 'Bérlő létrehozása',
      name: 'Bérlő neve',
      email: 'Kapcsolattartó email',
      subdomain: 'Aldomain',
      secretProvider: 'Titkos szolgáltató',
      status: 'Állapot',
      created: 'Létrehozva',
      actions: 'Műveletek',
      provision: 'Provisioning',
      delete: 'Törlés',
      confirmDelete: 'Biztosan törölni szeretné ezt a bérlőt?',
    },
    jobs: {
      title: 'Feladatok',
      allJobs: 'Összes feladat',
      details: 'Feladat részletei',
      type: 'Típus',
      tenant: 'Bérlő',
      duration: 'Időtartam',
      started: 'Indítva',
      retry: 'Újrapróbálás',
      cancel: 'Megszakítás',
      confirmCancel: 'Biztosan meg szeretné szakítani ezt a feladatot?',
      confirmRetry: 'Biztosan újra szeretné próbálni ezt a feladatot?',
      selectJob: 'Válasszon egy feladatot a részletek és naplók megtekintéséhez',
      noJobs: 'Még nincsenek feladatok.',
    },
    users: {
      title: 'Felhasználók',
      createNew: 'Felhasználó létrehozása',
      editUser: 'Felhasználó szerkesztése',
      resetPassword: 'Jelszó visszaállítása',
      newPassword: 'Új jelszó',
      confirmPassword: 'Jelszó megerősítése',
      selectTenant: 'Bérlő kiválasztása',
      noTenant: 'Nincs bérlő (csak Platform Admin)',
      confirmDelete: 'Biztosan törölni szeretné ezt a felhasználót?',
    },
    settings: {
      title: 'Beállítások',
      profile: 'Profil',
      appearance: 'Megjelenés',
      theme: 'Téma',
      themeLight: 'Világos',
      themeDark: 'Sötét',
      themeSystem: 'Rendszer',
      language: 'Nyelv',
      selectLanguage: 'Válasszon nyelvet',
      changePassword: 'Jelszó módosítása',
      currentPassword: 'Jelenlegi jelszó',
      newPassword: 'Új jelszó',
      confirmPassword: 'Új jelszó megerősítése',
      systemStatus: 'Rendszer állapot',
      database: 'Adatbázis',
      emailNotifications: 'Email értesítések',
      emailDisabled: 'Az email értesítések le vannak tiltva. Állítsa be az SMTP_HOST környezeti változót az engedélyezéshez.',
    },
    monitoring: {
      title: 'Monitoring',
      systemStatus: 'Rendszer állapot',
      uptime: 'Üzemidő',
      memoryUsage: 'Memória használat',
      activeJobs: 'Aktív feladatok',
      waiting: 'várakozik',
      services: 'Szolgáltatások',
      queueStatistics: 'Sor statisztika',
      jobPerformance: 'Feladat teljesítmény (Utolsó 24 óra)',
      completedJobs: 'Befejezett feladatok',
      avgDuration: 'Átlag időtartam',
      jobTypes: 'Feladat típusok',
      byJobType: 'Feladat típus szerint',
      noCompletedJobs: 'Nincs befejezett feladat az elmúlt 24 órában',
    },
    audit: {
      title: 'Audit napló',
      timestamp: 'Időbélyeg',
      user: 'Felhasználó',
      action: 'Művelet',
      resource: 'Erőforrás',
      details: 'Részletek',
      fromDate: 'Dátumtól',
      toDate: 'Dátumig',
      allActions: 'Minden művelet',
      allResources: 'Minden erőforrás',
      clearFilters: 'Szűrők törlése',
      noLogs: 'Nem található audit napló',
    },
    roles: {
      admin: 'Platform adminisztrátor',
      tenantAdmin: 'Bérlő adminisztrátor',
      tenantUser: 'Bérlő felhasználó',
    },
    statuses: {
      pending: 'Függőben',
      active: 'Aktív',
      provisioning: 'Telepítés alatt',
      failed: 'Sikertelen',
      deleted: 'Törölve',
      queued: 'Sorban áll',
      running: 'Fut',
      completed: 'Befejezve',
      cancelled: 'Megszakítva',
      connected: 'Csatlakozva',
      disconnected: 'Lekapcsolva',
      configured: 'Konfigurálva',
      disabled: 'Letiltva',
    },
    setup: {
      title: 'Beállítás varázsló',
      welcome: {
        title: 'Üdvözöljük az APEX Provisioner-ben',
        description: 'Konfiguráljuk a platformot. Ez a varázsló segít beállítani az APEX Provisioner Platform működéséhez szükséges szolgáltatásokat.',
        requirements: 'Követelmények',
        requirementInfisical: 'Infisical fiók Machine Identity hitelesítő adatokkal',
        requirementProxmox: 'Proxmox szerver API hozzáféréssel',
        requirementSmtp: 'SMTP szerver email értesítésekhez (opcionális)',
        getStarted: 'Kezdés',
      },
      infisical: {
        title: 'Infisical konfiguráció',
        description: 'Konfigurálja az Infisical Machine Identity hitelesítő adatait a titkok kezeléséhez.',
        clientId: 'Client ID',
        clientIdPlaceholder: 'Adja meg a Machine Identity Client ID-t',
        clientSecret: 'Client Secret',
        clientSecretPlaceholder: 'Adja meg a Machine Identity Client Secret-et',
        siteUrl: 'Site URL',
        siteUrlHint: 'Hagyja az alapértelmezettet az Infisical Cloud-hoz, vagy adja meg a saját URL-t',
        testConnection: 'Kapcsolat tesztelése',
        testing: 'Tesztelés...',
        connectionSuccess: 'Kapcsolat sikeres',
        connectionFailed: 'Kapcsolat sikertelen',
        saveAndContinue: 'Mentés és folytatás',
      },
      proxmox: {
        title: 'Proxmox konfiguráció',
        description: 'Konfigurálja a Proxmox VE szerver kapcsolatot a VM telepítéshez.',
        endpoint: 'API végpont',
        endpointPlaceholder: 'https://proxmox.example.com:8006',
        apiToken: 'API Token',
        apiTokenPlaceholder: 'user@pam!tokenname=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
        apiTokenHint: 'Formátum: user@realm!tokenid=secret',
        defaultNode: 'Alapértelmezett node',
        defaultNodePlaceholder: 'pve',
        defaultNodeHint: 'Opcionális - automatikusan felismerésre kerül, ha nincs megadva',
        testConnection: 'Kapcsolat tesztelése',
        testing: 'Tesztelés...',
        connectionSuccess: 'Kapcsolat sikeres',
        connectionFailed: 'Kapcsolat sikertelen',
        saveAndContinue: 'Mentés és folytatás',
      },
      email: {
        title: 'Email konfiguráció',
        description: 'Konfigurálja az SMTP beállításokat az email értesítésekhez. Ez a lépés opcionális.',
        host: 'SMTP szerver',
        hostPlaceholder: 'smtp.example.com',
        port: 'SMTP port',
        portPlaceholder: '587',
        user: 'Felhasználónév',
        userPlaceholder: 'user@example.com',
        password: 'Jelszó',
        passwordPlaceholder: 'Adja meg az SMTP jelszót',
        fromAddress: 'Feladó cím',
        fromAddressPlaceholder: 'noreply@example.com',
        secure: 'TLS/SSL használata',
        testConnection: 'Kapcsolat tesztelése',
        testing: 'Tesztelés...',
        connectionSuccess: 'Kapcsolat sikeres',
        connectionFailed: 'Kapcsolat sikertelen',
        skip: 'Lépés kihagyása',
        skipHint: 'Az email-t később is beállíthatja a Beállításokban',
        saveAndContinue: 'Mentés és folytatás',
      },
      admin: {
        title: 'Admin fiók létrehozása',
        description: 'Hozza létre a platform első adminisztrátor fiókját.',
        name: 'Teljes név',
        namePlaceholder: 'Adja meg a nevét',
        email: 'Email cím',
        emailPlaceholder: 'admin@example.com',
        password: 'Jelszó',
        passwordPlaceholder: 'Adjon meg egy biztonságos jelszót',
        confirmPassword: 'Jelszó megerősítése',
        confirmPasswordPlaceholder: 'Erősítse meg a jelszavát',
        passwordRequirements: 'A jelszónak legalább 8 karakter hosszúnak kell lennie',
        passwordMismatch: 'A jelszavak nem egyeznek',
        createAccount: 'Fiók létrehozása',
        creating: 'Létrehozás...',
      },
      complete: {
        title: 'Beállítás kész!',
        description: 'Az APEX Provisioner Platform használatra kész.',
        summary: 'Konfiguráció összefoglaló',
        infisicalConfigured: 'Infisical konfigurálva',
        proxmoxConfigured: 'Proxmox konfigurálva',
        emailConfigured: 'Email konfigurálva',
        emailSkipped: 'Email kihagyva',
        adminCreated: 'Admin fiók létrehozva',
        goToDashboard: 'Irányítópult megnyitása',
      },
      steps: {
        welcome: 'Üdvözlés',
        infisical: 'Infisical',
        proxmox: 'Proxmox',
        email: 'Email',
        admin: 'Admin',
        complete: 'Kész',
      },
    },
  },
};

const availableLanguages: Language[] = ['en', 'hu'];

interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
  availableLanguages: Language[];
}

const I18nContext = createContext<I18nContextType | null>(null);

const STORAGE_KEY = 'apex-language';

function getNestedValue(obj: Translations, path: string): string {
  const keys = path.split('.');
  let current: Translations | string = obj;

  for (const key of keys) {
    if (typeof current !== 'object' || current === null) {
      return path;
    }
    current = current[key] as Translations | string;
    if (current === undefined) {
      return path;
    }
  }

  return typeof current === 'string' ? current : path;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'en' || stored === 'hu') {
        return stored;
      }
      // Check browser language
      const browserLang = navigator.language.split('-')[0];
      if (browserLang === 'hu') {
        return 'hu';
      }
    }
    return 'en';
  });

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem(STORAGE_KEY, lang);
  };

  const t = (key: string): string => {
    return getNestedValue(translations[language], key);
  };

  return (
    <I18nContext.Provider value={{ language, setLanguage, t, availableLanguages }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return context;
}

export function useTranslation() {
  const { t } = useI18n();
  return t;
}
