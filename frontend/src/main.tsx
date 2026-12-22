import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/theme/global.css';
import App from '@/App.js';
import { setApiBase } from '@/utils/constants.js';

async function bootstrap(): Promise<void> {
  if (window.electronAPI) {
    const url = await window.electronAPI.getBackendUrl();
    setApiBase(url);
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();
