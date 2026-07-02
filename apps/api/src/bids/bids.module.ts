import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { AuctionGateway } from './auction.gateway';
import { BidsController } from './bids.controller';
import { BidsService } from './bids.service';

@Module({
  imports: [PaymentsModule],
  controllers: [BidsController],
  providers: [BidsService, AuctionGateway],
  exports: [BidsService, AuctionGateway]
})
export class BidsModule {}
