import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { ThrottlerStorage } from "@nestjs/throttler";
import request from "supertest";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/bootstrap.js";
import { ENV, loadEnv, type Env } from "../../src/config/env.js";
import { BackgroundTasks } from "../../src/infra/background-tasks.service.js";
import { PrismaService } from "../../src/infra/prisma.service.js";
import type { SharedThrottlerStorage } from "../../src/infra/rate-limit.storage.js";
import { CHAIN_ADAPTERS, type ChainAdapters } from "../../src/modules/chains/chains.service.js";
import { EvmAdapter } from "../../src/modules/chains/evm.adapter.js";
import { SolanaAdapter } from "../../src/modules/chains/solana.adapter.js";
import { TronAdapter } from "../../src/modules/chains/tron.adapter.js";
import type { NetworkRef } from "../../src/modules/chains/chain.types.js";
import { MailService } from "../../src/modules/mail/mail.service.js";
import { seed } from "../../prisma/seed.js";
import { FakeEvm } from "./fake-evm.js";
import { FakeTron } from "./fake-tron.js";

export interface TestContext {
  app: INestApplication;
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  mail: MailService;
  evm: Record<string, FakeEvm>;
  tron: FakeTron;
  env: Env;
  /** Waits for work done after a response, such as the password-reset email (P7-03). */
  settle: () => Promise<void>;
}

export async function createTestApp(opts: { envOverrides?: Partial<Env>; overrides?: [symbol | (abstract new (...a: never[]) => unknown), unknown][]; solanaRpc?: (n: NetworkRef) => unknown } = {}): Promise<TestContext> {
  const env = { ...loadEnv(), ...opts.envOverrides } as Env;
  const evm: Record<string, FakeEvm> = { "ethereum-sepolia": new FakeEvm(11155111), "base-sepolia": new FakeEvm(84532) };
  const tron = new FakeTron();
  const adapters: ChainAdapters = {
    EVM: new EvmAdapter(env.rpcUrls, 1000, (n) => {
      const fake = evm[n.id];
      if (!fake) throw new Error(`no fake EVM for ${n.id}`);
      return fake.client(n);
    }),
    SOLANA: new SolanaAdapter(env.rpcUrls, 1000, opts.solanaRpc as never),
    TRON: new TronAdapter(env.rpcUrls, 1000, { requestFactory: () => tron.request, pool: { sleep: async () => {} }, now: () => tron.timestamp }),
  };
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ENV)
    .useValue(env)
    .overrideProvider(CHAIN_ADAPTERS)
    .useValue(adapters);
  for (const [token, value] of opts.overrides ?? []) builder = builder.overrideProvider(token).useValue(value);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app, env, { swagger: false, logger: false });
  await app.init();
  const background = app.get(BackgroundTasks);
  return { app, http: request(app.getHttpServer()), prisma: app.get(PrismaService), mail: app.get(MailService), evm, tron, env, settle: () => background.idle() };
}

/** Empties every table (keeps migrations) and re-seeds reference data. */
export async function resetDb(prisma: PrismaService, app?: INestApplication) {
  // Rate-limit counters are in memory and every test request comes from 127.0.0.1.
  if (app) {
    (app.get(ThrottlerStorage) as SharedThrottlerStorage).resetLocal();
  }
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await seed(prisma as never);
}

export const PASSWORD = "Correct-Horse-9-Battery";

/** Registers + verifies a user; returns an agent holding the session cookie and the CSRF token. */
export async function signUp(ctx: TestContext, email: string, displayName = "Test User") {
  const agent = request.agent(ctx.app.getHttpServer());
  const reg = await agent.post("/api/v1/auth/register").send({ email, password: PASSWORD, displayName });
  if (reg.status !== 202) throw new Error(`register failed ${reg.status} ${JSON.stringify(reg.body)}`);
  const code = ctx.mail.latest(email, "verify-email")?.vars?.code;
  if (!code) throw new Error("no verification email");
  const v = await agent.post("/api/v1/auth/verify-email").send({ email, code });
  if (v.status !== 200) throw new Error(`verify failed ${v.status} ${JSON.stringify(v.body)}`);
  const s = await agent.get("/api/v1/auth/session");
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
  return { agent, csrf: s.body.data.csrfToken as string, userId: user.id, email };
}

export type Session = Awaited<ReturnType<typeof signUp>>;

/** Helpers that attach the CSRF header for unsafe requests. */
export const api = (s: Session) => ({
  get: (url: string) => s.agent.get(`/api/v1${url}`),
  post: (url: string, body?: object, headers: Record<string, string> = {}) => s.agent.post(`/api/v1${url}`).set({ "X-CSRF-Token": s.csrf, ...headers }).send(body ?? {}),
  patch: (url: string, body?: object) => s.agent.patch(`/api/v1${url}`).set("X-CSRF-Token", s.csrf).send(body ?? {}),
  put: (url: string, body?: object) => s.agent.put(`/api/v1${url}`).set("X-CSRF-Token", s.csrf).send(body ?? {}),
  del: (url: string, body?: object) => s.agent.delete(`/api/v1${url}`).set("X-CSRF-Token", s.csrf).send(body ?? {}),
});
