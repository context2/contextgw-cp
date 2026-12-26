// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono/index.css';
import createCache from '@emotion/cache';
import { OxygenUIThemeProvider as ThemeProvider } from '@wso2/oxygen-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { theme } from './theme';
import '@cloudflare/kumo/styles/standalone';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';

// The light or dark choice made before this version carries over
try {
  const kept = localStorage.getItem('contextgw-color-scheme');
  if (!localStorage.getItem('mui-mode') && kept) localStorage.setItem('mui-mode', kept === 'auto' ? 'system' : kept);
} catch { /* private window: the system setting */ }
// The theme's styles first, so the console's own style sheets win where both set a rule
const emotionCache = createCache({ key: 'css', prepend: true });

const syncMode = () => {
  const scheme = document.documentElement.getAttribute('data-color-scheme');
  const dark = scheme ? scheme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-mode', dark ? 'dark' : 'light');
};
syncMode();
new MutationObserver(syncMode).observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme'] });
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncMode);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme} emotionCache={emotionCache}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
