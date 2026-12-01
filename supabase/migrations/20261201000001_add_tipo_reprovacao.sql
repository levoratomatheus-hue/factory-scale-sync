-- Adiciona coluna tipo_reprovacao em ordens para distinguir
-- condição 1 (reprocesso — voltou pra linha) de condição 2 (descarte — ficou fora).
ALTER TABLE ordens ADD COLUMN IF NOT EXISTS tipo_reprovacao TEXT;
