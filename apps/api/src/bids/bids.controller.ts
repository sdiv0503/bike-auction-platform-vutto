import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { CurrentUser, RequestUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BidsService } from './bids.service';

class PlaceBidDto {
  @IsInt()
  @Min(1)
  amountCents!: number;
}

@ApiTags('bids')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('auctions/:auctionId/bids')
export class BidsController {
  constructor(private readonly bids: BidsService) {}

  @Post()
  placeBid(@Param('auctionId') auctionId: string, @CurrentUser() user: RequestUser, @Body() dto: PlaceBidDto) {
    return this.bids.placeBid({ auctionId, bidderId: user.sub, amountCents: dto.amountCents });
  }
}
