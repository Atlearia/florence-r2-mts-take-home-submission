// Leave a synthetic draft through the same review and discard controls a user sees.
async function home(page) {
  for (let i = 0; i < 10; i++) {
    if (await page.locator('.talk').count()) return;
    const homeTab = page.getByRole('button', { name: 'Home', exact: true });
    if (await homeTab.count()) {
      await homeTab.click();
      await page.locator('.talk').waitFor();
      return;
    }
    const discard = page.locator('[data-do=discard]');
    if (await discard.count()) await discard.click();
    else await page.locator('header [data-do=back]').first().click();
  }
  throw Error('Could not return to Home');
}

async function signOut(page) {
  await home(page);
  await page.getByRole('button', { name: 'My profile', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
}

module.exports = { home, signOut };
