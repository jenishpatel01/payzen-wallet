import { Inject, Injectable } from "@nestjs/common";
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { ENV, type Env } from "../../config/env.js";
import { conflict, ErrorCode, unprocessable } from "../../common/errors.js";
import type { AuthUser, ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { ChallengeService } from "../auth/challenge.service.js";
import { normaliseEmail } from "../auth/auth.service.js";
import { SessionService } from "../auth/session.service.js";
import { MailService } from "../mail/mail.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { SmsService, SmsUnavailableError } from "../sms/sms.service.js";

/** "jane.doe@example.com" → "j•••@example.com": enough to recognise, not enough to harvest. */
export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  return at < 1 ? "•••" : `${email[0]}•••${email.slice(at)}`;
}

/** "+919876543210" → "+91 •••• 3210" */
export function maskPhone(e164: string) {
  const p = parsePhoneNumberFromString(e164);
  return p ? `+${p.countryCallingCode} •••• ${p.nationalNumber.slice(-4)}` : "••••";
}

const COUNTRY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/**
 * Email change and phone verification. Both prove control with a 6-digit code sent to the new
 * address or number; the account changes only when that code is confirmed. Starting either
 * needs a recent sign-in (RecentAuthGuard on the routes).
 */
@Injectable()
export class AccountIdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly challenges: ChallengeService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly sms: SmsService,
    private readonly notifications: NotificationsService,
    private readonly securityEvents: SecurityEventsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** The latest unconfirmed email address and phone number, if a code for them is still valid. */
  async pending(userId: string) {
    const rows = await this.prisma.authChallenge.findMany({
      where: { userId, purpose: { in: ["EMAIL_CHANGE", "PHONE_VERIFICATION"] }, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { purpose: true, target: true, expiresAt: true },
    });
    const pick = (purpose: string) => {
      const r = rows.find((x) => x.purpose === purpose && x.target);
      return r ? { value: r.target as string, expiresAt: r.expiresAt } : null;
    };
    return { email: pick("EMAIL_CHANGE"), phone: pick("PHONE_VERIFICATION") };
  }

  // ── Email ────────────────────────────────────────────────────────────────

  async requestEmailChange(user: AuthUser, input: { newEmail: string }, client: ClientInfo) {
    const newEmail = normaliseEmail(input.newEmail);
    const current = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
    if (newEmail === current.email) throw unprocessable(ErrorCode.VALIDATION_FAILED, "That's already your email address");

    // Issue the challenge either way, so the answer, the hourly limit and the messages sent look the
    // same whether or not the address belongs to another account (P7-03). When it does, the code is
    // never sent anywhere, so the change can't complete.
    const taken = await this.prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } });
    const { secret, expiresAt } = await this.challenges.issue(user.id, "EMAIL_CHANGE", { kind: "code", target: newEmail });
    if (taken) {
      await this.mail.send({
        to: newEmail,
        template: "email-change-existing",
        subject: "PAYZEN email change attempt",
        text: `Someone asked to move a PAYZEN account to this email address, but it is already used by a PAYZEN account. Nothing was changed. If this was you, sign in with this address instead.`,
      });
    } else {
      await this.mail.send({
        to: newEmail,
        template: "email-change-code",
        subject: "Confirm your new PAYZEN email",
        text: `Your PAYZEN code to confirm this email address is ${secret}. It expires in 30 minutes. If you didn't ask for this, ignore this message: nothing changes without the code. PAYZEN will never ask for your recovery phrase.`,
        vars: { code: secret },
      });
    }
    await this.mail.send({
      to: current.email,
      template: "email-change-requested",
      subject: "Your PAYZEN email is being changed",
      text: `Someone signed in to your PAYZEN account asked to change its email to ${maskEmail(newEmail)}. The change happens only after a code sent to that address is entered. If this wasn't you, change your password and sign out other sessions at ${this.env.APP_BASE_URL}/settings.`,
    });
    await this.securityEvents.record(user.id, "EMAIL_CHANGE_REQUESTED", { severity: "MEDIUM", client, metadata: { to: maskEmail(newEmail) } });
    await this.audit.record({ actorUserId: user.id, action: "user.email.change_request", targetType: "user", targetId: user.id, metadata: { to: maskEmail(newEmail) }, client });
    return { pendingEmail: newEmail, expiresAt };
  }

  async confirmEmailChange(user: AuthUser, code: string, client: ClientInfo) {
    const challenge = await this.challenges.consumeCode({ userId: user.id, purpose: "EMAIL_CHANGE" }, code);
    const newEmail = challenge.target;
    if (!newEmail) throw unprocessable(ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    const before = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
    try {
      await this.prisma.user.update({ where: { id: user.id }, data: { email: newEmail, emailVerifiedAt: new Date() } });
    } catch (err) {
      // Someone registered the address after the code was sent.
      if ((err as { code?: string }).code === "P2002") throw conflict(ErrorCode.CONFLICT, "That email address can't be used. Choose another one.");
      throw err;
    }
    const revoked = await this.sessions.revokeAll(user.id, "email_changed", user.sessionId);
    await this.securityEvents.record(user.id, "EMAIL_CHANGED", { severity: "HIGH", client, metadata: { from: maskEmail(before.email), to: maskEmail(newEmail), otherSessionsRevoked: revoked } });
    await this.mail.send({
      to: before.email,
      template: "email-changed",
      subject: "Your PAYZEN email was changed",
      text: `The email on your PAYZEN account was changed to ${maskEmail(newEmail)}, and other sessions were signed out. If this wasn't you, contact PAYZEN support straight away and reply to this message.`,
    });
    await this.notifications.notify(user.id, { kind: "SECURITY", force: true, title: "Email changed", body: "Your account email was changed. Other sessions were signed out." });
    await this.audit.record({ actorUserId: user.id, action: "user.email.change", targetType: "user", targetId: user.id, metadata: { otherSessionsRevoked: revoked }, client });
    return { email: newEmail, otherSessionsRevoked: revoked };
  }

  async cancelEmailChange(userId: string) {
    const r = await this.prisma.authChallenge.updateMany({ where: { userId, purpose: "EMAIL_CHANGE", consumedAt: null }, data: { consumedAt: new Date() } });
    return { cancelled: r.count > 0 };
  }

  // ── Phone ────────────────────────────────────────────────────────────────

  /** Countries a number can be entered for, with calling codes, sorted by name. */
  countries() {
    return getCountries()
      .map((country) => ({ country, callingCode: getCountryCallingCode(country), name: COUNTRY_NAMES.of(country) ?? country }))
      .sort((a, b) => a.name.localeCompare(b.name, "en"));
  }

  async requestPhoneVerification(user: AuthUser, input: { country: string; number: string }, client: ClientInfo) {
    // Checked before anything is stored: with no SMS provider there is nothing to verify with.
    if (!this.sms.available) throw new SmsUnavailableError();
    const country = input.country.toUpperCase();
    if (!(getCountries() as string[]).includes(country)) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Choose a country");
    const parsed = parsePhoneNumberFromString(input.number, country as CountryCode);
    if (!parsed?.isValid()) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Enter a valid phone number for the selected country");
    const e164 = parsed.number;
    const current = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { phoneE164: true, phoneVerifiedAt: true } });
    if (current.phoneE164 === e164 && current.phoneVerifiedAt) throw unprocessable(ErrorCode.VALIDATION_FAILED, "That number is already verified");

    const challenge = await this.challenges.issue(user.id, "PHONE_VERIFICATION", { kind: "code", target: e164 });
    try {
      await this.sms.send({
        to: e164,
        template: "phone-verification",
        text: `Your PAYZEN code is ${challenge.secret}. It expires in 10 minutes. Never share it.`,
        vars: { code: challenge.secret },
      });
    } catch (err) {
      await this.challenges.markConsumed(challenge.id); // never delivered: don't leave it pending
      throw err;
    }
    await this.audit.record({ actorUserId: user.id, action: "user.phone.verification_request", targetType: "user", targetId: user.id, metadata: { to: maskPhone(e164) }, client });
    return { pendingPhone: e164, expiresAt: challenge.expiresAt };
  }

  async confirmPhone(user: AuthUser, code: string, client: ClientInfo) {
    const challenge = await this.challenges.consumeCode({ userId: user.id, purpose: "PHONE_VERIFICATION" }, code);
    const e164 = challenge.target;
    if (!e164) throw unprocessable(ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    await this.prisma.user.update({ where: { id: user.id }, data: { phoneE164: e164, phoneVerifiedAt: new Date() } });
    await this.securityEvents.record(user.id, "PHONE_VERIFIED", { client, metadata: { phone: maskPhone(e164) } });
    await this.notifications.notify(user.id, { kind: "SECURITY", force: true, title: "Phone number verified", body: `${maskPhone(e164)} was added to your account.` });
    await this.audit.record({ actorUserId: user.id, action: "user.phone.verify", targetType: "user", targetId: user.id, metadata: { phone: maskPhone(e164) }, client });
    return { phone: e164, verified: true };
  }

  async removePhone(user: AuthUser, client: ClientInfo) {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { phoneE164: true } });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { phoneE164: null, phoneVerifiedAt: null } }),
      this.prisma.authChallenge.updateMany({ where: { userId: user.id, purpose: "PHONE_VERIFICATION", consumedAt: null }, data: { consumedAt: new Date() } }),
    ]);
    if (row.phoneE164) {
      await this.securityEvents.record(user.id, "PHONE_REMOVED", { client, metadata: { phone: maskPhone(row.phoneE164) } });
      await this.audit.record({ actorUserId: user.id, action: "user.phone.remove", targetType: "user", targetId: user.id, client });
    }
    return { removed: row.phoneE164 !== null };
  }
}
