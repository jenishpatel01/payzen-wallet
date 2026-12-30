import { Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { ApiZBody, ZBody } from "../../common/zod.js";
import { ENV, type Env } from "../../config/env.js";
import { PortfolioModule } from "../portfolio/portfolio.module.js";
import { AI_PROVIDER, AnthropicAiProvider, NoAiProvider } from "./ai-provider.js";
import { AssistantService } from "./assistant.service.js";

const AskBody = z.strictObject({
  conversationId: z.uuid({ version: "v4" }).optional(),
  content: z.string().trim().min(1).max(2000),
  /** Off unless the user switches it on for this question. */
  shareAccountData: z.boolean().default(false),
});

const uuid = new ParseUUIDPipe({ version: "4" });

@ApiTags("assistant")
@ApiCookieAuth()
@Controller("assistant")
class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get("status")
  @ApiOperation({ summary: "Whether an AI provider is configured, and today's usage" })
  status(@CurrentUser() user: AuthUser) {
    return this.assistant.status(user.id);
  }

  @Post("messages")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @ApiOperation({ summary: "Ask a question. Secrets are removed first; 503 when no provider is configured (nothing is generated locally)" })
  @ApiZBody(AskBody)
  ask(@CurrentUser() user: AuthUser, @ZBody(AskBody) body: z.infer<typeof AskBody>) {
    return this.assistant.ask(user.id, body);
  }

  @Get("conversations")
  conversations(@CurrentUser() user: AuthUser) {
    return this.assistant.conversations(user.id);
  }

  @Get("conversations/:id")
  conversation(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.assistant.conversation(user.id, id);
  }

  @Delete("conversations/:id")
  @HttpCode(200)
  remove(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.assistant.deleteConversation(user.id, id, client);
  }

  @Delete("conversations")
  @HttpCode(200)
  removeAll(@CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    return this.assistant.deleteAll(user.id, client);
  }
}

@Module({
  imports: [PortfolioModule],
  controllers: [AssistantController],
  providers: [
    AssistantService,
    {
      provide: AI_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.AI_PROVIDER === "anthropic" && env.ANTHROPIC_API_KEY
          ? new AnthropicAiProvider(env.ANTHROPIC_API_KEY, env.AI_MODEL, env.AI_EFFORT, env.AI_MAX_TOKENS, env.AI_TIMEOUT_MS)
          : new NoAiProvider(),
    },
  ],
})
export class AssistantModule {}
