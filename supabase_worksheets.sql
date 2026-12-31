-- ============================================================================
-- Çalışma kağıtları (Eğitim & İçerik → Çalışma Kağıdı)
-- Ön koşul: supabase_rls_phase2.sql (app_claims, app_role, app_is_staff)
-- Tekrar çalıştırılabilir; mevcut veriyi silmez.
-- Yönetici hepsini, kulüp ve antrenör yalnızca kendi kulübünün kağıtlarını görür. Öğrenci/veli erişemez.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.chess_worksheets (
  id text PRIMARY KEY,
  club_id text,
  folder text NOT NULL DEFAULT '',
  title text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chess_worksheets_club ON public.chess_worksheets (club_id, updated_at DESC);

ALTER TABLE public.chess_worksheets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chess_worksheets FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chess_worksheets TO authenticated;
GRANT ALL ON public.chess_worksheets TO service_role;

-- supabase_rls_phase2.sql yeniden çalıştırılırsa bu dosya da yeniden çalıştırılmalıdır (kuralı genişletir).
DROP POLICY IF EXISTS staff_all ON public.chess_worksheets;
DROP POLICY IF EXISTS worksheets_own_club ON public.chess_worksheets;
CREATE POLICY worksheets_own_club ON public.chess_worksheets FOR ALL TO authenticated
  USING (
    public.app_role() = 'admin'
    OR (public.app_is_staff() AND club_id IS NOT DISTINCT FROM NULLIF(public.app_claims() ->> 'club_id', ''))
  )
  WITH CHECK (
    public.app_role() = 'admin'
    OR (public.app_is_staff() AND club_id IS NOT DISTINCT FROM NULLIF(public.app_claims() ->> 'club_id', ''))
  );

COMMIT;
NOTIFY pgrst, 'reload schema';
