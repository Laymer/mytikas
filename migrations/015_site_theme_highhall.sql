-- Keep the active design and all previous selections, including an empty history.
ALTER TABLE site_theme_events
  DROP CONSTRAINT site_theme_events_theme_check,
  ADD CONSTRAINT site_theme_events_theme_check
    CHECK (theme IN ('classic','marble','night','warcamp','highhall'));
