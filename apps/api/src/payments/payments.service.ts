import { Injectable } from '@nestjs/common';

@Injectable()
export class PaymentsService {
  async authorizeBidDeposit(input: {
    userId: string;
    stripeCustomerId: string;
    paymentMethodId: string;
    amountCents: number;
    auctionId: string;
  }) {
    return {
      providerPaymentIntentId: `pi_test_${input.auctionId}_${input.userId}_${Date.now()}`,
      amountCents: input.amountCents
    };
  }

  async releaseHold(_providerPaymentIntentId: string) {
    return { released: true };
  }
}
