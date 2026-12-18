import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppProvider } from './app/context'
import { createApi } from './app/createApi'
import './index.css'

const root = createRoot(document.getElementById('root')!)
createApi()
  .then((api) =>
    root.render(
      <StrictMode>
        <AppProvider api={api}>
          <App />
        </AppProvider>
      </StrictMode>,
    ),
  )
  .catch((e) => {
    console.error(e)
    root.render(<p style={{ padding: 24 }}>No se pudo iniciar la aplicación. Revisá la consola.</p>)
  })
