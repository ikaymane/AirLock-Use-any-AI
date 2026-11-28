import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Root from './ui/Root';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
