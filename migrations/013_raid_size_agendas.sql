-- Each raid size (10, 20, 40) now keeps its own agenda: usual hours, dated exceptions and revision.
-- Every size starts as an exact copy of what it had before: the shared hours, only in the guild
-- weeks where that size was ticked. A self-check at the end aborts the migration on any difference.
SET LOCAL statement_timeout = 0;

-- The guild weeks to compare for each member (Budapest weeks, Wednesday to Wednesday).
CREATE TEMP TABLE m013_weeks AS
WITH marks AS (
  SELECT user_id, starts_at AS at FROM raid_availability
  UNION ALL SELECT a.user_id, lower(r) FROM raid_agendas a CROSS JOIN LATERAL unnest(a.dated_hours) r
  UNION ALL SELECT a.user_id, upper(r) - interval '1 microsecond' FROM raid_agendas a CROSS JOIN LATERAL unnest(a.dated_hours) r
  UNION ALL SELECT user_id, effective_at FROM raid_usual_hours
  UNION ALL SELECT user_id, guild_week::timestamp AT TIME ZONE 'Europe/Budapest' FROM raid_week_preferences
  UNION ALL SELECT user_id, guild_week::timestamp AT TIME ZONE 'Europe/Budapest' FROM raid_usual_sizes
), spans AS (
  -- After a member's last stored change every later week repeats the same final state,
  -- so one extra week covers the rest of the future.
  SELECT user_id, raid_wednesday((min(at) AT TIME ZONE 'Europe/Budapest')::date) AS first_week,
    raid_wednesday((max(at) AT TIME ZONE 'Europe/Budapest')::date) + 7 AS last_week
  FROM marks GROUP BY user_id
)
SELECT s.user_id, w::date AS week, raid_effective_sizes(s.user_id, w::date) AS sizes,
  w::date::timestamp AT TIME ZONE 'Europe/Budapest' AS lo,
  (w::date + 7)::timestamp AT TIME ZONE 'Europe/Budapest' AS hi
FROM spans s CROSS JOIN LATERAL generate_series(s.first_week::timestamp, s.last_week::timestamp, interval '7 days') w;

-- What suggestions showed for each size before this migration.
CREATE TEMP TABLE m013_expected AS
SELECT DISTINCT w.user_id, s.size AS raid_size, u.starts_at
FROM m013_weeks w
CROSS JOIN LATERAL raid_effective_units(w.user_id, w.lo, w.hi) u
CROSS JOIN LATERAL unnest(w.sizes) s(size);

-- A size is dated wherever the shared agenda was, plus every guild week whose ticked boxes
-- disagreed with the usual sizes for that size, plus any unit stored outside a dated range.
-- Usual sizes for week W are the latest set at or before W (else every size), never an exact
-- or member-local week: a local week can start inside the previous guild week.
CREATE TEMP TABLE m013_size_hours AS
SELECT a.user_id, s.size AS raid_size,
  a.dated_hours
  + coalesce((SELECT range_agg(tstzrange(p.guild_week::timestamp AT TIME ZONE 'Europe/Budapest',
        (p.guild_week + 7)::timestamp AT TIME ZONE 'Europe/Budapest', '[)'))
      FROM raid_week_preferences p
      WHERE p.user_id = a.user_id
        AND (s.size = ANY(p.raid_sizes)) IS DISTINCT FROM (s.size = ANY(coalesce((SELECT u.raid_sizes
          FROM raid_usual_sizes u WHERE u.user_id = a.user_id AND u.guild_week <= p.guild_week
          ORDER BY u.guild_week DESC LIMIT 1), ARRAY[10,20,40])))), '{}')
  + coalesce((SELECT range_agg(tstzrange(v.starts_at, v.starts_at + interval '15 min', '[)'))
      FROM raid_availability v WHERE v.user_id = a.user_id AND NOT a.dated_hours @> v.starts_at), '{}')
  AS dated_hours
FROM raid_agendas a CROSS JOIN unnest(ARRAY[10,20,40]) s(size);

CREATE TEMP TABLE m013_units AS
SELECT e.user_id, e.raid_size, e.starts_at
FROM m013_expected e JOIN m013_size_hours d USING (user_id, raid_size)
WHERE d.dated_hours @> e.starts_at;

-- Usual hours restart at every old template and at every change of usual sizes. Each segment
-- keeps the zone and quarters in force and is empty while its size was unticked.
CREATE TEMP TABLE m013_usual AS
WITH bounds AS (
  SELECT user_id, effective_at AS at FROM raid_usual_hours
  UNION
  SELECT u.user_id, u.guild_week::timestamp AT TIME ZONE 'Europe/Budapest' FROM raid_usual_sizes u
  WHERE u.guild_week::timestamp AT TIME ZONE 'Europe/Budapest' >=
    (SELECT min(h.effective_at) FROM raid_usual_hours h WHERE h.user_id = u.user_id)
)
SELECT b.user_id, s.size AS raid_size, b.at AS effective_at, h.time_zone,
  CASE WHEN s.size = ANY(coalesce((SELECT u.raid_sizes FROM raid_usual_sizes u
      WHERE u.user_id = b.user_id AND u.guild_week <= raid_wednesday((b.at AT TIME ZONE 'Europe/Budapest')::date)
      ORDER BY u.guild_week DESC LIMIT 1), ARRAY[10,20,40]))
    THEN h.quarters ELSE '{}'::integer[] END AS quarters
