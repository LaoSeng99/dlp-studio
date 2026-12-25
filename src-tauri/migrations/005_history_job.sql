-- What a retry rebuilds the task from (store/slices/queue.ts JobCtx). Null on older rows and on a list's own videos.
ALTER TABLE history ADD COLUMN job_json TEXT;