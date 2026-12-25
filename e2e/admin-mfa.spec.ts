import { test, expect, type Page } from "@playwright/test";

import { clickVisibleButton, signInAsAdmin } from "./helpers/admin";
import { totpCode } from "./helpers/totp";

// Same throwaway, test-only account scripts/seed-admin-e2e.ts creates — no
// factor yet, since a verified TOTP factor can only be created through the
// real enrol/challenge/verify flow (it needs a user session, not the
// service-role key this spec's seed script uses).
const ADMIN_MFA_EMAIL = "e2e-admin-mfa@example.test";
const TEST_PASSWORD = "e2e-not-a-real-secret!";

/** InputOTP's visually-hidden real input — same selector AdminLogin.test.tsx's own RTL test already uses. */
function otpInput(page: Page) {
  return page.locator('input[inputmode="numeric"]');
}

/**
 * GoTrue rejects reusing the exact same TOTP code within the 30s step it
 * was issued for (anti-replay) — this spec verifies a code twice
 * (enrolment, then the real sign-in challenge), so the second one has to
 * fall in a different step from the first.
 */
async function waitForNextTotpStep(secret: string, previousCode: string): Promise<string> {
  let code = totpCode(secret);
  while (code === previousCode) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    code = totpCode(secret);
  }
  return code;
}

/**
 * Phase 4 T11's "MFA works" security check — a genuine, authenticator-
 * app-free proof of the whole TOTP round trip (enrol, then a real
 * sign-in challenge), computing real codes from the real secret GoTrue
 * issues (e2e/helpers/totp.ts), not a mock.
 */
test.describe("admin MFA (T11 security check)", () => {
  test("enrolling two-factor authentication, then signing in again, both work with real TOTP codes", async ({
    page,
  }) => {
    await signInAsAdmin(page, ADMIN_MFA_EMAIL, TEST_PASSWORD);

    await page.goto("/admin/mfa-setup");
    await page.getByRole("button", { name: "Set up two-factor authentication" }).click();

    const secret = await page.locator("code").innerText();
    expect(secret.length).toBeGreaterThan(0);

    const enrolCode = totpCode(secret);
    await otpInput(page).fill(enrolCode);
    await expect(page.getByText("Two-factor authentication is set up on this account.")).toBeVisible();

    await page.goto("/admin");
    await clickVisibleButton(page, "Sign out");
    await expect(page).toHaveURL(/\/admin\/login/);

    // Signing in again now needs the challenge step — AdminLogin's own
    // needsMfaChallenge() reads the real, just-enrolled factor.
    await page.goto("/admin/login");
    await page.getByLabel("Email").fill(ADMIN_MFA_EMAIL);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Enter the 6-digit code from your authenticator app.")).toBeVisible();

    const challengeCode = await waitForNextTotpStep(secret, enrolCode);
    await otpInput(page).fill(challengeCode);
    await expect(page).toHaveURL(/\/admin(\/|$)/);
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  });
});
