import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/fraunces/latin-500.css';
import '@fontsource/fraunces/latin-600.css';
import '@fontsource/fraunces/latin-500-italic.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import { SuperAdminDashboard } from '../../src/components/SuperAdminDashboard';
import { useNexBillStore } from '../../src/core/useNexBillStore';
import './admin.css';

function SeparateAdminWebsite() {
  const { state, commitState } = useNexBillStore();

  return <SuperAdminDashboard state={state} onUpdateState={commitState} />;
}

createRoot(document.getElementById('admin-root')!).render(
  <StrictMode>
    <SeparateAdminWebsite />
  </StrictMode>,
);
