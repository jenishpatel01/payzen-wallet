import { Module } from "@nestjs/common";
import { IndexerService } from "./indexer.service.js";

/** Incoming-transfer indexer (runs only with INDEXER_ENABLED=true and JOBS_ENABLED=true). */
@Module({ providers: [IndexerService], exports: [IndexerService] })
export class IndexerModule {}
