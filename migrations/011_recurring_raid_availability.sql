-- A dated save covers the full displayed interval, even when no units are selected.
ALTER TABLE raid_agendas ADD COLUMN dated_hours tstzmultirange NOT NULL DEFAULT '{}';

-- Track which local editor wrote a dated size exception across a guild reset.
ALTER TABLE raid_week_preferences ADD COLUMN editor_week date;

CREATE TABLE raid_usual_hours (
  user_id uuid REFERENCES raid_agendas ON DELETE CASCADE,
  effective_at timestamptz NOT NULL,
  time_zone text NOT NULL,
  -- ISO weekday (Monday = 0) * 96 plus local quarter of day
  quarters integer[] NOT NULL,
  PRIMARY KEY (user_id, effective_at)
);
CREATE TABLE raid_usual_sizes (
  user_id uuid REFERENCES raid_agendas ON DELETE CASCADE,
  guild_week date NOT NULL,
  raid_sizes integer[] NOT NULL CHECK (raid_sizes <@ ARRAY[10,20,40]),
  PRIMARY KEY (user_id, guild_week)
);

CREATE FUNCTION raid_wednesday(day date) RETURNS date
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT day - ((extract(isodow FROM day)::int + 4) % 7)
$$;
CREATE FUNCTION raid_quarter(wall_time timestamp) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT (extract(isodow FROM wall_time)::int - 1) * 96
       + extract(hour FROM wall_time)::int * 4 + extract(minute FROM wall_time)::int / 15
$$;

CREATE TEMP TABLE raid_seed_weeks ON COMMIT DROP AS
SELECT a.user_id, a.time_zone, raid_wednesday((v.starts_at AT TIME ZONE a.time_zone)::date) AS week,
       array_agg(DISTINCT raid_quarter(v.starts_at AT TIME ZONE a.time_zone)) AS quarters
FROM raid_agendas a JOIN raid_availability v USING (user_id)
GROUP BY 1,2,3;

WITH intervals AS (
  SELECT user_id, tstzrange(week::timestamp AT TIME ZONE time_zone,
    (week + 7)::timestamp AT TIME ZONE time_zone, '[)') AS span FROM raid_seed_weeks
  UNION ALL
  -- Preferences are the only evidence of some cleared weeks. The old editor
  -- wrote one row per visible guild week, including weeks on either edge.
  SELECT user_id, tstzrange(guild_week::timestamp AT TIME ZONE 'Europe/Budapest',
    (guild_week + 7)::timestamp AT TIME ZONE 'Europe/Budapest', '[)') FROM raid_week_preferences
)
UPDATE raid_agendas a SET dated_hours = spans.hours
FROM (SELECT user_id, range_agg(span) AS hours FROM intervals GROUP BY user_id) spans
WHERE a.user_id=spans.user_id;

WITH candidates AS (
  SELECT *, raid_wednesday((now() AT TIME ZONE time_zone)::date) AS rollout FROM raid_seed_weeks
), chosen AS (
  SELECT DISTINCT ON (user_id) *, greatest(week, rollout) AS first_week FROM candidates
  ORDER BY user_id, (week < rollout), abs(week - rollout)
), hours AS (
  INSERT INTO raid_usual_hours SELECT user_id, first_week::timestamp AT TIME ZONE time_zone,
    time_zone, quarters FROM chosen
)
INSERT INTO raid_usual_sizes
SELECT c.user_id, c.first_week, coalesce(p.raid_sizes, ARRAY[10,20,40])
FROM chosen c LEFT JOIN raid_week_preferences p ON p.user_id=c.user_id AND p.guild_week=c.week;

-- Expand only the requested interval. Projecting each actual instant into
-- local time naturally skips spring gaps and selects both autumn occurrences.
CREATE FUNCTION raid_effective_units(member uuid, lo timestamptz, hi timestamptz)
RETURNS TABLE(starts_at timestamptz) LANGUAGE sql STABLE AS $$
  SELECT v.starts_at FROM raid_availability v
  WHERE v.user_id=member AND v.starts_at >= lo AND v.starts_at < hi
  UNION ALL
  SELECT t FROM raid_agendas a
  JOIN raid_usual_hours h USING (user_id)
  CROSS JOIN LATERAL generate_series(greatest(lo, h.effective_at),
    least(hi, coalesce((SELECT min(n.effective_at) FROM raid_usual_hours n
      WHERE n.user_id=member AND n.effective_at > h.effective_at), hi)) - interval '15 min',
    interval '15 min') t
  WHERE a.user_id=member AND NOT a.dated_hours @> t
    AND raid_quarter(t AT TIME ZONE h.time_zone)=ANY(h.quarters)
$$;
CREATE FUNCTION raid_effective_sizes(member uuid, week date) RETURNS integer[]
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT raid_sizes FROM raid_week_preferences WHERE user_id=member AND guild_week=week),
    (SELECT raid_sizes FROM raid_usual_sizes WHERE user_id=member AND guild_week<=week
     ORDER BY guild_week DESC LIMIT 1), ARRAY[10,20,40])
$$;
