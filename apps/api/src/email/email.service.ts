import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly config: ConfigService) {}

  async sendOutbidEmail(input: { to: string; bidderName: string; auctionTitle: string; amountCents: number }) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    const from = this.config.get<string>('MAIL_FROM', 'Vutto Moto <onboarding@resend.dev>');

    if (!apiKey) {
      this.logger.debug(`Skipping outbid email to ${input.to}; RESEND_API_KEY is not configured.`);
      return { skipped: true };
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: input.to,
        subject: `You were outbid on ${input.auctionTitle}`,
        html: `
          <div style="font-family:Inter,Arial,sans-serif;line-height:1.5;color:#17211d">
            <h2>You were outbid</h2>
            <p>${input.bidderName} is now leading <strong>${input.auctionTitle}</strong>.</p>
            <p>Current bid: <strong>$${(input.amountCents / 100).toFixed(0)}</strong></p>
            <p>Open the auction to place a new bid before it closes.</p>
          </div>
        `
      })
    });

    if (!response.ok) {
      const body = await response.text();
      this.logger.warn(`Resend email failed: ${response.status} ${body}`);
      return { sent: false };
    }

    return { sent: true };
  }
}
