/**
 * Writes the OpenAPI document to ../docs/openapi.json without starting a server.
 *   npm run docs:openapi
 */
import "reflect-metadata";
import { existsSync, writeFileSync } from "node:fs";
import { loadEnvFile } from "node:process";

if (existsSync(".env")) loadEnvFile(".env");
process.env.JOBS_ENABLED = "false";
process.env.LOG_LEVEL = "silent";

const { NestFactory } = await import("@nestjs/core");
const { DocumentBuilder, SwaggerModule } = await import("@nestjs/swagger");
const { AppModule } = await import("../src/app.module.js");
const { API_PREFIX } = await import("../src/bootstrap.js");

const app = await NestFactory.create(AppModule, { logger: false });
app.setGlobalPrefix(API_PREFIX);
const config = new DocumentBuilder()
  .setTitle("PAYZEN WALLET API")
  .setDescription("Non-custodial wallet + payments API. See docs/api.md for conventions.")
  .setVersion("1.0.0")
  .addCookieAuth("pz_session")
  .build();
const doc = SwaggerModule.createDocument(app, config);
writeFileSync("../docs/openapi.json", JSON.stringify(doc, null, 2) + "\n");
const paths = Object.keys(doc.paths);
const ops = paths.reduce((n, p) => n + Object.keys(doc.paths[p] ?? {}).length, 0);
console.log(`docs/openapi.json: ${paths.length} paths, ${ops} operations`);
await app.close();
