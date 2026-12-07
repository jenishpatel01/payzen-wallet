import { Injectable } from "@nestjs/common";
import { ThrottlerGuard, type ThrottlerOptions } from "@nestjs/throttler";
import type { ThrottlerRequest } from "@nestjs/throttler/dist/throttler.guard.interface.js";
import type { Env } from "../config/env.js";
import type { AppRequest } from "./http.js";

/**
 * Two layers of rate limiting, both counted in SharedThrottlerStorage (Redis when configured):
 *
 *  - "default": per client IP, checked before authentication, so floods are cut off before any
 *    session lookup. Routes tighten it with @Throttle({ default: ... }) (auth: 10/min, codes:
 *    5/min, transactions: 20-30/min...). Depends on a correct TRUST_PROXY.
 *  - "user": per signed-in account, checked after authentication, so one account can't spread
 *    its traffic over many IPs. Anonymous requests are not counted here.
 */
export function throttlers(env: Pick<Env, "RATE_LIMIT_USER_PER_MIN">): ThrottlerOptions[] {
  return [
    { name: "default", ttl: 60_000, limit: 300 },
    {
      name: "user",
      ttl: 60_000,
      limit: env.RATE_LIMIT_USER_PER_MIN,
      getTracker: (req: Record<string, unknown>) => `user:${(req as unknown as AppRequest).user?.id ?? "anonymous"}`,
    },
  ];
}

/** Global guard, first: per-IP limits ("default"). */
@Injectable()
export class IpThrottlerGuard extends ThrottlerGuard {
  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    if (props.throttler.name === "user") return true;
    return super.handleRequest(props);
  }
}

/** Global guard, after SessionGuard: per-account limits ("user"), signed-in requests only. */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    if (props.throttler.name !== "user") return true;
    const req = props.context.switchToHttp().getRequest<AppRequest>();
    if (!req.user) return true;
    return super.handleRequest(props);
  }
}
