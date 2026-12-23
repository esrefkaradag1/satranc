-- Turnuva beraberlik teklifi için gerekli sütun (Supabase SQL Editor'de çalıştırın).
-- Canlı veritabanında bu sütun yoksa teklif yalnızca anlık yayınla (broadcast) iletilir.
ALTER TABLE public.tournament_games ADD COLUMN IF NOT EXISTS draw_offer text;
