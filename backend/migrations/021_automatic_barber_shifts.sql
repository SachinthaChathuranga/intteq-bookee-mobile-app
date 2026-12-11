ALTER TABLE salon_shifts
    ADD COLUMN ended_manually boolean NOT NULL DEFAULT false;

UPDATE salon_shifts SET ended_manually = true WHERE status = 'ENDED';
UPDATE salon_shifts SET status = 'ACTIVE' WHERE status = 'PAUSED';
