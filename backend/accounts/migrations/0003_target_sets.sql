-- Product target sets (#402): one saved item per set, kind 'targets' (name, description, the date it was saved and the limits).
-- Deleted with the account like every item.
ALTER TABLE saved_items DROP CONSTRAINT saved_items_kind_check;
ALTER TABLE saved_items ADD CONSTRAINT saved_items_kind_check CHECK (kind IN ('batch_model', 'batch_flow', 'preferences', 'sensors', 'targets'));
