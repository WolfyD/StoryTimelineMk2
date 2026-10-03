// Sandbox dev loop: Vite with hot reload in front of StoryTimeline.Server, the browser build's backend.
//   STORYTIMELINE_DATA_ROOT=<folder> dotnet StoryTimeline.Server.dll --port 5130 --spa Frontend/dist
//   npx vite --config vite.sandbox.config.ts
import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'

const server = 'http://127.0.0.1:5130'

export default mergeConfig(base, defineConfig({
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      '/bridge': { target: server, ws: true },
      '/media': server,
      '/upload': server,
      '/export': server,
    },
  },
}))
