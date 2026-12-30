import { Global, HttpStatus, Inject, Injectable, Logger, Module } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { AppError, ErrorCode } from "../../common/errors.js";

export interface SmsMessage {
  /** E.164 number */
  to: string;
  text: string;
  /** Machine-readable template id, used by tests and the dev outbox */
  template: string;
  /** Template variables. May contain one-time codes: never logged outside development. */
  vars?: Record<string, string>;
}

export class SmsUnavailableError extends AppError {
  constructor() {
    super(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SMS_UNAVAILABLE, "Text messages aren't set up on this server, so phone numbers can't be verified yet.");
  }
}

/** Test seam: the Twilio adapter takes its fetch from here so tests never reach the network. */
export const SMS_FETCH = Symbol("SMS_FETCH");

/**
 * Outbound SMS behind a provider interface.
 * - "none" (default): no SMS. `send` throws SMS_UNAVAILABLE, so nothing is ever marked verified.
 * - "log" (development/test only): keeps the last 100 messages in memory for tests and prints them
 *   in development. Production startup refuses it (see config/env.ts).
 * - "twilio": Twilio Programmable Messaging REST API (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, SMS_FROM).
 */
@Injectable()
export class SmsService {
  private readonly log = new Logger("Sms");
  readonly outbox: SmsMessage[] = [];

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(SMS_FETCH) private readonly fetchImpl: typeof fetch,
  ) {}

  get available() {
    return this.env.SMS_PROVIDER !== "none";
  }

  async send(msg: SmsMessage): Promise<void> {
    switch (this.env.SMS_PROVIDER) {
      case "none":
        throw new SmsUnavailableError();
      case "log":
        this.outbox.push(msg);
        if (this.outbox.length > 100) this.outbox.shift();
        if (this.env.NODE_ENV === "development") this.log.log(`[dev sms] to=${msg.to}\n${msg.text}`);
        return;
      case "twilio": {
        const sid = this.env.TWILIO_ACCOUNT_SID ?? "";
        const from = this.env.SMS_FROM ?? "";
        const body = new URLSearchParams({ To: msg.to, Body: msg.text });
        // A Messaging Service SID (MG…) picks the sender itself; anything else is a sending number.
        body.set(from.startsWith("MG") ? "MessagingServiceSid" : "From", from);
        let res: Response;
        try {
          res = await this.fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
            method: "POST",
            headers: {
              Authorization: `Basic ${Buffer.from(`${sid}:${this.env.TWILIO_AUTH_TOKEN ?? ""}`).toString("base64")}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body,
            signal: AbortSignal.timeout(10_000),
          });
        } catch {
          this.log.error(`SMS provider unreachable template=${msg.template}`);
          throw new AppError(HttpStatus.BAD_GATEWAY, ErrorCode.PROVIDER_UNAVAILABLE, "The text message couldn't be sent. Try again shortly.");
        }
        if (!res.ok) {
          // Never log the message text or the number: the text holds a code.
          this.log.error(`SMS provider rejected message template=${msg.template} status=${res.status}`);
          throw new AppError(HttpStatus.BAD_GATEWAY, ErrorCode.PROVIDER_UNAVAILABLE, "The text message couldn't be sent. Check the number and try again.");
        }
        return;
      }
    }
  }

  /** Latest message for a number (dev/test outbox only). */
  latest(to: string, template?: string) {
    return [...this.outbox].reverse().find((m) => m.to === to && (!template || m.template === template));
  }
}

@Global()
@Module({ providers: [SmsService, { provide: SMS_FETCH, useValue: globalThis.fetch.bind(globalThis) }], exports: [SmsService] })
export class SmsModule {}
