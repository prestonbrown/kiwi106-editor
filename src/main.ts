import { mount } from 'svelte'
import './app.css'
import './lib/ui/panel/panel.css'
import './lib/ui/modern/modern.css'
import './lib/ui/modern/pages.css'
import App from './App.svelte'
import { crash } from './lib/crash.svelte'

crash.install(window)

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app
