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
  await expect(page).toHaveURL(/\/admin(\/|$)/);
}

/**
 * AdminShell renders its account-cluster buttons (Sign out, Two-factor
 * authentication) twice — once for the desktop sidebar, once for the
 * mobile top bar — and hides whichever doesn't apply with Tailwind's
 * responsive classes rather than removing it from the DOM. A plain
 * `getByRole("button", { name })` click is a Playwright strict-mode
 * violation here (two matches); this clicks whichever of them is
 * actually visible at the current viewport.
 */
export async function clickVisibleButton(page: Page, name: string): Promise<void> {
  const buttons = page.getByRole("button", { name });
  const count = await buttons.count();
  for (let i = 0; i < count; i++) {
    if (await buttons.nth(i).isVisible()) {
      await buttons.nth(i).click();
      return;
    }
  }
  throw new Error(`No visible button named "${name}"`);
}
