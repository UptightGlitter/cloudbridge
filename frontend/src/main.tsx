import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

const GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';

function loadTypographyAsync() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[data-cb-fonts]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = GOOGLE_FONTS_URL;
  link.dataset.cbFonts = '1';
  document.head.appendChild(link);
}

loadTypographyAsync();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
