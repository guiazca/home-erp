import { Global, Module } from '@nestjs/common';
import { InstanceController } from './instance.controller';
import { InstanceService } from './instance.service';

@Global()
@Module({ providers: [InstanceService], controllers: [InstanceController], exports: [InstanceService] })
export class InstanceModule {}
