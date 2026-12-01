-- 0011: database privilege and row-level-security hardening.
--
-- The application talks to PostgreSQL as the schema **owner** (or through the
-- `service_role` key), so it does not need any of the blanket grants Supabase
-- provisions for its REST/GraphQL surface. Those grants were still in place:
-- every one of the 27 public tables had `anon`/`authenticated`/`service_role`
-- privileges, `USAGE` on `public` was granted to `PUBLIC`, row level security
-- was off everywhere, and `EXECUTE` on the wallet-ledger trigger function was
-- available to unauthenticated callers.
--
-- This migration closes that surface without touching a single row:
--
--  1. enable row level security on every public table (owners and
--     `BYPASSRLS` roles are unaffected, so the app keeps working);
--  2. revoke schema, table, sequence and function privileges from the API
--     roles, and drop the blanket `PUBLIC` grants;
--  3. reset the *default* privileges so a table created later is not silently
--     exposed again;
--  4. deny `EXECUTE` on the wallet-ledger immutability function, and on the
--     PostgREST/GraphQL helpers when those schemas exist;
--  5. add the missing `BEFORE TRUNCATE` guard to `wallet_ledger`, so the
--     append-only ledger cannot be wiped by a truncating statement either.
--
-- Every role-dependent statement is dynamic and guarded by `pg_roles`, so the
-- same file applies on a plain PostgreSQL instance (and on the embedded engine
-- used by the test suite) where `anon`/`authenticated` do not exist.
--
-- One residue is out of reach by design: `supabase_admin`'s **default**
-- privileges can only be changed by a member of that role, and the application
-- role is not one. Objects this repository creates in `public` get the repaired
-- defaults (they are created by the deploying role); anything Supabase's own
-- bootstrap role creates later would still carry its defaults, so a follow-up
-- from the Supabase dashboard is the place to close that remainder.

-- 1. Row level security, every public table -------------------------------
DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target.relname);
  END LOOP;
END;
$$;
--> statement-breakpoint

-- 2. Revoke the API-role surface ------------------------------------------
DO $$
DECLARE
  api_role record;
BEGIN
  FOR api_role IN
    SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', api_role.rolname);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role.rolname);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role.rolname);
    EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', api_role.rolname);
  END LOOP;
END;
$$;
--> statement-breakpoint

-- `PUBLIC` is the implicit pseudo-role every connection inherits. It must not
-- carry `USAGE` on the application schema at all.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint

-- …and the deploying role keeps exactly the schema access it needs. Without
-- this, a deployment whose role is not the schema owner would lose its own
-- `USAGE` grant along with the public one.
DO $$
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', current_user);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
--> statement-breakpoint

-- 3. Default privileges for future objects --------------------------------
DO $$
DECLARE
  api_role record;
BEGIN
  FOR api_role IN
    SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
      api_role.rolname
    );
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',
      api_role.rolname
    );
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I',
      api_role.rolname
    );

    -- Supabase's own bootstrap role creates objects in `public` too; its
    -- default ACLs can only be changed by a member of that role.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin')
       AND pg_has_role(current_user, 'supabase_admin', 'MEMBER') THEN
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
        api_role.rolname
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',
        api_role.rolname
      );
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I',
        api_role.rolname
      );
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint

-- 4. Function execution ------------------------------------------------
-- The ledger guard is invoked by a trigger, never by a client: executing it
-- directly can only ever raise an exception.
REVOKE ALL ON FUNCTION public.reject_wallet_ledger_mutation() FROM PUBLIC;
--> statement-breakpoint

DO $$
DECLARE
  api_role record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'graphql_public') THEN
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA graphql_public FROM PUBLIC';
    FOR api_role IN
      SELECT rolname FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role')
    LOOP
      EXECUTE format(
        'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA graphql_public FROM %I',
        api_role.rolname
      );
    END LOOP;
  END IF;
END;
$$;
--> statement-breakpoint

-- 5. Truncate is a mutation too ----------------------------------------
-- `wallet_ledger_immutable` (0008) covers UPDATE and DELETE only. Without a
-- TRUNCATE guard the append-only ledger could still be wiped wholesale.
DROP TRIGGER IF EXISTS wallet_ledger_immutable_truncate ON public.wallet_ledger;
--> statement-breakpoint
CREATE TRIGGER wallet_ledger_immutable_truncate
  BEFORE TRUNCATE ON public.wallet_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_wallet_ledger_mutation();
--> statement-breakpoint
