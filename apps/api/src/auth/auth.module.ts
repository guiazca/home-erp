import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { InvitesService } from './invites.service';
import { InvitesController } from './invites.controller';
import { ProfileService } from '../people/profile.service';
import { CredentialThrottle } from './credential-throttle';
import { FAILURE_STORE } from './failure-store';
import { PrismaFailureStore } from './prisma-failure-store';
import { MembersService } from './members.service';
import { PasswordService } from './password.service';
import { AccessController } from './access.controller';
import { OAuthService } from '../oauth/oauth.service';
import { OAuthController, OAuthMetadataController } from '../oauth/oauth.controller';

@Module({
  providers: [
    AuthService,
    InvitesService,
    ProfileService,
    CredentialThrottle,
    MembersService,
    PasswordService,
    { provide: FAILURE_STORE, useClass: PrismaFailureStore },
    OAuthService,
  ],
  controllers: [AuthController, InvitesController, AccessController, OAuthController, OAuthMetadataController],
  exports: [AuthService],
})
export class AuthModule {}
