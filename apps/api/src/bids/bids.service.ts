import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuctionStatus, HoldStatus, NotificationType, Prisma } from '@prisma/client';
import { EmailService } from '../email/email.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuctionGateway } from './auction.gateway';
import { assertBidCanBeAccepted, nextEndTime } from './bid.rules';

@Injectable()
export class BidsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly email: EmailService,
    private readonly gateway: AuctionGateway
  ) {}

  async placeBid(input: { auctionId: string; bidderId: string; amountCents: number }) {
    const result = await this.withSerializableRetry(() => this.acceptBid(input));

    if (result.previousHoldId) {
      await this.payments.releaseHold(result.previousHoldId);
    }

    if (result.previousOutbid) {
      await this.email.sendOutbidEmail(result.previousOutbid);
    }

    this.gateway.emitBidAccepted(input.auctionId, {
      auctionId: input.auctionId,
      bid: result.bid,
      currentPriceCents: result.auction.currentPriceCents,
      endsAt: result.auction.endsAt,
      status: AuctionStatus.LIVE,
      extended: result.extended
    });

    return result;
  }

  private async acceptBid(input: { auctionId: string; bidderId: string; amountCents: number }) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Auction" WHERE id = ${input.auctionId} FOR UPDATE`;

        const [auction, bidder] = await Promise.all([
          tx.auction.findUnique({
            where: { id: input.auctionId },
            include: {
              currentHighBid: {
                include: {
                  hold: true,
                  bidder: { select: { id: true, displayName: true, email: true } }
                }
              }
            }
          }),
          tx.user.findUnique({ where: { id: input.bidderId } })
        ]);

        if (!auction) throw new NotFoundException('Auction not found.');
        if (!bidder) throw new NotFoundException('Bidder not found.');
        if (!bidder.paymentVerifiedAt || !bidder.stripeCustomerId || !bidder.defaultPaymentMethodId) {
          throw new BadRequestException('A verified payment method is required before bidding.');
        }

        const validation = assertBidCanBeAccepted(auction, input.amountCents);
        if (!validation.ok) throw new BadRequestException(validation.reason);

        const previousHighBid = auction.currentHighBid;
        if (previousHighBid?.bidderId === input.bidderId) {
          throw new BadRequestException('You are already the high bidder.');
        }

        const hold = await this.payments.authorizeBidDeposit({
          userId: bidder.id,
          stripeCustomerId: bidder.stripeCustomerId,
          paymentMethodId: bidder.defaultPaymentMethodId,
          amountCents: this.depositAmountCents(input.amountCents),
          auctionId: auction.id
        });

        const bid = await tx.bid.create({
          data: {
            auctionId: auction.id,
            bidderId: bidder.id,
            amountCents: input.amountCents,
            hold: {
              create: {
                userId: bidder.id,
                amountCents: hold.amountCents,
                providerPaymentIntentId: hold.providerPaymentIntentId,
                status: HoldStatus.AUTHORIZED
              }
            }
          },
          include: {
            bidder: { select: { id: true, displayName: true } },
            hold: true
          }
        });

        const antiSnipe = nextEndTime(auction);
        const updatedAuction = await tx.auction.update({
          where: { id: auction.id },
          data: {
            currentHighBidId: bid.id,
            currentPriceCents: bid.amountCents,
            endsAt: antiSnipe.endsAt,
            antiSnipeExtensionCount: antiSnipe.extensionCount,
            version: { increment: 1 }
          }
        });

        if (previousHighBid) {
          await tx.notification.create({
            data: {
              userId: previousHighBid.bidderId,
              type: NotificationType.OUTBID,
              title: 'You were outbid',
              body: `${bidder.displayName} is now leading ${auction.title} at $${(bid.amountCents / 100).toFixed(2)}.`
            }
          });
        }

        return {
          bid,
          auction: updatedAuction,
          previousHoldId: previousHighBid?.hold?.providerPaymentIntentId,
          previousOutbid: previousHighBid
            ? {
                to: previousHighBid.bidder.email,
                bidderName: bidder.displayName,
                auctionTitle: auction.title,
                amountCents: bid.amountCents
              }
            : undefined,
          extended: antiSnipe.extended
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 10_000
      }
    );
  }

  private depositAmountCents(bidAmountCents: number) {
    return Math.max(10_000, Math.ceil(bidAmountCents * 0.1));
  }

  private async withSerializableRetry<T>(operation: () => Promise<T>) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        if (!this.isTransientTransactionError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  private isTransientTransactionError(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2034'
    );
  }
}
