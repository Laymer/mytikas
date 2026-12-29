-- No row starts the grace period. Each admin change is a new revision.
CREATE TABLE guild_transition_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  show_legacy boolean NOT NULL,
  allow_legacy boolean NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
