-- Site design chosen by an admin. Append-only: the newest row is active, none means the current UI.
CREATE TABLE site_theme_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  theme text NOT NULL CHECK (theme IN ('classic','marble','night','warcamp')),
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
