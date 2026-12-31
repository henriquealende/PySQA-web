-- The sensor library (#401): one saved item per account, kind 'sensors', with the person's microphones, accelerometers and
-- hammers (name, maker, model, serial number, sensitivity, calibration date). Deleted with the account like every item.
ALTER TABLE saved_items DROP CONSTRAINT saved_items_kind_check;
ALTER TABLE saved_items ADD CONSTRAINT saved_items_kind_check CHECK (kind IN ('batch_model', 'batch_flow', 'preferences', 'sensors'));
