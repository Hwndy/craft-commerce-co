import path from "node:path";
import { fileURLToPath } from "node:url";

import { test, expect } from "@playwright/test";

import { clickVisibleButton, signInAsAdmin } from "./helpers/admin";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_FIXTURE = path.join(__dirname, "fixtures", "admin-upload-test.png");

// Same throwaway, test-only account scripts/seed-admin-e2e.ts creates in
// CI (and that any local `supabase start` + that script also creates).
const ADMIN_EMAIL = "e2e-admin@example.test";
const NONADMIN_EMAIL = "e2e-nonadmin@example.test";
const TEST_PASSWORD = "e2e-not-a-real-secret!";

const CONTACT_BODY_MARKER = "E2E quality-pass check — contact body edit.";

/**
 * Phase 4 T11's golden path (phases/PHASE-4-admin-cms.md): sign in, create
 * a product with a real upload, publish, see it on the public site, edit
 * a page, export enquiries, sign out, non-admin blocked. One spec so the
 * steps share state naturally, run on every configured project (including
 * mobile-safari — this flow never touches the film/HLS path that
 * e2e/accessibility.spec.ts's D-27 WebKit skip is about).
 */
test.describe("admin quality pass (T11)", () => {
  // Found in CI (mobile-chrome only, PR #53, confirmed against a real
  // trace): once this test reaches "Site updating" (PublishPanel.tsx),
  // its status line shows a continuously `animate-pulse`-d dot for the
  // rest of the run. Only headless Chromium's mobile-emulation project
  // treated that as making the top bar (and, transitively, the page
  // below it) never settle — "New product" and later clicks kept timing
  // out with a 30s "waiting for element to be stable"/"intercepts
  // pointer events" loop, alternating between the real target and its
  // ancestors, even after the top-bar layout itself was fixed to not
  // overflow (same PR, AdminShell.tsx). webkit, mobile-safari and desktop
  // chromium never showed it. The app already has a reduced-motion path
  // for this exact dot (`motion-reduce:animate-none`) — using it here
  // removes the animation Chromium was tripping on, scoped to this file
  // only, so no other spec's real-motion assertions are affected.
  test.use({ reducedMotion: "reduce" });


  test("sign in, create and publish a product, see it live, edit a page, export enquiries, sign out, non-admin blocked", async ({
    page,
  }, testInfo) => {
    // Unique per test run/project — chromium/webkit/mobile-chrome/
    // mobile-safari all run this same spec in parallel against one
    // shared local Supabase stack, so a fixed name would make the
    // /list/shop-floor check below ambiguous between runs.
    const productName = `E2E Admin Flow Test Belt ${testInfo.testId}`;

    await signInAsAdmin(page, ADMIN_EMAIL, TEST_PASSWORD);

    // PublishPanel's status line starts in a "Checking…" pending state
    // and resolves moments after mount — wait past it before the first
    // click so the rest of this test isn't racing that initial fetch.
    await expect(
      page.locator("[data-publish-panel]").getByRole("status")
    ).not.toHaveText(/Checking when the site was last published/);

    // --- Create a product (metadata only — no media section until it's a real row) ---
    await page.getByRole("button", { name: "New product" }).click();
    await page.getByLabel("Name").fill(productName);
    await page.getByLabel("Price (GBP)").fill("45");
    await page.getByRole("button", { name: "Save" }).click();

    // Saving swaps the same open drawer into edit mode for the real row —
    // its title becomes the product's name, and the media sections appear.
    await expect(page.getByRole("heading", { name: productName })).toBeVisible();

    // --- Upload a real poster picture (exercises the real pipeline against the local storage-api) ---
    const posterSection = page.locator("div").filter({ hasText: "Poster picture" }).last();
    await posterSection.locator('input[type="file"]').setInputFiles(UPLOAD_FIXTURE);

    const publishedSwitch = page.locator("label").filter({ hasText: "Published" }).getByRole("switch");
    await expect(publishedSwitch).toBeEnabled({ timeout: 30_000 });
    await publishedSwitch.click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: productName })).toBeHidden();

    // --- Publish changes (T10) ---
    // Tolerant of D-103's one-publish-per-minute rate limit: the four
    // configured projects run this spec in parallel against one shared
    // local Supabase stack, so this click can land within a minute of
    // another project's successful publish. Either outcome (a real
    // publish, or the rate-limit toast) proves the control itself works;
    // re-proving the rate limit's own behaviour is adminPublish.test.ts's
    // job, not this e2e spec's.
    //
    // Found in review (Greptile, PR #53): matching both the status line's
    // text AND a rate-limit toast's text with one `getByText(regex)` broke
    // under exactly the scenario this was meant to tolerate — once another
    // project had already published, the status line shows "Last
    // published"/"Site updating" *before* this click, and a rate-limited
    // click adds a toast with "published less than a minute ago" on top,
    // so the single locator resolves to two visible matches at once and
    // `toBeVisible()` fails. PublishPanel's own status line
    // (`[data-publish-panel]`'s `role="status"`) always shows exactly one
    // of "Not published yet"/"Site updating"/"Last published" once it's
    // loaded, regardless of which project's click actually landed, so
    // checking that alone is enough and never ambiguous.
    await page.getByRole("button", { name: "Publish changes" }).click();
    await expect(
      page.locator("[data-publish-panel]").getByRole("status").filter({ hasText: /Last published|Site updating/ })
    ).toBeVisible();

    // --- See it on the public site (the list view — no film/canvas needed) ---
    await page.goto("/list/shop-floor");
    await expect(page.getByRole("link").filter({ hasText: productName })).toBeVisible();

    // --- Edit a page ---
    await page.goto("/admin/pages");
    await page.getByRole("button", { name: "Contact" }).click();
    await page.getByLabel("Body").fill(CONTACT_BODY_MARKER);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: "Contact" })).toBeHidden();
    // Reopen to confirm it actually persisted, not just that the drawer closed.
    await page.getByRole("button", { name: "Contact" }).click();
    await expect(page.getByLabel("Body")).toHaveValue(CONTACT_BODY_MARKER);
    await page.keyboard.press("Escape");

    // --- Export enquiries ---
    await page.goto("/admin/enquiries");
    await expect(page.getByText("E2E Test Visitor")).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("enquiries.csv");

    // --- Sign out ---
    await clickVisibleButton(page, "Sign out");
    await expect(page).toHaveURL(/\/admin\/login/);

    // --- Non-admin blocked ---
    await signInAsAdmin(page, NONADMIN_EMAIL, TEST_PASSWORD);
    await expect(page.getByRole("heading", { name: "No access" })).toBeVisible();
  });
});
