import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isTauri } from './lib/tauri';
import './styles/design.css';
import './styles/app.css';

// Lets the stylesheet tell the installed app (the frame fills the OS window)
// from a plain-browser preview (the frame is drawn on a backdrop).
document.documentElement.dataset.host = isTauri ? 'tauri' : 'browser';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
