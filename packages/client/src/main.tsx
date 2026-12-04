import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startClockSync } from './clock';
import './styles.css';

// Countdowns count to server deadlines in the server's time (SPEC N-19, AD-29).
startClockSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
