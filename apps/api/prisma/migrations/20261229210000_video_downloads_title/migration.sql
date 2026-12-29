-- Title of the video, given by the source when the download completes.
ALTER TABLE "video_downloads"."download_jobs" ADD COLUMN "title" VARCHAR(300);
