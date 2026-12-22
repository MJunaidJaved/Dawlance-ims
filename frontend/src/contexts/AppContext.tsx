import { createContext, useState, type ReactNode } from 'react';
import {
  CURRENCY_SYMBOL_DEFAULT,
  DATE_FORMAT_DEFAULT,
  LOW_STOCK_THRESHOLD_DEFAULT,
} from '@/config/index.js';

export interface AppSettings {
  currency_symbol: string;
  date_format: string;
  number_format: 'pk' | 'intl';
  company_name: string;
  branch_name: string;
  device_code: string;
  low_stock_threshold: number;
}

interface AppContextValue {
  appName: string;
  version: string;
  settings: AppSettings;
  updateSettings: (s: Partial<AppSettings>) => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  currency_symbol: CURRENCY_SYMBOL_DEFAULT,
  date_format: DATE_FORMAT_DEFAULT,
  number_format: 'pk',
  company_name: 'Dawlance Franchise',
  branch_name: 'Main Branch',
  device_code: 'PC-1',
  low_stock_threshold: LOW_STOCK_THRESHOLD_DEFAULT,
};

export const AppContext = createContext<AppContextValue>({
  appName: 'Dawlance IMS',
  version: '0.1.0',
  settings: DEFAULT_SETTINGS,
  updateSettings: () => {},
});

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  function updateSettings(s: Partial<AppSettings>) {
    setSettings(prev => ({ ...prev, ...s }));
  }

  return (
    <AppContext.Provider value={{ appName: 'Dawlance IMS', version: '0.1.0', settings, updateSettings }}>
      {children}
    </AppContext.Provider>
  );
}
