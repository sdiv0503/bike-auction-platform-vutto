import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class PaymentsService {
  constructor(private readonly config: ConfigService) {}

  async authorizeBidDeposit(input: {
    userId: string;
    stripeCustomerId: string;
    paymentMethodId: string;
    amountCents: number;
    auctionId: string;
  }) {
    const provider = this.config.get<string>('PAYMENT_PROVIDER', 'mock');

    return {
      providerPaymentIntentId: `${provider}_hold_${input.auctionId}_${input.userId}_${Date.now()}`,
      amountCents: input.amountCents
    };
  }

  async releaseHold(_providerPaymentIntentId: string) {
    return { released: true };
  }
}
