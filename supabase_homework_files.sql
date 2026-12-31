-- ============================================================================
-- Ödev dosyaları: PDF / fotoğraf / video (antrenör → öğrenci) ve öğrenci teslim dosyaları
-- Ön koşul: supabase_rls_phase2.sql (app_is_staff, app_is_member, app_student_id)
-- Tekrar çalıştırılabilir; mevcut veriyi silmez.
-- Klasörler:  odev/...                 antrenörün eklediği dosyalar
--             teslim/<öğrenci id>/...  öğrencinin teslim ettiği dosyalar
-- ============================================================================
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'homework-files', 'homework-files', false, 52428800,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "homework files staff" ON storage.objects;
CREATE POLICY "homework files staff" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'homework-files' AND public.app_is_staff())
  WITH CHECK (bucket_id = 'homework-files' AND public.app_is_staff());

-- Öğrenci/veli: antrenörün dosyalarını ve yalnızca kendi teslimlerini görür.
DROP POLICY IF EXISTS "homework files member read" ON storage.objects;
CREATE POLICY "homework files member read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'homework-files' AND public.app_is_member()
    AND (
      (storage.foldername(name))[1] = 'odev'
      OR ((storage.foldername(name))[1] = 'teslim' AND (storage.foldername(name))[2] = public.app_student_id())
    )
  );

DROP POLICY IF EXISTS "homework files member submit" ON storage.objects;
CREATE POLICY "homework files member submit" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'homework-files' AND public.app_is_member()
    AND (storage.foldername(name))[1] = 'teslim'
    AND (storage.foldername(name))[2] = public.app_student_id()
  );

ALTER TABLE public.homework_submissions ADD COLUMN IF NOT EXISTS files jsonb;

-- Düzeltme: eski kural boş olan "studentid" sütununa bakıyordu; öğrenci kendi teslimini göremiyordu.
DROP POLICY IF EXISTS member_own_select ON public.homework_submissions;
CREATE POLICY member_own_select ON public.homework_submissions FOR SELECT TO authenticated
  USING (public.app_is_member() AND COALESCE(studentid, student_id)::text = public.app_student_id());

COMMIT;
NOTIFY pgrst, 'reload schema';
