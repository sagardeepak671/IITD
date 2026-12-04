import { defineConfig } from '@playwright/test'

export const subpath = '/iitd-3d-campus-kit/'
export const baseURL = 'http://127.0.0.1:4173' + subpath

const hardwareChrome = process.env.CAMPUS_HARDWARE_CHROME === '1'

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 7000 },
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
    ...(hardwareChrome ? {channel:'chrome'} : {launchOptions:{args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']}}),
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --base ' + subpath,
    url: baseURL,
    reuseExistingServer: false,
  },
  reporter: 'list',
})
