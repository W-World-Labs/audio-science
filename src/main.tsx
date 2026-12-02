import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { RadarErrorBoundary } from './components/RadarErrorBoundary.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RadarErrorBoundary>
      <App />
    </RadarErrorBoundary>
  </StrictMode>,
)
