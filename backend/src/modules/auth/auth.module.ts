import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { MfaController } from "./mfa.controller.js";

@Module({ controllers: [AuthController, MfaController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
