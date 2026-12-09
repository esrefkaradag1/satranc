-- Çalışma ve bulmaca kulüp sahipliği: yeni açılan kulüpler boş başlar, yalnızca kendi içeriğini görür.
-- club_id boş (NULL) = yönetici/ortak içerik (yalnızca yönetici görür).
ALTER TABLE public.chess_studies ADD COLUMN IF NOT EXISTS club_id text;
ALTER TABLE public.puzzles ADD COLUMN IF NOT EXISTS club_id text;
CREATE INDEX IF NOT EXISTS idx_chess_studies_club ON public.chess_studies (club_id);
CREATE INDEX IF NOT EXISTS idx_puzzles_club ON public.puzzles (club_id);

-- Mevcut içerik gerçek kulübe (AFYON SATRANÇ SPOR KULÜBÜ) verilir; böylece o kulüp içeriğini kaybetmez.
UPDATE public.chess_studies SET club_id = 'ec37eff0-a8b2-4061-8d1a-39bb7ca57c41' WHERE club_id IS NULL;
UPDATE public.puzzles SET club_id = 'ec37eff0-a8b2-4061-8d1a-39bb7ca57c41' WHERE club_id IS NULL;

-- Eski sürüm tarayıcılar için şema önbelleğini yenile
NOTIFY pgrst, 'reload schema';

-- Logo sütunu (kulüp ekleme için gerekli değil ama logo yükleme için gerekir)
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS profile jsonb;
