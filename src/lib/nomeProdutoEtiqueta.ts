/**
 * Remove o sufixo "M.O." (mão de obra) do nome do produto para exibição
 * em etiquetas impressas. Aceita as variações:
 *   (M.O.)  (M.O)  (MO)  M.O.
 * com ou sem espaço antes, maiúsculas ou minúsculas.
 * O nome no banco e nas telas não é alterado.
 */
export function nomeProdutoEtiqueta(nome: string): string {
  return nome
    .replace(/\s*(\(M\.O\.\)|\(M\.O\)|\(MO\)|M\.O\.)\s*$/i, "")
    .trimEnd();
}
