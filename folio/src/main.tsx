import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initPrefs } from './lib/prefs'
import { Analytics } from "@vercel/analytics/react" 

initPrefs()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Analytics /> {}
  </StrictMode>,
)
