import { createRoot } from 'react-dom/client';
import { initMotionProfile, initThemeEarly } from './lib/motion';
import App from './App.tsx';
import './index.css';

// Initialize saved theme and device motion profile synchronously before first paint
initThemeEarly();
initMotionProfile();

createRoot(document.getElementById('root')!).render(<App />);
