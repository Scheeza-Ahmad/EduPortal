import { expect, signIn, test } from './support';

const portals = [
  ['super', '/super-admin'],
  ['admin', '/admin'],
  ['coordinator', '/coordinator'],
  ['teacher', '/teacher'],
  ['finance', '/finance'],
  ['student', '/student'],
] as const;

for (const [user, home] of portals) {
  test(`${user}: signs in, opens every page of the menu, stays signed in`, async ({ page }) => {
    test.slow();
    await signIn(page, user);
    await page.waitForURL(`**${home}`);
    const menu = page.locator('aside');
    await expect(menu.getByRole('link').nth(3)).toBeVisible();
    const paths = await menu.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')!));

    for (const path of paths) {
      await menu.locator(`a[href="${path}"]`).click();
      await page.waitForURL(`**${path}`);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('main h1').first(), path).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try again' }), path).toHaveCount(0);
    }

    await page.reload();
    await expect(page.locator('main h1').first()).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    await page.goto(home);
    await page.waitForURL('**/login');
  });
}

test('a wrong password is explained', async ({ page }) => {
  await signIn(page, 'admin', 'wrong-password');
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid credentials' })).toBeVisible();
});

test("a student cannot open the admin's pages", async ({ page }) => {
  await signIn(page, 'student');
  await page.waitForURL('**/student');
  await page.goto('/admin/teachers');
  await page.waitForURL((url) => !url.pathname.startsWith('/admin'));
});
