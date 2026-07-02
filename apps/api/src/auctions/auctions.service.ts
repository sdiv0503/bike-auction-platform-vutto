import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuctionStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuctionsService {
  constructor(private readonly prisma: PrismaService) {}

  forbidden(): never {
    throw new ForbiddenException('Admin access required.');
  }

  async list(filters: { status?: AuctionStatus; q?: string; make?: string }) {
    const where: Prisma.AuctionWhereInput = {
      status: filters.status,
      make: filters.make,
      OR: filters.q
        ? [
            { title: { contains: filters.q, mode: 'insensitive' } },
            { make: { contains: filters.q, mode: 'insensitive' } },
            { model: { contains: filters.q, mode: 'insensitive' } }
          ]
        : undefined
    };

    return this.prisma.auction.findMany({
      where,
      orderBy: [{ status: 'asc' }, { endsAt: 'asc' }],
      include: {
        photos: { orderBy: { sortOrder: 'asc' }, take: 1 },
        currentHighBid: {
          include: { bidder: { select: { id: true, displayName: true } } }
        },
        _count: { select: { bids: true, watches: true } }
      }
    });
  }

  async get(id: string) {
    const auction = await this.prisma.auction.findUnique({
      where: { id },
      include: {
        photos: { orderBy: { sortOrder: 'asc' } },
        bids: {
          orderBy: { acceptedAt: 'desc' },
          take: 50,
          include: { bidder: { select: { id: true, displayName: true } } }
        },
        currentHighBid: {
          include: { bidder: { select: { id: true, displayName: true } } }
        }
      }
    });
    if (!auction) throw new NotFoundException('Auction not found.');
    return auction;
  }

  async create(input: {
    title: string;
    vin: string;
    make: string;
    model: string;
    year: number;
    mileage: number;
    location: string;
    condition: string;
    description: string;
    startingPriceCents: number;
    reservePriceCents?: number;
    minIncrementCents?: number;
    photoUrl?: string;
    startsAt: string;
    endsAt: string;
  }) {
    const now = Date.now();
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const { photoUrl, ...auctionInput } = input;
    const status = startsAt.getTime() <= now && endsAt.getTime() > now ? AuctionStatus.LIVE : AuctionStatus.SCHEDULED;

    return this.prisma.auction.create({
      data: {
        ...auctionInput,
        startsAt,
        endsAt,
        status,
        currentPriceCents: input.startingPriceCents,
        minIncrementCents: input.minIncrementCents ?? 5000,
        photos: photoUrl ? { create: [{ url: photoUrl, sortOrder: 0 }] } : undefined
      }
    });
  }

  async update(
    id: string,
    input: {
      title?: string;
      make?: string;
      model?: string;
      year?: number;
      mileage?: number;
      location?: string;
      condition?: string;
      description?: string;
      startingPriceCents?: number;
      reservePriceCents?: number;
      minIncrementCents?: number;
      photoUrl?: string;
      startsAt?: string;
      endsAt?: string;
    }
  ) {
    await this.ensureAuction(id);
    const { photoUrl, startsAt, endsAt, ...rest } = input;

    const updated = await this.prisma.auction.update({
      where: { id },
      data: {
        ...rest,
        startsAt: startsAt ? new Date(startsAt) : undefined,
        endsAt: endsAt ? new Date(endsAt) : undefined,
        version: { increment: 1 }
      }
    });

    if (photoUrl) {
      await this.prisma.bikePhoto.deleteMany({ where: { auctionId: id } });
      await this.prisma.bikePhoto.create({ data: { auctionId: id, url: photoUrl, sortOrder: 0 } });
    }

    return updated;
  }

  async delete(id: string) {
    await this.ensureAuction(id);
    await this.prisma.auction.update({ where: { id }, data: { currentHighBidId: null } });
    await this.prisma.auction.delete({ where: { id } });
    return { deleted: true };
  }

  async transition(id: string, input: { action: 'start' | 'close' | 'cancel' | 'settle' | 'extend'; extendSeconds?: number }) {
    const auction = await this.prisma.auction.findUnique({ where: { id } });
    if (!auction) throw new NotFoundException('Auction not found.');

    if (input.action === 'extend') {
      return this.prisma.auction.update({
        where: { id },
        data: {
          endsAt: new Date(auction.endsAt.getTime() + (input.extendSeconds ?? 120) * 1000),
          antiSnipeExtensionCount: { increment: 1 },
          version: { increment: 1 }
        }
      });
    }

    const statusByAction = {
      start: AuctionStatus.LIVE,
      close: AuctionStatus.CLOSED,
      cancel: AuctionStatus.CANCELLED,
      settle: AuctionStatus.SETTLED
    } as const;

    return this.prisma.auction.update({
      where: { id },
      data: {
        status: statusByAction[input.action],
        version: { increment: 1 }
      }
    });
  }

  async watch(auctionId: string, userId: string) {
    await this.ensureAuction(auctionId);
    return this.prisma.watch.upsert({
      where: { userId_auctionId: { userId, auctionId } },
      update: {},
      create: { userId, auctionId },
      include: {
        auction: {
          include: {
            photos: { orderBy: { sortOrder: 'asc' }, take: 1 },
            _count: { select: { bids: true, watches: true } }
          }
        }
      }
    });
  }

  async unwatch(auctionId: string, userId: string) {
    await this.prisma.watch.deleteMany({ where: { userId, auctionId } });
    return { watched: false };
  }

  private async ensureAuction(id: string) {
    const auction = await this.prisma.auction.findUnique({ where: { id }, select: { id: true } });
    if (!auction) throw new NotFoundException('Auction not found.');
    return auction;
  }
}
