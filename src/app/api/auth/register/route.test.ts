import { beforeEach, describe, expect, it, vi } from "vitest";

const signUp = vi.fn();
const updateProfile = vi.fn();

vi.mock("@/lib/constants", async (orig) => ({ ...(await orig<object>()), SUPABASE_CONFIGURED: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClientForRoute: async () => ({ supabase: { auth: { signUp } }, cookiesToSet: [] }),
  applyCookies: (res: Response) => res,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/staff/marketing/ref-server", () => ({ readCookie: () => null, resolveActiveLinkId: async () => null }));
vi.mock("@/lib/staff/marketing/opt-out", async (orig) => ({
  ...(await orig<object>()),
  updateProfile: (...a: unknown[]) => updateProfile(...a),
}));

import { POST } from "./route";

const register = (extra: object) =>
  POST(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "a@example.com", password: "secret1", full_name: "דנה כהן", ...extra }),
    }),
  );

describe("sign-up and marketing consent (סעיף 30א)", () => {
  beforeEach(() => {
    signUp.mockReset().mockResolvedValue({ data: { user: { id: "u1", email: "a@example.com" }, session: {} }, error: null });
    updateProfile.mockReset().mockResolvedValue({ error: null });
  });

  it("nothing ticked: no consent is recorded, and signing up still works", async () => {
    expect((await register({})).status).toBe(200);
    expect(signUp.mock.calls[0][0].options.data).toEqual({ full_name: "דנה כהן", notification_opt_in: false });
    expect(updateProfile.mock.calls[0][2]).toMatchObject({ notification_opt_in: false, marketing_consent_at: null });
  });
  it("ticked: the consent and its time are saved", async () => {
    await register({ notification_opt_in: true });
    expect(signUp.mock.calls[0][0].options.data).toMatchObject({ notification_opt_in: true, marketing_consent: "signup_v2" });
    expect(updateProfile.mock.calls[0][2]).toMatchObject({ notification_opt_in: true, marketing_consent_source: "signup" });
    expect(updateProfile.mock.calls[0][2].marketing_consent_at).toEqual(expect.any(String));
  });
});
