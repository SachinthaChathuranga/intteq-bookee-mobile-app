ALTER TABLE media_assets
    ALTER COLUMN content DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS storage_key text,
    ADD COLUMN IF NOT EXISTS byte_size integer;

ALTER TABLE media_assets
    DROP CONSTRAINT IF EXISTS media_assets_storage_check,
    ADD CONSTRAINT media_assets_storage_check CHECK (
        (content IS NOT NULL AND storage_key IS NULL)
        OR (content IS NULL AND storage_key IS NOT NULL AND length(btrim(storage_key)) > 0)
    );
