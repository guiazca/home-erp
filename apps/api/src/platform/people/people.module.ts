import { Module } from '@nestjs/common';
import { PeopleController, ProfileController } from './people.controller';
import { PeopleService } from './people.service';
import { ProfileService } from './profile.service';

@Module({
  providers: [PeopleService, ProfileService],
  controllers: [PeopleController, ProfileController],
})
export class PeopleModule {}
