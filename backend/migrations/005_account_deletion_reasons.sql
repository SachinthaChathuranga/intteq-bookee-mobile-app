ALTER TABLE account_deletion_requests
    ADD COLUMN reason text CHECK (reason IN ('NO_LONGER_USING', 'PRIVACY', 'BOOKING_EXPERIENCE', 'DUPLICATE_ACCOUNT', 'OTHER')),
    ADD COLUMN reason_details text CHECK (char_length(btrim(reason_details)) BETWEEN 1 AND 500);
