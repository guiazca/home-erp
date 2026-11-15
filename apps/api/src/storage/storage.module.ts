import { Module } from "@nestjs/common";
import { resolve } from "node:path";
import { FilesystemStorage } from "./filesystem-storage";
import { STORAGE_PORT } from "./storage.port";

@Module({
  providers: [
    {
      provide: STORAGE_PORT,
      useFactory: () =>
        new FilesystemStorage(resolve(process.env.STORAGE_DIR ?? "data/files")),
    },
  ],
  exports: [STORAGE_PORT],
})
export class StorageModule {}
