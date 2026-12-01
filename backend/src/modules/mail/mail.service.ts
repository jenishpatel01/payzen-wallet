import { Global, Inject, Injectable, Logger, Module } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** Machine-readable template id, used by tests and the dev outbox */
  template: string;
  /** Template variables. May contain one-time codes: never logged outside development. */
  vars?: Record<string, string>;
}

/**
 * Outbound email behind a provider interface.
 * - "log" (development/test only): prints the message in development and keeps
 *   the last 100 in memory so tests can read verification codes.
 * - "resend": Resend HTTP API (requires EMAIL_PROVIDER_KEY).
 * Production startup refuses "log" (see config/env.ts).
 */
@Injectable()
export class MailService {
  private readonly log = new Logger("Mail");
  readonly outbox: MailMessage[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {}

  async send(msg: MailMessage): Promise<void> {
    if (this.env.EMAIL_PROVIDER === "log") {
      this.outbox.push(msg);
      if (this.outbox.length > 100) this.outbox.shift();
      if (this.env.NODE_ENV === "development") this.log.log(`[dev email] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
      return;
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.env.EMAIL_PROVIDER_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: this.env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Never include the message body (it may hold a code) in logs.
      this.log.error(`Email provider rejected message template=${msg.template} status=${res.status}`);
      throw new Error("Email delivery failed");
    }
  }

  /** Latest message for an address (dev/test outbox only). */
  latest(to: string, template?: string) {
    return [...this.outbox].reverse().find((m) => m.to === to && (!template || m.template === template));
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
