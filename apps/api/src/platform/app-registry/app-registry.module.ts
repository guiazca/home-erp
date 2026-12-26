import { DynamicModule, Module } from '@nestjs/common';
import { AppActivationGuard } from './app-activation.guard';
import { APP_MANIFESTS, type AppManifest } from './app-manifest';
import { AppRegistryController } from './app-registry.controller';
import { AppRegistryService } from './app-registry.service';

/**
 * The platform does not import applications (ADR-0052), so the root module hands the
 * manifests in. The registry knows only what it is given.
 */
@Module({})
export class AppRegistryModule {
  static forRoot(manifests: readonly AppManifest[]): DynamicModule {
    return {
      module: AppRegistryModule,
      controllers: [AppRegistryController],
      providers: [{ provide: APP_MANIFESTS, useValue: manifests }, AppRegistryService, AppActivationGuard],
      exports: [AppRegistryService, AppActivationGuard],
    };
  }
}
