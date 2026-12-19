-- AlterTable: codificação do texto de um extrato; nula para ficheiros anteriores (IMP-021)
ALTER TABLE "file_objects" ADD COLUMN "textEncoding" TEXT;
