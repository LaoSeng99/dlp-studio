-- Why a download failed, as {key, params} for the app to translate (ADR-0007). Rows whose reason is plain text keep it in `error`.
ALTER TABLE history ADD COLUMN error_msg TEXT;
