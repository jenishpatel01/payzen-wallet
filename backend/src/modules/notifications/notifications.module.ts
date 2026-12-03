import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CurrentUser, type AuthUser } from "../../common/http.js";
import { zPageQuery } from "../../common/pagination.js";
import { ApiZBody, ApiZQuery, ZBody, ZQuery } from "../../common/zod.js";
import { NotificationsService } from "./notifications.service.js";
import { EXPO_PUSH_TOKEN, PushService } from "./push.service.js";

const ListQuery = zPageQuery.extend({ unread: z.enum(["true", "false"]).optional() });
const PushTokenBody = z.strictObject({ token: z.string().regex(EXPO_PUSH_TOKEN, "must be an Expo push token"), platform: z.enum(["ios", "android"]) });
const PushTokenDelete = z.strictObject({ token: z.string().max(200) });

@ApiTags("notifications")
@ApiCookieAuth()
@Controller("notifications")
class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly push: PushService,
  ) {}

  /** Registers this signed-in install for push. The token is tied to the session's device. */
  @Post("push-tokens")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiZBody(PushTokenBody)
  registerPush(@CurrentUser() user: AuthUser, @ZBody(PushTokenBody) body: z.infer<typeof PushTokenBody>) {
    return this.push.register(user.id, user.deviceId, body);
  }

  @Delete("push-tokens")
  @HttpCode(200)
  @ApiZBody(PushTokenDelete)
  unregisterPush(@CurrentUser() user: AuthUser, @ZBody(PushTokenDelete) body: z.infer<typeof PushTokenDelete>) {
    return this.push.unregister(user.id, body.token);
  }

  @Get()
  @ApiZQuery(ListQuery)
  list(@CurrentUser() user: AuthUser, @ZQuery(ListQuery) q: z.infer<typeof ListQuery>) {
    return this.notifications.list(user.id, { limit: q.limit, cursor: q.cursor, unread: q.unread === "true" });
  }

  @Get("unread-count")
  async unread(@CurrentUser() user: AuthUser) {
    return { unread: await this.notifications.unreadCount(user.id) };
  }

  @Post(":id/read")
  @HttpCode(200)
  read(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe({ version: "4" })) id: string) {
    return this.notifications.markRead(user.id, id);
  }

  @Post("read-all")
  @HttpCode(200)
  readAll(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user.id);
  }
}

@Module({ controllers: [NotificationsController] })
export class NotificationsModule {}
