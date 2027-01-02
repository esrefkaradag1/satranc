-- Rol yönetimi yazma koruması (supabase_rls_phase2.sql sonrasında bir kez çalıştırın; tekrar çalıştırılabilir).
-- Roller ve izinler personelin tamamınca okunur; yazma:
--   yönetici: her şey · kulüp: yalnızca özel antrenör rolleri · antrenör: hiçbiri
-- Ayrıca antrenör kendi rolünü, kulüp de kendi kulüp rolünü değiştiremez.
BEGIN;

DROP POLICY IF EXISTS staff_all ON public.app_roles;
DROP POLICY IF EXISTS staff_read ON public.app_roles;
DROP POLICY IF EXISTS admin_write ON public.app_roles;
DROP POLICY IF EXISTS club_write_coach_roles ON public.app_roles;
CREATE POLICY staff_read ON public.app_roles FOR SELECT TO authenticated USING (public.app_is_staff());
CREATE POLICY admin_write ON public.app_roles FOR ALL TO authenticated
  USING (public.app_role() = 'admin') WITH CHECK (public.app_role() = 'admin');
CREATE POLICY club_write_coach_roles ON public.app_roles FOR ALL TO authenticated
  USING (public.app_role() = 'club' AND panel = 'coach' AND NOT is_system)
  WITH CHECK (public.app_role() = 'club' AND panel = 'coach' AND NOT is_system);

DROP POLICY IF EXISTS staff_all ON public.app_role_permissions;
DROP POLICY IF EXISTS staff_read ON public.app_role_permissions;
DROP POLICY IF EXISTS admin_write ON public.app_role_permissions;
DROP POLICY IF EXISTS club_write_coach_roles ON public.app_role_permissions;
CREATE POLICY staff_read ON public.app_role_permissions FOR SELECT TO authenticated USING (public.app_is_staff());
CREATE POLICY admin_write ON public.app_role_permissions FOR ALL TO authenticated
  USING (public.app_role() = 'admin') WITH CHECK (public.app_role() = 'admin');
CREATE POLICY club_write_coach_roles ON public.app_role_permissions FOR ALL TO authenticated
  USING (public.app_role() = 'club' AND EXISTS (
    SELECT 1 FROM public.app_roles r WHERE r.id = role_id AND r.panel = 'coach' AND NOT r.is_system))
  WITH CHECK (public.app_role() = 'club' AND EXISTS (
    SELECT 1 FROM public.app_roles r WHERE r.id = role_id AND r.panel = 'coach' AND NOT r.is_system));

-- Yetkisiz rol değişikliği sessizce yok sayılır; aynı kayıttaki diğer alanlar kaydedilir.
CREATE OR REPLACE FUNCTION public.app_keep_role_id() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF public.app_role() = 'coach' OR (TG_TABLE_NAME = 'clubs' AND public.app_role() = 'club') THEN
    NEW.role_id := OLD.role_id;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS app_keep_role_id ON public.coaches;
CREATE TRIGGER app_keep_role_id BEFORE UPDATE OF role_id ON public.coaches
  FOR EACH ROW EXECUTE FUNCTION public.app_keep_role_id();
DROP TRIGGER IF EXISTS app_keep_role_id ON public.clubs;
CREATE TRIGGER app_keep_role_id BEFORE UPDATE OF role_id ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION public.app_keep_role_id();

COMMIT;
