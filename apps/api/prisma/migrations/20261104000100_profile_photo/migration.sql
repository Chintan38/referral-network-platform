-- Module: core
-- Profile photo stored in file storage (S3 / MinIO), served at /v1/files/:id.

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "photo_file_id" UUID;
