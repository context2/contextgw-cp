// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono/index.css';
import createCache from '@emotion/cache';
import { OxygenUIThemeProvider as ThemeProvider } from '@wso2/oxygen-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { theme } from './theme';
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme} emotionCache={emotionCache}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
