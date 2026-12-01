import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CurrentUser, type AuthUser } from "../../common/http.js";
import { zPageQuery } from "../../common/pagination.js";
import { ApiZQuery, ZQuery } from "../../common/zod.js";
import { NotificationsService } from "./notifications.service.js";

const ListQuery = zPageQuery.extend({ unread: z.enum(["true", "false"]).optional() });

@ApiTags("notifications")
@ApiCookieAuth()
@Controller("notifications")
class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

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
