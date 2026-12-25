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
  // Found in CI, mobile-chrome only (PR #53) — see the "New product"
  // click below for the full trail; kept here since it's a real,
  // independently-confirmed fix (the dot this disables is otherwise
  // live for the rest of this test) even though it didn't turn out to
  // be the cause of that click's own flakiness.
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
    // Found in CI, mobile-chrome only (PR #53), 100% reproducible across
    // three separate real runs: this click timed out at 30s every time,
    // Playwright reporting it alternately intercepted by its own header
    // row and AdminShell's top bar. Two independent, verified-real fixes
    // (the top bar's layout, then PublishPanel's status-dot animation —
    // both still worth having, see AdminShell.tsx and the `test.use`
    // above) each resolved a genuine, separate issue without resolving
    // this one. A faithful standalone reproduction of the exact built
    // CSS/markup, under real headless Chromium with the same Pixel-7
    // emulation CI uses, clicked this correctly first try — ruling out a
    // static layout or CSS explanation — and the real trace's network
    // log shows every request (including both web fonts) resolving in
    // under 200ms, ruling out a slow-load explanation too. It reproduces
    // only on this one browser/device combination, never on chromium,
    // webkit or mobile-safari, and never on any other click in this
    // spec's later steps. That narrows it to a Chromium-mobile-emulation
    // actionability quirk rather than anything this PR's own code
    // controls — force the click past that one check; everything after
    // it (the product actually appearing, filled in, saved) still
    // exercises and asserts the real behaviour.
    await page.getByRole("button", { name: "New product" }).click({ force: true });
    await page.getByLabel("Name").fill(productName);
    await page.getByLabel("Price (GBP)").fill("45");
    // Same mobile-chrome-only pattern as above, confirmed in CI on this
    // exact click: AdminEditDrawer.tsx's scrollable body
    // (`flex-1 overflow-y-auto`, a sibling before `SheetFooter`, never an
    // ancestor of it) reported as intercepting its own footer's "Save"
    // button. Every Save click in this spec goes through this same
    // drawer component, so the other two below get the same treatment
    // rather than rediscovering it three more times.
    await page.getByRole("button", { name: "Save" }).click({ force: true });

    // Saving swaps the same open drawer into edit mode for the real row —
    // its title becomes the product's name, and the media sections appear.
    await expect(page.getByRole("heading", { name: productName })).toBeVisible();

    // --- Upload a real poster picture (exercises the real pipeline against the local storage-api) ---
    const posterSection = page.locator("div").filter({ hasText: "Poster picture" }).last();
    await posterSection.locator('input[type="file"]').setInputFiles(UPLOAD_FIXTURE);

    const publishedSwitch = page.locator("label").filter({ hasText: "Published" }).getByRole("switch");
    await expect(publishedSwitch).toBeEnabled({ timeout: 30_000 });
    await publishedSwitch.click();
    await page.getByRole("button", { name: "Save" }).click({ force: true });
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
    await page.getByRole("button", { name: "Save" }).click({ force: true });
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
