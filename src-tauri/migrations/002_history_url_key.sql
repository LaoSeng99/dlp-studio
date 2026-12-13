-- Host + path of the URL, query and fragment left out (core/urls.ts urlKey): matches a pasted link to a past download.
ALTER TABLE history ADD COLUMN url_key TEXT;
CREATE INDEX history_url_key ON history (url_key);
CREATE INDEX history_source ON history (extractor, video_id);
