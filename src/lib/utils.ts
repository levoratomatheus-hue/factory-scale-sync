import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Linhas que passam pelo processo de "separar para a linha" no painel da mistura. */
export const LINHAS_COM_SEPARACAO: number[] = [1, 2];

/** Quantidade mínima (kg) para uma OP aparecer na separação. */
export const QTD_MINIMA_SEPARACAO_KG = 75;

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDataHora(valor: string | null | undefined): string {
  if (!valor) return '—';
  try {
    return new Date(valor).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function formatKg(value: number | null | undefined): string {
  if (value == null) return "0,000";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

export function sortOrdens<T extends { status: string; posicao?: number | null; id: string }>(ordens: T[]): T[] {
  return [...ordens].sort((a, b) => {
    const pa = a.posicao ?? 9999;
    const pb = b.posicao ?? 9999;
    if (pa !== pb) return pa - pb;
    return a.id < b.id ? -1 : 1;
  });
}

/** Detalha volumes de uma OP a partir dos registros_diários.
 *  Lê reg.registro_producao (array {qty, peso}) e agrupa por peso, maior primeiro.
 *  Mesma lógica do PainelExpedicao. */
export interface EmbalagemLinha { peso: number; qty: number; }
export function calcEmbalagens(registros: { registro_producao?: unknown }[]): EmbalagemLinha[] {
  const totais = new Map<number, number>();
  for (const reg of registros) {
    const items = Array.isArray(reg.registro_producao) ? reg.registro_producao : [];
    for (const item of items as { qty?: unknown; peso?: unknown }[]) {
      const qty  = Number(item.qty)  || 0;
      const peso = Number(item.peso) || 0;
      if (qty > 0 && peso > 0) totais.set(peso, (totais.get(peso) ?? 0) + qty);
    }
  }
  return [...totais.entries()].sort((a, b) => b[0] - a[0]).map(([peso, qty]) => ({ peso, qty }));
}

/** Formata kg sem zeros desnecessários. Ex.: 25 → "25", 8.5 → "8,5", 8.123 → "8,123" */
export function formatKgCompact(value: number | null | undefined): string {
  if (value == null) return "0";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

/** Formata lista de embalagens como "26 × 25 kg + 1 × 8,5 kg". */
export function formatEmbalagens(embalagens: EmbalagemLinha[]): string {
  if (embalagens.length === 0) return "—";
  return embalagens.map((e) => `${e.qty} × ${formatKgCompact(e.peso)} kg`).join(" + ");
}

/** Extrai a classe do nome do produto: texto antes do primeiro hífen.
 *  Ex: "MBG-10-1869 AZUL-A" → "MBG", "ADT-01-2002 VERMELHO" → "ADT" */
const CLASSE_OVERRIDES: { match: RegExp; classe: string }[] = [
  { match: /^borra\s+geral\s+produ[çc][aã]o$/i, classe: "CPT" },
];
export function getClasse(produto: string | null | undefined): string {
  if (!produto) return "Sem classe";
  const base = String(produto).split("-")[0].trim();
  const override = CLASSE_OVERRIDES.find(({ match }) => match.test(base));
  return override ? override.classe : base;
}

/** Adiciona N meses a uma data dd/mm/aaaa sem estourar o mês.
 *  Ex: "31/01/2024" + 1 → "29/02/2024" */
export function addMeses(dataDDMMAAAA: string, meses: number): string {
  const [d, m, y] = dataDDMMAAAA.split("/").map(Number);
  const result = new Date(y, m - 1 + meses, 1);
  // Último dia do mês alvo caso o dia original não exista
  const ultimoDia = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(d, ultimoDia));
  return `${String(result.getDate()).padStart(2, "0")}/${String(result.getMonth() + 1).padStart(2, "0")}/${result.getFullYear()}`;
}

export function parseHoras(
  horaInicio: string | null | undefined,
  horaFim: string | null | undefined
): number | null {
  if (!horaInicio || !horaFim) return null;
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + (m || 0);
  };
  const diff = toMin(horaFim) - toMin(horaInicio);
  return diff > 0 ? diff / 60 : null;
}
