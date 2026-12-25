/**
 * Phase 4 T11 (quality pass). Creates the throwaway Supabase Auth users
 * e2e/admin-flow.spec.ts signs in as, plus one seeded enquiry row so the
 * CSV-export step has something to export. (e2e/admin-mfa.spec.ts creates
 * its own, per-run throwaway admin account directly — see that file's own
 * comment for why a pre-seeded shared account doesn't work for it.)
 *
 * This is NOT scripts/make-admin.ts's job (that assumes a real, already-
 * invited owner account) — it creates the users outright via the Auth
 * admin API, bypassing the real invite-email flow entirely. Only safe
 * against a throwaway stack that's destroyed every run: local dev or CI,
 * never a real project.
 *
 * Usage: npx tsx scripts/seed-admin-e2e.ts
 *
 * Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local (local)
 * or the environment (CI) — same convention as every other scripts/*.ts.
 * The password below is a fixed, obviously-fake constant, not a real
 * secret: it only ever unlocks a local/CI Supabase stack that's gone again
 * at the end of the run, the same non-sensitivity class as this repo's own
 * CI-only `VITE_OWNER_EMAIL: owner-ci@example.com` placeholder.
 */
import { config as loadEnv } from "dotenv";

import { createClient } from "@supabase/supabase-js";

loadEnv({ path: ".env.local" });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Set them in .env.local (git-ignored)."
  );
  process.exit(1);
}

// Found in review (Greptile, PR #53): .env.local is also where
// scripts/make-admin.ts's own docs point the owner to set the *real*
// project's SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY — running this script
// against that same file unmodified would create confirmed, fixed-password
// admin accounts on the real project. Refuse anything that isn't the
// local Supabase CLI stack (always a loopback URL, in local dev and in CI
// alike, since `supabase start` only ever binds to localhost).
const { hostname } = new URL(SUPABASE_URL);
if (hostname !== "127.0.0.1" && hostname !== "localhost") {
  console.error(
    `Refusing to run against ${SUPABASE_URL} — this script only targets the local Supabase CLI stack ` +
      `(127.0.0.1/localhost), never a real project. Run \`supabase start\` and point SUPABASE_URL at it.`
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// Exported so e2e/admin-flow.spec.ts imports the exact same constants
// rather than duplicating them.
export const E2E_TEST_PASSWORD = "e2e-not-a-real-secret!";
export const E2E_ADMIN_EMAIL = "e2e-admin@example.test";
export const E2E_NONADMIN_EMAIL = "e2e-nonadmin@example.test";

async function createTestUser(email: string, { admin }: { admin: boolean }): Promise<void> {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: E2E_TEST_PASSWORD,
    email_confirm: true,
    app_metadata: admin ? { role: "admin" } : {},
  });
  if (error) throw error;
  console.log(`Created ${email} (${data.user.id})${admin ? ", role=admin" : ""}.`);
}

async function seedEnquiry(): Promise<void> {
  const { error } = await supabase.from("enquiries").insert({
    name: "E2E Test Visitor",
    email: "e2e-visitor@example.test",
    message: "Is the No.3 belt available in a smaller size?",
  });
  if (error) throw error;
  console.log("Seeded one enquiry for the CSV-export check.");
}

async function main(): Promise<void> {
  await createTestUser(E2E_ADMIN_EMAIL, { admin: true });
  await createTestUser(E2E_NONADMIN_EMAIL, { admin: false });
  await seedEnquiry();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
