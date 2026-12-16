import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App.tsx';
import { ChooseBusiness, business } from './business.tsx';
import { ConfirmProvider, ToastProvider } from './ui.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {!business ? <ChooseBusiness /> : (
      // Every link in the app stays inside the chosen business
      <BrowserRouter basename={`/${business.schema}`}>
        <ToastProvider>
          <ConfirmProvider>
            <App />
          </ConfirmProvider>
        </ToastProvider>
      </BrowserRouter>
    )}
  </StrictMode>,
);
