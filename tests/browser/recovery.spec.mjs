import { test, expect } from '@playwright/test';

test('a cut-off quote stream reconnects to its saved result', async ({ page }) => {
  let requestId;
  await page.route('**/api/chats/*/messages', async route => {
    requestId = route.request().postDataJSON().requestId;
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    // Simulate losing the stream after acceptance, before the reply arrives.
    await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: JSON.stringify({ type: 'request', requestId }) + '\n' });
  });
  await page.goto('/quotes.html');
  await page.getByRole('textbox', { name: 'Message DemoShop' }).fill('Build a wood slat accent wall');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('button', { name: 'Generate quote' })).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: 'Generate quote' }).click();
  await expect(page.locator('.qcard')).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: 'Retry last message' })).toHaveCount(0);
  await expect(page.locator('.qcard')).toHaveCount(1);
  expect(requestId).toBeTruthy();
});
