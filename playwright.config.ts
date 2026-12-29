import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  workers: 2,
  reporter: 'list',
  use: { baseURL: 'http://localhost:3210' },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: [
    { command: 'node e2e/mocks.mjs', url: 'http://localhost:4010' },
    {
      // Run `npm run build` first: the tests use the production build.
      command: 'npx next start -p 3210',
      url: 'http://localhost:3210',
      env: {
        GEMINI_API_KEY: '',
        GROQ_API_KEY: 'test',
        GROQ_BASE_URL: 'http://localhost:4010/llm',
        ALUMNX_MCP_URL: 'http://localhost:4010/mcp',
        DATABASE_URL: '',
        PGLITE_DIR: 'memory://',
        SESSION_SECRET: 'test',
        DASHBOARD_PASSWORD: 'test-password',
      },
    },
  ],
})
