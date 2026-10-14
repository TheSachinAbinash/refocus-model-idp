import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SessionProvider } from '@refocus/shared/react';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider baseUrl={import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000'}>
      <App />
    </SessionProvider>
  </StrictMode>,
);
