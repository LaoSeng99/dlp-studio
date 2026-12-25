-- `thumbnail` is the avatar. `fresh` is stored, not derived: live streams are in `total` but are not new videos.
ALTER TABLE list_items ADD COLUMN banner TEXT;
ALTER TABLE list_items ADD COLUMN fresh INTEGER;
