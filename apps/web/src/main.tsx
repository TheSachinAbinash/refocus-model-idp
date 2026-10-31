import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SessionProvider } from '@refocus/shared/react';
import App from './App';
import './styles.css';
import './workflows.css';
import './quiet-care.css';
import './care-records.css';
import './scheduling.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider
      staffOnly
      baseUrl={
        import.meta.env.VITE_API_BASE_URL ||
        (import.meta.env.DEV ? 'http://127.0.0.1:8000' : window.location.origin)
      }
    >
      <App />
    </SessionProvider>
  </StrictMode>,
);
