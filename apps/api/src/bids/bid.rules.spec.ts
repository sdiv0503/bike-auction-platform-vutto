import { AuctionStatus } from '@prisma/client';
import { assertBidCanBeAccepted, nextEndTime, requiredBidCents } from './bid.rules';

const liveAuction = {
  status: AuctionStatus.LIVE,
  startsAt: new Date('2026-01-01T00:00:00.000Z'),
  endsAt: new Date('2026-01-01T00:10:00.000Z'),
  currentPriceCents: 500000,
  minIncrementCents: 25000,
  antiSnipeWindowSeconds: 120,
  antiSnipeExtendSeconds: 120,
  antiSnipeExtensionCount: 0,
  maxAntiSnipeExtensions: 10
};

describe('bid rules', () => {
  it('calculates the minimum acceptable next bid', () => {
    expect(requiredBidCents(liveAuction)).toBe(525000);
  });

  it('rejects a bid below the increment', () => {
    expect(assertBidCanBeAccepted(liveAuction, 524999, new Date('2026-01-01T00:01:00.000Z'))).toEqual({
      ok: false,
      reason: 'Bid must be at least 525000 cents.'
    });
  });

  it('extends the auction when a bid lands inside the anti-sniping window', () => {
    expect(nextEndTime(liveAuction, new Date('2026-01-01T00:09:00.000Z'))).toEqual({
      endsAt: new Date('2026-01-01T00:12:00.000Z'),
      extensionCount: 1,
      extended: true
    });
  });
});
