import { PrismaClient, AuctionStatus, HoldStatus, NotificationType, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const bikes = [
  {
    title: '2019 Honda CB650R',
    vin: 'JH2SC590X9K000001',
    make: 'Honda',
    model: 'CB650R',
    year: 2019,
    mileage: 12400,
    location: 'Austin, TX',
    condition: 'Clean title, minor cosmetic wear, recent valve inspection, fresh Michelin Road 6 tires.',
    description:
      'A responsive middleweight street bike with documented service, tasteful bar-end mirrors, factory exhaust, two keys, and a clean Texas title. Ideal daily rider with enough character for weekend canyon runs.',
    startingPriceCents: 450000,
    reservePriceCents: 620000,
    currentPriceCents: 575000,
    minIncrementCents: 25000,
    status: AuctionStatus.LIVE,
    endsInHours: 2,
    photos: [
      'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1558981359-219d6364c9c8?auto=format&fit=crop&w=1400&q=85'
    ]
  },
  {
    title: '2021 Yamaha MT-09 SP',
    vin: 'JYARN71E1MA000221',
    make: 'Yamaha',
    model: 'MT-09 SP',
    year: 2021,
    mileage: 8300,
    location: 'Phoenix, AZ',
    condition: 'One-owner SP trim with Ohlins rear shock, KYB fork, quickshifter, and complete service records.',
    description:
      'A sharp, torque-rich naked bike with premium suspension and a clean ownership story. Includes OEM tail tidy, frame sliders, original parts, and recent brake fluid service.',
    startingPriceCents: 720000,
    reservePriceCents: 850000,
    currentPriceCents: 810000,
    minIncrementCents: 50000,
    status: AuctionStatus.LIVE,
    endsInHours: 5,
    photos: [
      'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1591637333184-19aa84b3e01f?auto=format&fit=crop&w=1400&q=85'
    ]
  },
  {
    title: '2018 Ducati Scrambler Desert Sled',
    vin: 'ZDMKATDW7JB003118',
    make: 'Ducati',
    model: 'Scrambler Desert Sled',
    year: 2018,
    mileage: 6900,
    location: 'Denver, CO',
    condition: 'Light adventure use, fresh belts, new battery, Termignoni slip-on, and minor boot scuffs.',
    description:
      'A characterful air-cooled Ducati with long-travel suspension and tasteful upgrades. The bike presents well, starts cleanly, and includes service invoices from a Ducati specialist.',
    startingPriceCents: 640000,
    reservePriceCents: 760000,
    currentPriceCents: 640000,
    minIncrementCents: 25000,
    status: AuctionStatus.SCHEDULED,
    endsInHours: 28,
    photos: ['https://images.unsplash.com/photo-1609630875171-b1321377ee65?auto=format&fit=crop&w=1400&q=85']
  },
  {
    title: '2020 Triumph Street Triple RS',
    vin: 'SMTA554DXLT123904',
    make: 'Triumph',
    model: 'Street Triple RS',
    year: 2020,
    mileage: 10150,
    location: 'Charlotte, NC',
    condition: 'Dealer-maintained RS with Brembo brakes, TFT dash, arrow indicators, and clean title.',
    description:
      'Balanced, fast, and approachable. This Street Triple RS is the kind of bike buyers keep watching until the final minutes. Includes paddock stand spools and both keys.',
    startingPriceCents: 690000,
    reservePriceCents: 780000,
    currentPriceCents: 835000,
    minIncrementCents: 50000,
    status: AuctionStatus.CLOSED,
    endsInHours: -4,
    photos: ['https://images.unsplash.com/photo-1449426468159-d96dbf08f19f?auto=format&fit=crop&w=1400&q=85']
  },
  {
    title: '2022 Royal Enfield Himalayan',
    vin: 'ME3FSM209NV001441',
    make: 'Royal Enfield',
    model: 'Himalayan',
    year: 2022,
    mileage: 4100,
    location: 'Portland, OR',
    condition: 'Adventure-ready with pannier racks, windscreen, auxiliary lights, and clean Oregon title.',
    description:
      'Simple, rugged, and charming. This Himalayan is prepared for backroad touring with practical accessories and low mileage.',
    startingPriceCents: 320000,
    reservePriceCents: 410000,
    currentPriceCents: 385000,
    minIncrementCents: 15000,
    status: AuctionStatus.LIVE,
    endsInHours: 9,
    photos: ['https://images.unsplash.com/photo-1517846693594-1567da72af75?auto=format&fit=crop&w=1400&q=85']
  }
];

async function main() {
  const passwordHash = await bcrypt.hash('Password123!', 12);

  await prisma.depositHold.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.watch.deleteMany();
  await prisma.bid.deleteMany();
  await prisma.bikePhoto.deleteMany();
  await prisma.auction.deleteMany();
  await prisma.user.deleteMany();

  const admin = await prisma.user.create({
    data: {
      email: 'admin@example.com',
      displayName: 'Auction Admin',
      passwordHash,
      role: Role.ADMIN,
      paymentVerifiedAt: new Date()
    }
  });

  const bidder = await prisma.user.create({
    data: {
      email: 'bidder@example.com',
      displayName: 'Demo Bidder',
      passwordHash,
      role: Role.BUYER,
      stripeCustomerId: 'cus_test_demo',
      defaultPaymentMethodId: 'pm_card_visa',
      paymentVerifiedAt: new Date()
    }
  });

  const rival = await prisma.user.create({
    data: {
      email: 'rival@example.com',
      displayName: 'Canyon Collector',
      passwordHash,
      role: Role.BUYER,
      stripeCustomerId: 'cus_test_rival',
      defaultPaymentMethodId: 'pm_card_mastercard',
      paymentVerifiedAt: new Date()
    }
  });

  const now = new Date();

  for (const bike of bikes) {
    const startsAt =
      bike.status === AuctionStatus.SCHEDULED
        ? new Date(now.getTime() + 6 * 60 * 60 * 1000)
        : new Date(now.getTime() - 6 * 60 * 60 * 1000);
    const endsAt = new Date(now.getTime() + bike.endsInHours * 60 * 60 * 1000);

    const auction = await prisma.auction.create({
      data: {
        title: bike.title,
        vin: bike.vin,
        make: bike.make,
        model: bike.model,
        year: bike.year,
        mileage: bike.mileage,
        location: bike.location,
        condition: bike.condition,
        description: bike.description,
        startingPriceCents: bike.startingPriceCents,
        reservePriceCents: bike.reservePriceCents,
        currentPriceCents: bike.status === AuctionStatus.SCHEDULED ? bike.startingPriceCents : bike.currentPriceCents,
        minIncrementCents: bike.minIncrementCents,
        status: bike.status,
        startsAt,
        endsAt,
        photos: {
          create: bike.photos.map((url, sortOrder) => ({ url, sortOrder }))
        }
      }
    });

    await prisma.watch.createMany({
      data: [
        { userId: bidder.id, auctionId: auction.id },
        { userId: rival.id, auctionId: auction.id }
      ],
      skipDuplicates: true
    });

    if (bike.status !== AuctionStatus.SCHEDULED) {
      const firstBid = await prisma.bid.create({
        data: {
          auctionId: auction.id,
          bidderId: rival.id,
          amountCents: bike.startingPriceCents + bike.minIncrementCents,
          acceptedAt: new Date(now.getTime() - 90 * 60 * 1000),
          hold: {
            create: {
              userId: rival.id,
              amountCents: Math.max(10_000, Math.ceil((bike.startingPriceCents + bike.minIncrementCents) * 0.1)),
              providerPaymentIntentId: `pi_seed_rival_${auction.vin}`,
              status: HoldStatus.RELEASED
            }
          }
        }
      });

      const highBid = await prisma.bid.create({
        data: {
          auctionId: auction.id,
          bidderId: bidder.id,
          amountCents: bike.currentPriceCents,
          acceptedAt: new Date(now.getTime() - 35 * 60 * 1000),
          hold: {
            create: {
              userId: bidder.id,
              amountCents: Math.max(10_000, Math.ceil(bike.currentPriceCents * 0.1)),
              providerPaymentIntentId: `pi_seed_bidder_${auction.vin}`,
              status: bike.status === AuctionStatus.CLOSED ? HoldStatus.CAPTURED : HoldStatus.AUTHORIZED
            }
          }
        }
      });

      await prisma.auction.update({
        where: { id: auction.id },
        data: {
          currentHighBidId: highBid.id,
          currentPriceCents: highBid.amountCents
        }
      });

      await prisma.notification.create({
        data: {
          userId: rival.id,
          type: NotificationType.OUTBID,
          title: 'You were outbid',
          body: `${bidder.displayName} is now leading ${auction.title} at $${(highBid.amountCents / 100).toFixed(0)}.`
        }
      });

      if (bike.status === AuctionStatus.CLOSED) {
        await prisma.notification.create({
          data: {
            userId: bidder.id,
            type: NotificationType.AUCTION_WON,
            title: 'Auction won',
            body: `You won ${auction.title}. The deposit hold has been captured for settlement.`
          }
        });
      }

      void firstBid;
    }
  }

  await prisma.notification.create({
    data: {
      userId: admin.id,
      type: NotificationType.AUCTION_CLOSED,
      title: 'Operations note',
      body: 'Seeded marketplace includes live, scheduled, and closed inventory for local operations testing.'
    }
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
