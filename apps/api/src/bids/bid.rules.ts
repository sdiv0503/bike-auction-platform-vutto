import { AuctionStatus } from '@prisma/client';

export type AuctionBidSnapshot = {
  status: AuctionStatus;
  startsAt: Date;
  endsAt: Date;
  currentPriceCents: number;
  minIncrementCents: number;
  antiSnipeWindowSeconds: number;
  antiSnipeExtendSeconds: number;
  antiSnipeExtensionCount: number;
  maxAntiSnipeExtensions: number;
};

export function requiredBidCents(auction: Pick<AuctionBidSnapshot, 'currentPriceCents' | 'minIncrementCents'>) {
  return auction.currentPriceCents + auction.minIncrementCents;
}

export function assertBidCanBeAccepted(auction: AuctionBidSnapshot, amountCents: number, now = new Date()) {
  if (auction.status !== AuctionStatus.LIVE) {
    return { ok: false as const, reason: 'Auction is not live.' };
  }
  if (auction.startsAt > now || auction.endsAt <= now) {
    return { ok: false as const, reason: 'Auction is outside its live bidding window.' };
  }
  const minimum = requiredBidCents(auction);
  if (amountCents < minimum) {
    return { ok: false as const, reason: `Bid must be at least ${minimum} cents.` };
  }
  return { ok: true as const };
}

export function nextEndTime(auction: AuctionBidSnapshot, now = new Date()) {
  const remainingMs = auction.endsAt.getTime() - now.getTime();
  const insideWindow = remainingMs <= auction.antiSnipeWindowSeconds * 1000;
  const canExtend = auction.antiSnipeExtensionCount < auction.maxAntiSnipeExtensions;
  if (!insideWindow || !canExtend) {
    return {
      endsAt: auction.endsAt,
      extensionCount: auction.antiSnipeExtensionCount,
      extended: false
    };
  }

  return {
    endsAt: new Date(auction.endsAt.getTime() + auction.antiSnipeExtendSeconds * 1000),
    extensionCount: auction.antiSnipeExtensionCount + 1,
    extended: true
  };
}
