import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { InvitesService } from './invites.service';
import { InvitesController } from './invites.controller';
import { ProfileService } from '../people/profile.service';

@Module({
  providers: [AuthService, InvitesService, ProfileService],
  controllers: [AuthController, InvitesController],
  exports: [AuthService],
})
export class AuthModule {}
