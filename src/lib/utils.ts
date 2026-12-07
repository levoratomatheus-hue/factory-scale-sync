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
