import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  resolveProfileAccountId: vi.fn(),
  decrypt: vi.fn(),
  verifyPhoneNumber: vi.fn(),
  getSubscribedApps: vi.fn(),
  checkRateLimit: vi.fn(),
  query: {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
  },
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock('@/lib/auth/session-user', () => ({
  getSessionUser: mocks.getSessionUser,
  resolveProfileAccountId: mocks.resolveProfileAccountId,
}));

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: mocks.decrypt,
}));

vi.mock('@/lib/whatsapp/meta-api', () => ({
  verifyPhoneNumber: mocks.verifyPhoneNumber,
  getSubscribedApps: mocks.getSubscribedApps,
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: mocks.checkRateLimit,
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: {
    whatsappAdmin: { limit: 30, windowMs: 60_000 },
  },
}));

import { GET } from './route';

const config = {
  access_token: 'encrypted-token',
  phone_number_id: 'phone-123',
  waba_id: 'waba-123',
  registered_at: '2026-12-15T10:00:00.000Z',
  last_registration_error: null,
  subscribed_apps_at: null,
};

describe('GET /api/whatsapp/config/verify-registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    process.env.META_APP_ID = 'wacrm-app-id';

    mocks.query.select.mockReturnThis();
    mocks.query.eq.mockReturnThis();
    mocks.query.maybeSingle.mockResolvedValue({ data: config });
    mocks.supabase.from.mockReturnValue(mocks.query);

    mocks.getSessionUser.mockResolvedValue({
      ok: true,
      supabase: mocks.supabase,
      user: { id: 'user-1' },
    });

    mocks.resolveProfileAccountId.mockResolvedValue('account-1');
    mocks.decrypt.mockReturnValue('decrypted-token');
    mocks.verifyPhoneNumber.mockResolvedValue({});
    mocks.getSubscribedApps.mockResolvedValue([
      {
        whatsapp_business_api_data: {
          id: 'wacrm-app-id',
          name: 'WACRM Test',
        },
      },
    ]);

    mocks.checkRateLimit.mockReturnValue({
      success: true,
      remaining: 29,
      reset: Date.now() + 60_000,
      limit: 30,
    });
  });

  it('reports live when WACRM is subscribed to the WABA', async () => {
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.live).toBe(true);
    expect(body.checks.waba_subscribed_to_app).toBe(true);
    expect(body.checks.phone_metadata_ok).toBe(true);
    expect(body.checks.locally_marked_registered).toBe(true);
  });

  it('reports not live when another app is subscribed instead of WACRM', async () => {
    mocks.getSubscribedApps.mockResolvedValue([
      {
        whatsapp_business_api_data: {
          id: 'another-app-id',
          name: 'Another App',
        },
      },
    ]);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.live).toBe(false);
    expect(body.checks.waba_subscribed_to_app).toBe(false);
    expect(body.errors).toContain(
      'WACRM is not listed among the apps subscribed to this WhatsApp Business Account.'
    );
  });

  it('does not confirm subscription when META_APP_ID is missing', async () => {
    delete process.env.META_APP_ID;

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.live).toBe(false);
    expect(body.checks.waba_subscribed_to_app).toBe(null);
    expect(body.errors).toContain(
      'Unable to verify WACRM subscription because META_APP_ID is not configured.'
    );
  });
});
