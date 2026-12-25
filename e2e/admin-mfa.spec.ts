import { config as loadEnv } from "dotenv";

import { createClient } from "@supabase/supabase-js";
import { test, expect, type Page } from "@playwright/test";

import { clickVisibleButton, signInAsAdmin } from "./helpers/admin";
import { totpCode } from "./helpers/totp";

loadEnv({ path: ".env.local" });

const TEST_PASSWORD = "e2e-not-a-real-secret!";

/**
 * Found in review (Greptile, PR #53): every browser project (and retry)
 * running this spec against one pre-seeded, shared MFA account collided —
 * whichever ran first left a verified factor behind, so every other
 * project's "Set up two-factor authentication" button never even
 * rendered (the enrol screen shows "already set up" once any factor
 * exists), and concurrent enrolment could also race two different
 * factors against AdminLogin's "pick the first verified one" logic.
 *
 * Fixed by giving every project/retry its own throwaway account, created
 * here directly (same createUser() call seed-admin-e2e.ts's own
 * createTestUser() makes — not worth a shared lib for this one extra call
 * site) rather than pre-seeded, so there's no account to share in the
 * first place. Needs the same local-only guard as seed-admin-e2e.ts: this
 * creates a confirmed admin with a fixed, public password, so it must
 * never run against a real project.
 */
async function createThrowawayAdminAccount(testId: string): Promise<string> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Set them in .env.local (git-ignored)."
    );
  }
  const { hostname } = new URL(supabaseUrl);
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(
      `Refusing to run against ${supabaseUrl} — this spec only targets the local Supabase CLI stack ` +
        `(127.0.0.1/localhost), never a real project.`
    );
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const email = `e2e-admin-mfa-${testId}@example.test`;
  const { error } = await supabase.auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: true,
    app_metadata: { role: "admin" },
  });
  if (error) throw error;
  return email;
}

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
  test("enrolling two-factor authentication, then signing in again, both work with real TOTP codes", async (
    { page },
    testInfo
  ) => {
    // Found in review (Greptile, PR #53): waiting for a fresh TOTP step
    // can itself take up to ~30s in the worst case, on top of enrolment,
    // navigation and two sign-ins — all sharing Playwright's 30s default
    // per-test timeout. Give this one real room.
    test.setTimeout(90_000);

    const adminMfaEmail = await createThrowawayAdminAccount(`${testInfo.testId}-${testInfo.retry}`);

    await signInAsAdmin(page, adminMfaEmail, TEST_PASSWORD);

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
    await page.getByLabel("Email").fill(adminMfaEmail);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Enter the 6-digit code from your authenticator app.")).toBeVisible();

    const challengeCode = await waitForNextTotpStep(secret, enrolCode);
    await otpInput(page).fill(challengeCode);
    await expect(page).toHaveURL(/\/admin(\/|$)/);
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  });
});
