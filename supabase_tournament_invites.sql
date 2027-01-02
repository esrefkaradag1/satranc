-- Turnuvaya davet edilen gruplar (boş = kulübün tüm öğrencileri).
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS invited_groups jsonb NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
