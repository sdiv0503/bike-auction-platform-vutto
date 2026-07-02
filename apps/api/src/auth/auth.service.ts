import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService
  ) {}

  async register(input: { email: string; password: string; displayName: string }) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        displayName: input.displayName,
        passwordHash,
        role: Role.BUYER
      }
    });

    return this.issueToken(user);
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    return this.issueToken(user);
  }

  async googleLogin(idToken: string) {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId) throw new BadRequestException('Google OAuth is not configured.');

    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    const payload = (await response.json()) as {
      aud?: string;
      email?: string;
      email_verified?: string;
      name?: string;
      error_description?: string;
    };

    if (!response.ok || payload.aud !== clientId || payload.email_verified !== 'true' || !payload.email) {
      throw new UnauthorizedException(payload.error_description ?? 'Google sign-in failed.');
    }

    const user = await this.prisma.user.upsert({
      where: { email: payload.email.toLowerCase() },
      update: {
        displayName: payload.name ?? payload.email
      },
      create: {
        email: payload.email.toLowerCase(),
        displayName: payload.name ?? payload.email,
        role: Role.BUYER
      }
    });

    return this.issueToken(user);
  }

  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        paymentVerifiedAt: true,
        defaultPaymentMethodId: true,
        createdAt: true,
        bids: {
          orderBy: { acceptedAt: 'desc' },
          take: 25,
          include: {
            auction: {
              include: {
                photos: { orderBy: { sortOrder: 'asc' }, take: 1 },
                currentHighBid: { select: { bidderId: true } }
              }
            },
            hold: true
          }
        },
        watches: {
          orderBy: { createdAt: 'desc' },
          include: {
            auction: {
              include: {
                photos: { orderBy: { sortOrder: 'asc' }, take: 1 },
                _count: { select: { bids: true, watches: true } }
              }
            }
          }
        },
        notifications: {
          orderBy: { createdAt: 'desc' },
          take: 20
        },
        depositHolds: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: {
            bid: {
              include: {
                auction: { select: { id: true, title: true, status: true } }
              }
            }
          }
        }
      }
    });

    if (!user) throw new UnauthorizedException('User not found.');
    return user;
  }

  private issueToken(user: { id: string; email: string; role: Role; displayName: string }) {
    const accessToken = this.jwt.sign(
      { sub: user.id, email: user.email, role: user.role },
      {
        secret: this.config.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret'),
        expiresIn: '15m'
      }
    );

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role
      }
    };
  }
}
