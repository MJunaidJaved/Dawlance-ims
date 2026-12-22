-- Replace the "everyone" policy with a service_role-only policy.
-- RLS stays ON for every table, so anon / authenticated get no access.
-- The postgres role used by DATABASE_URL bypasses RLS, so the cloud keeps working.
DO $$
DECLARE
  t TEXT;
  has_service_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> 'schema_migrations'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS service_full ON %I', t);
    IF has_service_role THEN
      EXECUTE format(
        'CREATE POLICY service_full ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
    END IF;
  END LOOP;
END $$;