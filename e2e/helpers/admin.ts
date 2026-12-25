import { expect, type Page } from "@playwright/test";

/**
 * Fills and submits AdminLogin's credentials step and waits for the
 * redirect into the guarded /admin/* area. Only for a user with no MFA
 * factor enrolled yet (AdminLogin.tsx skips straight to `step: "done"` in
 * that case) — e2e/admin-mfa.spec.ts drives the MFA challenge step itself.
 */
export async function signInAsAdmin(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Found in review (Greptile, PR #53): /\/admin(\/|$)/ also matches
  // "/admin/login" itself (the "/" right after "/admin" in "/admin/login"
  // satisfies the "(\/|$)" alternative), so this previously passed even
  // while still stuck on the login form. Exclude the login route
  // explicitly; every real post-sign-in destination (the default "/admin",
  // or a deep-link redirect target such as "/admin/enquiries") is fine.
  await expect(page).toHaveURL(/\/admin(?!\/login)(\/|$)/);
}

/**
 * AdminShell renders its account-cluster buttons (Sign out, Two-factor
 * authentication) twice — once for the desktop sidebar, once for the
 * mobile top bar — and hides whichever doesn't apply with Tailwind's
 * responsive classes rather than removing it from the DOM. A plain
 * `getByRole("button", { name })` click is a Playwright strict-mode
 * violation here (two matches); this clicks whichever of them is
 * actually visible at the current viewport.
 *
 * Found in review (Greptile, PR #53): a single, instant `count()`/
 * `isVisible()` pass doesn't wait for a lazy-loaded route to render, so
 * calling this right after a `page.goto()` could see zero buttons yet and
 * throw even though one appears a moment later. `expect.poll` retries the
 * whole lookup until one is visible (or the timeout elapses).
 */
export async function clickVisibleButton(
  page: Page,
  name: string,
  options?: { timeout?: number }
): Promise<void> {
  const buttons = page.getByRole("button", { name });
  const findVisibleIndex = async (): Promise<number> => {
    const count = await buttons.count();
    for (let i = 0; i < count; i++) {
      if (await buttons.nth(i).isVisible()) return i;
    }
    return -1;
  };
  await expect
    .poll(findVisibleIndex, { timeout: options?.timeout ?? 10_000 })
    .toBeGreaterThanOrEqual(0);
  const index = await findVisibleIndex();
  if (index === -1) throw new Error(`No visible button named "${name}"`);
  await buttons.nth(index).click();
}

/**
 * Found in CI (PR #53, every project — chromium/webkit/mobile-safari/
 * mobile-chrome — not just the mobile-chrome-only quirk documented at
 * e2e/admin-flow.spec.ts's "New product" click): a `{ force: true }`
 * click skips Playwright's own "stable" actionability wait, which is
 * what normally waits out AdminEditDrawer's 500ms slide-in (Radix's
 * `sheetVariants`: `animate-in slide-in-from-right duration-500`,
 * confirmed present and still running in the CI trace at the moment a
 * force-clicked "Save" failed with "Element is outside of the
 * viewport" — the drawer was still sliding in from off-screen). Call
 * this right after a click that opens an `AdminEditDrawer`, before any
 * `{ force: true }` click inside it, so that click lands once the
 * drawer has actually finished sliding into place.
 */
export async function waitForDrawerOpenAnimation(page: Page): Promise<void> {
  await page.getByRole("dialog").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}
