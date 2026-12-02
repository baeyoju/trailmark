import React from 'react'
import { createRoot } from 'react-dom/client'

const root = createRoot(document.getElementById('root'))
const route = window.location.pathname.replace(/\/+$/, '') || '/'

if (route === '/admin') {
  document.title = 'TRAILMARK Admin'
  import('./AdminPage.jsx').then(({ default: AdminPage }) => {
    root.render(<React.StrictMode><AdminPage /></React.StrictMode>)
  })
} else if (route === '/') {
  document.title = 'Trailmark — Browser activity, clearly managed'
  import('./LandingPage.jsx').then(({ default: LandingPage }) => {
    root.render(<React.StrictMode><LandingPage /></React.StrictMode>)
  })
} else {
  document.title = 'Page not found'
  root.render(
    <main>
      <h1>Page not found</h1>
      <a href="/">Return to Trailmark</a>
    </main>
  )
}
