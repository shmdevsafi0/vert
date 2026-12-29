BEGIN;

ALTER TABLE public."reports_achbal+baraim"
  ADD COLUMN IF NOT EXISTS date date;

DO $$
DECLARE
  target_table text;
  constraint_name text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY['pending_registrations_bleu', 'users_achbal']
  LOOP
    FOR constraint_name IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = to_regclass(format('public.%I', target_table))
        AND contype = 'f'
        AND confrelid = to_regclass('public.patrols')
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', target_table, constraint_name);
    END LOOP;
  END LOOP;
END $$;

ALTER TABLE public.pending_registrations_bleu
  DROP CONSTRAINT IF EXISTS pending_registrations_bleu_patrol_id_fkey;
ALTER TABLE public.pending_registrations_bleu
  ADD CONSTRAINT pending_registrations_bleu_patrol_id_fkey
  FOREIGN KEY (patrol_id) REFERENCES public.patrols_bleu(id) NOT VALID;

ALTER TABLE public.users_achbal
  DROP CONSTRAINT IF EXISTS users_achbal_patrol_id_fkey;
ALTER TABLE public.users_achbal
  ADD CONSTRAINT users_achbal_patrol_id_fkey
  FOREIGN KEY (patrol_id) REFERENCES public.patrols_bleu(id) NOT VALID;

CREATE OR REPLACE FUNCTION public.enforce_achbal_hierarchy_assignment_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  assigned_role_name text;
BEGIN
  IF NEW.patrol_id = 11 AND NEW.gender <> 'male' THEN
    RAISE EXCEPTION 'boys_only_patrol' USING ERRCODE = '23514';
  END IF;

  IF NEW.patrol_id IN (12, 13) AND NEW.gender <> 'female' THEN
    RAISE EXCEPTION 'girls_only_patrol' USING ERRCODE = '23514';
  END IF;

  IF NEW.patrol_id IS NOT NULL THEN
    PERFORM 1 FROM public.patrols_bleu WHERE id = NEW.patrol_id FOR UPDATE;

    IF EXISTS (
      SELECT 1
      FROM public.users_achbal member
      WHERE member.patrol_id = NEW.patrol_id
        AND member.id <> NEW.id
        AND member.gender IS DISTINCT FROM NEW.gender
    ) THEN
      RAISE EXCEPTION 'patrol_gender_mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF COALESCE(NEW.is_high_patrol, false) THEN
    SELECT name INTO assigned_role_name
    FROM public.roles
    WHERE id = NEW.role_id;

    IF assigned_role_name IS DISTINCT FROM 'رائد' OR NEW.high_patrol_role_id IS NULL THEN
      RAISE EXCEPTION 'high_patrol_requires_raed_and_position' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.high_patrol_role_id IS NOT NULL THEN
    RAISE EXCEPTION 'high_patrol_position_requires_membership' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_achbal_hierarchy_assignment_rules ON public.users_achbal;
CREATE TRIGGER users_achbal_hierarchy_assignment_rules
BEFORE INSERT OR UPDATE OF patrol_id, gender, role_id, is_high_patrol, high_patrol_role_id
ON public.users_achbal
FOR EACH ROW
EXECUTE FUNCTION public.enforce_achbal_hierarchy_assignment_rules();

COMMIT;
