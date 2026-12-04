-- Genel (tüm kulüplere açık) turnuvalar: yönetim açar, kulüpler katılmayı seçer.
-- Supabase SQL Editor'de bir kez çalıştırın.
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS is_global boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS participating_club_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
