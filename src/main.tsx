import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register offline Service Worker immediately so the app launches with zero internet
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
