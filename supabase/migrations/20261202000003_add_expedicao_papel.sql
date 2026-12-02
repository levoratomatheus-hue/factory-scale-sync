-- Atualiza constraint de papel para incluir expedicao e diretoria
ALTER TABLE perfis DROP CONSTRAINT IF EXISTS perfis_papel_check;
ALTER TABLE perfis ADD CONSTRAINT perfis_papel_check
  CHECK (papel IN ('gestor','operador','tecnico','comercial','compras','desenvolvimento','expedicao','diretoria'));
