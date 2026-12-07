import { Controller, Get, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { z } from "zod";
import { ApiZBody, ZBody } from "../../common/zod.js";
import { Client, CurrentUser, Public, type AuthUser, type ClientInfo } from "../../common/http.js";
import { AuthService } from "./auth.service.js";
import { SessionService } from "./session.service.js";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(1).max(128);
const code = z.string().regex(/^\d{6}$/, "must be a 6-digit code");
/** Authenticator code (6 digits) or backup code (XXXXX-XXXXX). */
const factor = z.string().trim().min(6).max(20).regex(/^[0-9A-Za-z\s-]+$/, "must be an authenticator or backup code");

const RegisterBody = z.strictObject({ email, password, displayName: z.string().trim().min(1).max(80) });
const LoginBody = z.strictObject({ email, password });
const VerifyEmailBody = z.strictObject({ email, code });
const ResendBody = z.strictObject({ email });
const OtpBody = z.strictObject({ challengeId: z.uuid(), code });
const ForgotBody = z.strictObject({ email });
const ResetBody = z.strictObject({ token: z.string().min(20).max(100), password, code: factor.optional() });
const MfaLoginBody = z.strictObject({ challengeId: z.uuid(), code: factor });
const ReauthBody = z.strictObject({ password, code: factor.optional() });
const ChangeBody = z.strictObject({ currentPassword: password, newPassword: password });
const LogoutBody = z.strictObject({ everywhere: z.boolean().optional() });

/** Tight per-IP limits on credential endpoints (on top of per-account lockout). */
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };
const CODE_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("register")
  @HttpCode(202)
  @ApiOperation({ summary: "Create an account. Same 202 response whether or not the email is registered." })
  @ApiZBody(RegisterBody)
  register(@ZBody(RegisterBody) body: z.infer<typeof RegisterBody>, @Client() client: ClientInfo) {
    return this.auth.register(body, client);
  }

  @Public()
  @Throttle(CODE_LIMIT)
  @Post("verify-email")
  @HttpCode(200)
  @ApiOperation({ summary: "Confirm the emailed 6-digit code. Starts a session on success." })
  @ApiZBody(VerifyEmailBody)
  verifyEmail(@ZBody(VerifyEmailBody) body: z.infer<typeof VerifyEmailBody>, @Req() req: Request, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.auth.verifyEmail(body, req, res, client);
  }

  @Public()
  @Throttle(CODE_LIMIT)
  @Post("verify-email/resend")
  @HttpCode(202)
  @ApiZBody(ResendBody)
  resend(@ZBody(ResendBody) body: z.infer<typeof ResendBody>) {
    return this.auth.resendVerification(body.email);
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("login")
  @HttpCode(200)
  @ApiOperation({ summary: "Password sign-in. Returns AUTHENTICATED, or OTP_REQUIRED for an unrecognised device." })
  @ApiZBody(LoginBody)
  login(@ZBody(LoginBody) body: z.infer<typeof LoginBody>, @Req() req: Request, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.auth.login(body, req, res, client);
  }

  @Public()
  @Throttle(CODE_LIMIT)
  @Post("login/verify")
  @HttpCode(200)
  @ApiOperation({ summary: "Complete a new-device sign-in with the emailed code" })
  @ApiZBody(OtpBody)
  verifyOtp(@ZBody(OtpBody) body: z.infer<typeof OtpBody>, @Req() req: Request, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.auth.verifyLoginOtp(body, req, res, client);
  }

  @Public()
  @Throttle(CODE_LIMIT)
  @Post("login/mfa")
  @HttpCode(200)
  @ApiOperation({ summary: "Complete a sign-in with an authenticator code or a backup code (after MFA_REQUIRED)" })
  @ApiZBody(MfaLoginBody)
  verifyMfa(@ZBody(MfaLoginBody) body: z.infer<typeof MfaLoginBody>, @Req() req: Request, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.auth.verifyLoginMfa(body, req, res, client);
  }

  @Throttle(AUTH_LIMIT)
  @Post("reauthenticate")
  @HttpCode(200)
  @ApiCookieAuth()
  @ApiOperation({ summary: "Confirm the password (and second factor, when on) before a sensitive action" })
  @ApiZBody(ReauthBody)
  reauthenticate(@ZBody(ReauthBody) body: z.infer<typeof ReauthBody>, @CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    return this.auth.reauthenticate(user, body, client);
  }

  @Post("logout")
  @HttpCode(200)
  @ApiCookieAuth()
  @ApiZBody(LogoutBody)
  logout(@ZBody(LogoutBody) body: z.infer<typeof LogoutBody>, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.auth.logout(user, res, client, body.everywhere);
  }

  @Post("refresh")
  @HttpCode(200)
  @ApiCookieAuth()
  @ApiOperation({ summary: "Rotate the session token (absolute expiry is preserved)" })
  refresh(@CurrentUser() user: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.auth.refresh(user, req, res, client);
  }

  @Public()
  @Get("session")
  @ApiOperation({ summary: "Current session state; also (re)issues the CSRF cookie" })
  session(@Req() req: Request & { user?: AuthUser }, @Res({ passthrough: true }) res: Response) {
    if (!req.user) return { authenticated: false };
    const csrf = this.sessions.csrfFor(req.user.sessionId);
    res.cookie(this.sessions.cookies.csrf, csrf, { secure: this.sessions.cookies.csrf.startsWith("__Host-"), sameSite: "lax", path: "/" });
    return { authenticated: true, user: { id: req.user.id, email: req.user.email, role: req.user.role }, csrfToken: csrf };
  }

  @Public()
  @Throttle(CODE_LIMIT)
  @Post("forgot-password")
  @HttpCode(202)
  @ApiOperation({ summary: "Email a reset link if the account exists. Always 202." })
  @ApiZBody(ForgotBody)
  forgot(@ZBody(ForgotBody) body: z.infer<typeof ForgotBody>, @Client() client: ClientInfo) {
    return this.auth.forgotPassword(body.email, client);
  }

  @Public()
  @Throttle(CODE_LIMIT)
  @Post("reset-password")
  @HttpCode(200)
  @ApiOperation({ summary: "Set a new password with the emailed token (plus a second factor when on). Signs out every session." })
  @ApiZBody(ResetBody)
  reset(@ZBody(ResetBody) body: z.infer<typeof ResetBody>, @Client() client: ClientInfo) {
    return this.auth.resetPassword(body, client);
  }

  @Throttle(AUTH_LIMIT)
  @Post("change-password")
  @HttpCode(200)
  @ApiCookieAuth()
  @ApiZBody(ChangeBody)
  change(@ZBody(ChangeBody) body: z.infer<typeof ChangeBody>, @CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    return this.auth.changePassword(user, body, client);
  }
}
