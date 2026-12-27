import { createRoot } from 'react-dom/client'
import './i18n/index.ts'
import { Root } from './Root.tsx'
import './styles/theme.css'
import './styles/controls.css'
import './styles/app.css'

createRoot(document.getElementById('root')!).render(<Root />)
