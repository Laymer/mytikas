CREATE TABLE raid_agendas (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  time_zone text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0)
);

-- The editor always works in 30-minute blocks. Two 15-minute units preserve
-- the original instants when changing between whole- and quarter-offset zones.
CREATE TABLE raid_availability (
  user_id uuid NOT NULL REFERENCES raid_agendas ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, starts_at)
);
CREATE INDEX raid_availability_by_start ON raid_availability(starts_at);

CREATE TABLE raid_week_preferences (
  user_id uuid NOT NULL REFERENCES raid_agendas ON DELETE CASCADE,
  guild_week date NOT NULL CHECK (extract(isodow FROM guild_week) = 3),
  raid_sizes integer[] NOT NULL CHECK (raid_sizes <@ ARRAY[10,20,40]),
  PRIMARY KEY (user_id, guild_week)
);
