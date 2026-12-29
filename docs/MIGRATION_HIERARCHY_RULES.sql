CREATE OR REPLACE FUNCTION public.enforce_hierarchy_assignment_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  assigned_role_name text;
BEGIN
  IF NEW.patrol_id IN (1, 2, 6) AND NEW.gender <> 'male' THEN
    RAISE EXCEPTION 'boys_only_patrol' USING ERRCODE = '23514';
  END IF;

  IF NEW.patrol_id IS NOT NULL THEN
    PERFORM 1 FROM public.patrols WHERE id = NEW.patrol_id FOR UPDATE;

    IF EXISTS (
      SELECT 1
      FROM public.users member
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

DROP TRIGGER IF EXISTS users_hierarchy_assignment_rules ON public.users;
CREATE TRIGGER users_hierarchy_assignment_rules
BEFORE INSERT OR UPDATE OF patrol_id, gender, role_id, is_high_patrol, high_patrol_role_id
ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.enforce_hierarchy_assignment_rules();
