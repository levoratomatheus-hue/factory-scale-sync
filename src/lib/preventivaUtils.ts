/* ─── Tipos ──────────────────────────────────────────────────────── */

export type PeriodicidadeInfo = {
  valor: number;
  unidade: "dias" | "semanas" | "meses";
  origem: "item" | "tipo";
};

/* ─── periodicidadeEfetiva ───────────────────────────────────────── */
// Retorna a periodicidade do item quando preenchida, senão a do tipo.
// Retorna null quando nenhuma das duas está definida.

export function periodicidadeEfetiva(
  item: { intervalo_valor: number | null; intervalo_unidade: string | null },
  tipo: { intervalo_valor: number | null; intervalo_unidade: string | null },
): PeriodicidadeInfo | null {
  if (item.intervalo_valor && item.intervalo_unidade) {
    return {
      valor: item.intervalo_valor,
      unidade: item.intervalo_unidade as "dias" | "semanas" | "meses",
      origem: "item",
    };
  }
  if (tipo.intervalo_valor && tipo.intervalo_unidade) {
    return {
      valor: tipo.intervalo_valor,
      unidade: tipo.intervalo_unidade as "dias" | "semanas" | "meses",
      origem: "tipo",
    };
  }
  return null;
}

/* ─── somarPeriodicidade ─────────────────────────────────────────── */
// Soma a periodicidade a uma data ISO.
// Para meses: não estoura o dia (ex.: 31/jan + 1 mês = 28/fev).

export function somarPeriodicidade(
  dataStr: string,
  valor: number,
  unidade: "dias" | "semanas" | "meses",
): string {
  const d = new Date(dataStr + "T00:00:00");
  if (unidade === "dias") {
    d.setDate(d.getDate() + valor);
    return d.toISOString().split("T")[0];
  }
  if (unidade === "semanas") {
    d.setDate(d.getDate() + valor * 7);
    return d.toISOString().split("T")[0];
  }
  // meses — sem overflow de dia
  const dia = d.getDate();
  d.setDate(1); // evita overflow ao mudar mês
  d.setMonth(d.getMonth() + valor);
  const ultimoDia = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(dia, ultimoDia));
  return d.toISOString().split("T")[0];
}
