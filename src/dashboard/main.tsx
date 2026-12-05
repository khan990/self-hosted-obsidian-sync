// The admin dashboard. Built by `npm run build:dashboard` and served by the sync server at /admin/.

// Fonts are bundled: a self-hosted server may have no internet access.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter-tight/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';

import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { Shell } from './components/Shell.tsx';
import { ClientsPage } from './pages/Clients.tsx';
import { OverviewPage } from './pages/Overview.tsx';
import { Checking, NotAdministrator, SignIn } from './pages/SignIn.tsx';
import { UserDetailPage } from './pages/UserDetail.tsx';
import { UsersPage } from './pages/Users.tsx';
import { VaultDetailPage } from './pages/VaultDetail.tsx';
import { VaultsPage } from './pages/Vaults.tsx';
import { createQueryClient } from './queries.ts';
import { RangeProvider, SessionProvider, useSession } from './session.tsx';
import { theme } from './theme.ts';

function App() {
  const { state } = useSession();
  if (state.status === 'checking') return <Checking />;
  // The address is left alone while signing in, so /admin/#/users opens the Users page afterwards.
  if (state.status === 'out') return <SignIn notice={state.notice} />;
  if (!state.user.admin) return <NotAdministrator name={state.user.name} />;
  return (
    <RangeProvider>
      <Shell>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/clients" element={<ClientsPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/users/:name" element={<UserDetailPage />} />
          <Route path="/vaults" element={<VaultsPage />} />
          <Route path="/vaults/:name" element={<VaultDetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </RangeProvider>
  );
}

const queryClient = createQueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <HashRouter>
            <App />
          </HashRouter>
        </SessionProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
