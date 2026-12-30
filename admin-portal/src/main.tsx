import { StrictMode, useState } from 'react';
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
  const [sessionResetSignal, setSessionResetSignal] = useState(0);
  const {
    state,
    commitState,
    commitStateAndFlush,
    applyAuthenticatedState,
    refreshFromStoreApi,
    clearWorkspaceData,
  } = useNexBillStore('admin', {
    onSessionInvalidated: () => setSessionResetSignal((n) => n + 1),
  });

  return (
    <SuperAdminDashboard
      key={sessionResetSignal}
      state={state}
      onUpdateState={commitState}
      onSaveStateAsync={commitStateAndFlush}
      onApplyAuthenticatedState={applyAuthenticatedState}
      onClearWorkspace={clearWorkspaceData}
      onRefreshState={() => refreshFromStoreApi(true)}
    />
  );
}

createRoot(document.getElementById('admin-root')!).render(
  <StrictMode>
    <SeparateAdminWebsite />
  </StrictMode>,
);
