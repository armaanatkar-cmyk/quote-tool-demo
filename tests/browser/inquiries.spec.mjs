import { test, expect } from '@playwright/test';

const row = (id, from) => {
  const date = new Date().toISOString();
  const fromEmail = `${from.toLowerCase()}@example.com`;
  return { id, from, fromEmail, subject: 'Stairs — Burnaby', preview: 'New oak treads', body: 'New oak treads', stage: 'New', chat: [{ role: 'bot', text: 'What work do you need?' }, { role: 'them', text: 'New oak treads' }], date, isRead: false, isStarred: false, labels: ['intake'], status: 'inbox', thread: { messages: [{ id: `${id}:1`, from, fromEmail, body: 'New oak treads', date }] } };
};

test('the start menu, quote page and inquiries page all lead back to each other', async ({ page }) => {
  await page.goto('/inquiries.html');
  await expect(page.getByText(/INTAKE_API_KEY/)).toBeVisible();
  await page.getByRole('link', { name: 'Menu' }).click();
  await page.locator('.room-quote').click();
  await expect(page.getByRole('textbox', { name: 'Message DemoShop' })).toBeVisible();
  await page.locator('#new-chat').click();
  expect(new URL(page.url()).pathname).toBe('/quotes.html');
  await page.goto('/?chat=abc');
  await expect(page).toHaveURL(/quotes\.html\?chat=abc/);
});

test('Intake trouble and a failed save are shown above the inquiries', async ({ page }) => {
  await page.route('**/api/inquiries', r => r.fulfill({ json: { inquiries: [row('intake_a', 'Maya'), row('intake_b', 'Sam')], warning: 'Intake could not be reached.' } }));
  await page.goto('/inquiries.html');
  await expect(page.getByRole('status')).toHaveText('Intake could not be reached.');
  await page.getByText('Sam').first().click();
  // These made-up rows are not in the database, so saving "read" fails.
  await expect(page.getByRole('status')).toHaveText('That change could not be saved. Reload and try again.');
});
