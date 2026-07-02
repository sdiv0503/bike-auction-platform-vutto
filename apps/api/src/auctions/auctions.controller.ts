import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuctionStatus, Role } from '@prisma/client';
import { IsDateString, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { CurrentUser, RequestUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuctionsService } from './auctions.service';

class CreateAuctionDto {
  @IsString()
  title!: string;

  @IsString()
  vin!: string;

  @IsString()
  make!: string;

  @IsString()
  model!: string;

  @IsInt()
  @Min(1900)
  year!: number;

  @IsInt()
  @Min(0)
  mileage!: number;

  @IsString()
  location!: string;

  @IsString()
  condition!: string;

  @IsString()
  description!: string;

  @IsInt()
  @Min(1)
  startingPriceCents!: number;

  @IsOptional()
  @IsInt()
  reservePriceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  minIncrementCents?: number;

  @IsOptional()
  @IsString()
  photoUrl?: string;

  @IsDateString()
  startsAt!: string;

  @IsDateString()
  endsAt!: string;
}

class UpdateAuctionDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  make?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsInt()
  @Min(1900)
  year?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  mileage?: number;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  condition?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  startingPriceCents?: number;

  @IsOptional()
  @IsInt()
  reservePriceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  minIncrementCents?: number;

  @IsOptional()
  @IsString()
  photoUrl?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;
}

class TransitionAuctionDto {
  @IsString()
  action!: 'start' | 'close' | 'cancel' | 'settle' | 'extend';

  @IsOptional()
  @IsInt()
  @Min(1)
  extendSeconds?: number;
}

@ApiTags('auctions')
@Controller('auctions')
export class AuctionsController {
  constructor(private readonly auctions: AuctionsService) {}

  @Get()
  list(
    @Query('status') status?: AuctionStatus,
    @Query('q') q?: string,
    @Query('make') make?: string
  ) {
    return this.auctions.list({ status, q, make });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.auctions.get(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post()
  create(@CurrentUser() user: RequestUser, @Body() dto: CreateAuctionDto) {
    if (user.role !== Role.ADMIN) {
      return this.auctions.forbidden();
    }
    return this.auctions.create(dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  update(@Param('id') id: string, @CurrentUser() user: RequestUser, @Body() dto: UpdateAuctionDto) {
    if (user.role !== Role.ADMIN) {
      return this.auctions.forbidden();
    }
    return this.auctions.update(id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  delete(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    if (user.role !== Role.ADMIN) {
      return this.auctions.forbidden();
    }
    return this.auctions.delete(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post(':id/watch')
  watch(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.auctions.watch(id, user.sub);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete(':id/watch')
  unwatch(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.auctions.unwatch(id, user.sub);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch(':id/lifecycle')
  transition(@Param('id') id: string, @CurrentUser() user: RequestUser, @Body() dto: TransitionAuctionDto) {
    if (user.role !== Role.ADMIN) {
      return this.auctions.forbidden();
    }
    return this.auctions.transition(id, dto);
  }
}
