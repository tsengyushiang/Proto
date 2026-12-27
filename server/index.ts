import { createApp } from './app.ts'
import { config } from './config.ts'
import { prepareSystem } from './services/workspace.ts'

prepareSystem()
createApp().listen(config.port, config.host, () => console.log(`Proto: http://${config.allowedHosts[0]}`))
