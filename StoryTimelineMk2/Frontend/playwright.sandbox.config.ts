// ponytail: sandbox-only — the mock e2e suite against the sandbox Vite on :5180 (vite.sandbox.config.ts).
import base from './playwright.config'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: 'http://localhost:5180' },
  webServer: undefined,
})
