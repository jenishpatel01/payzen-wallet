import { Inject, Injectable, Module, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { isCurrency } from "../../common/currencies.js";
import { ENV, type Env } from "../../config/env.js";
import { JobsService } from "../../infra/jobs.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { ManualPortfolioController } from "./manual-portfolio.controller.js";
import { ManualPortfolioService } from "./manual-portfolio.service.js";
import { PortfolioModule } from "./portfolio.module.js";

/**
 * Hourly value points for the performance chart: one per user who tracks anything (manual
 * holdings or a wallet), in their display currency. Hourly points older than a week are thinned
 * to one per day.
 */
@Injectable()
class ManualPortfolioJobs implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly manual: ManualPortfolioService,
    private readonly scheduler: SchedulerRegistry,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    if (!this.env.JOBS_ENABLED) return;
    this.jobs.register("portfolio-value-points");
    const run = async () => {
      const users = await this.prisma.user.findMany({
        where: { status: "ACTIVE", OR: [{ manualHoldings: { some: { archivedAt: null } } }, { wallets: { some: { deletedAt: null } } }] },
        select: { id: true, settings: { select: { currency: true } } },
      });
      for (const u of users) {
        const c = u.settings?.currency;
        await this.manual.recordPoint(u.id, c && isCurrency(c) ? c : "USD");
      }
      await this.manual.pruneHourly();
    };
    this.scheduler.addInterval("portfolio-value-points", setInterval(() => void this.jobs.run("portfolio-value-points", run), 60 * 60_000));
  }
}

@Module({ imports: [PortfolioModule], controllers: [ManualPortfolioController], providers: [ManualPortfolioService, ManualPortfolioJobs] })
export class ManualPortfolioModule {}
