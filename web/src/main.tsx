import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/inter';
import { App } from './App';
import { Locales } from './i18n';
import { appName } from './config/app';
import './theme/colors.css';
import './theme/layout.css';

document.title = appName;
const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={query}>
      <Locales>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </Locales>
    </QueryClientProvider>
  </StrictMode>,
);