FROM bounds b
CROSS JOIN LATERAL (SELECT time_zone, quarters FROM raid_usual_hours h
  WHERE h.user_id = b.user_id AND h.effective_at <= b.at ORDER BY h.effective_at DESC LIMIT 1) h
CROSS JOIN unnest(ARRAY[10,20,40]) s(size);

DROP FUNCTION raid_effective_sizes(uuid, date);
DROP FUNCTION raid_effective_units(uuid, timestamptz, timestamptz);
DROP TABLE raid_week_preferences, raid_usual_sizes;

CREATE TABLE raid_size_agendas (
  user_id uuid NOT NULL REFERENCES raid_agendas ON DELETE CASCADE,
  raid_size integer NOT NULL CHECK (raid_size IN (10,20,40)),
  revision integer NOT NULL CHECK (revision > 0),
  dated_hours tstzmultirange NOT NULL DEFAULT '{}',
  PRIMARY KEY (user_id, raid_size)
);
INSERT INTO raid_size_agendas(user_id, raid_size, revision, dated_hours)
SELECT user_id, raid_size, 1, dated_hours FROM m013_size_hours;

TRUNCATE raid_availability, raid_usual_hours;
ALTER TABLE raid_availability
  DROP CONSTRAINT raid_availability_pkey,
  DROP CONSTRAINT raid_availability_user_id_fkey,
  ADD COLUMN raid_size integer NOT NULL,
  ADD PRIMARY KEY (user_id, raid_size, starts_at),
  ADD FOREIGN KEY (user_id, raid_size) REFERENCES raid_size_agendas ON DELETE CASCADE;
ALTER TABLE raid_usual_hours
  DROP CONSTRAINT raid_usual_hours_pkey,
  DROP CONSTRAINT raid_usual_hours_user_id_fkey,
  ADD COLUMN raid_size integer NOT NULL,
  ADD PRIMARY KEY (user_id, raid_size, effective_at),
  ADD FOREIGN KEY (user_id, raid_size) REFERENCES raid_size_agendas ON DELETE CASCADE;
ALTER TABLE raid_agendas DROP COLUMN revision, DROP COLUMN dated_hours;

INSERT INTO raid_availability(user_id, raid_size, starts_at)
SELECT user_id, raid_size, starts_at FROM m013_units;
INSERT INTO raid_usual_hours(user_id, raid_size, effective_at, time_zone, quarters)
SELECT user_id, raid_size, effective_at, time_zone, quarters FROM m013_usual;

-- Expand only the requested interval of one size's agenda. Projecting each actual instant into
-- local time naturally skips spring gaps and selects both autumn occurrences.
CREATE FUNCTION raid_effective_units(member uuid, size integer, lo timestamptz, hi timestamptz)
RETURNS TABLE(starts_at timestamptz) LANGUAGE sql STABLE AS $$
  SELECT v.starts_at FROM raid_availability v
  WHERE v.user_id=member AND v.raid_size=size AND v.starts_at >= lo AND v.starts_at < hi
  UNION ALL
  SELECT t FROM raid_size_agendas a
  JOIN raid_usual_hours h USING (user_id, raid_size)
  CROSS JOIN LATERAL generate_series(greatest(lo, h.effective_at),
    least(hi, coalesce((SELECT min(n.effective_at) FROM raid_usual_hours n
      WHERE n.user_id=member AND n.raid_size=size AND n.effective_at > h.effective_at), hi)) - interval '15 min',
    interval '15 min') t
  WHERE a.user_id=member AND a.raid_size=size AND NOT a.dated_hours @> t
    AND raid_quarter(t AT TIME ZONE h.time_zone)=ANY(h.quarters)
$$;

-- m013 self-check
DO $$
DECLARE difference record;
BEGIN
  SELECT * INTO difference FROM (
    (SELECT 'lose' AS change, user_id, raid_size, starts_at FROM m013_expected
     EXCEPT
     SELECT 'lose', w.user_id, s.size, u.starts_at FROM m013_weeks w CROSS JOIN unnest(ARRAY[10,20,40]) s(size)
     CROSS JOIN LATERAL raid_effective_units(w.user_id, s.size, w.lo, w.hi) u)
    UNION ALL
    (SELECT 'gain', w.user_id, s.size, u.starts_at FROM m013_weeks w CROSS JOIN unnest(ARRAY[10,20,40]) s(size)
     CROSS JOIN LATERAL raid_effective_units(w.user_id, s.size, w.lo, w.hi) u
     EXCEPT
     SELECT 'gain', user_id, raid_size, starts_at FROM m013_expected)
  ) d LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Per-size raid agendas would % the %-player hour at % for member %',
      difference.change, difference.raid_size, difference.starts_at, difference.user_id;
  END IF;
END $$;

DROP TABLE m013_weeks, m013_expected, m013_size_hours, m013_units, m013_usual;
