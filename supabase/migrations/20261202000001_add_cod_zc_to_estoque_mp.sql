-- Código interno ZC para cada matéria-prima
ALTER TABLE estoque_mp ADD COLUMN IF NOT EXISTS cod_zc TEXT;
