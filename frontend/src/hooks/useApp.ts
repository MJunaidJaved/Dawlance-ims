import { useContext } from 'react';
import { AppContext } from '@/contexts/AppContext.js';

export function useApp() {
  return useContext(AppContext);
}
