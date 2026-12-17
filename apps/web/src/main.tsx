import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { AuthProvider } from '@/lib/auth';
import App from './App';
import { StagingBanner } from '@/components/StagingBanner';
// Self-hosted brand font (no call to Google): logo wordmark and headings only.
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Forms load a record once; refetching on focus would overwrite what the user is typing.
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      // Do not retry what will fail again (bad input, no permission, not found, conflict).
      retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <StagingBanner />
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
