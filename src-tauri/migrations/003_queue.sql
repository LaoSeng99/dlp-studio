-- Unfinished queue tasks, so a restart resumes them with the same args (architecture.md §3.2).
-- task_json is core/task.ts Task; job_json is what the queue slice rebuilds the args from.
CREATE TABLE queue_tasks (
  id TEXT PRIMARY KEY,
  pos INTEGER NOT NULL,
  task_json TEXT NOT NULL,
  job_json TEXT NOT NULL
);
