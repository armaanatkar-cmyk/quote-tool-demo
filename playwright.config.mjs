import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  // One shared fixture server holds settings and history, so files run one at a time.
  workers: 1,
  use: { baseURL: "http://127.0.0.1:55011", channel: "chrome", headless: true },
  webServer: {
    command: "node tests/fixture-server.mjs",
    url: "http://127.0.0.1:55011",
    reuseExistingServer: false,
  },
  reporter: "list",
});
