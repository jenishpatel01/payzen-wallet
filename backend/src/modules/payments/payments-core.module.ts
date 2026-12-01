import { Module } from "@nestjs/common";
import { IdentityService } from "./identity.service.js";

/** Identity resolution shared by payments and the send pipeline (no other dependencies). */
@Module({ providers: [IdentityService], exports: [IdentityService] })
export class PaymentsCoreModule {}
