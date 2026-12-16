/** Fonte única de verdade para status de equipamentos. */

export const EQUIPAMENTO_STATUS = [
  {
    value: "ativo",
    label: "Ativo",
    badge: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
    dot:   "bg-green-500",
    borderL: "", // sem destaque de borda na preventiva (usa accent de manutenção)
  },
  {
    value: "reserva",
    label: "Reserva disponível",
    badge: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
    dot:   "bg-blue-500",
    borderL: "border-l-blue-400 dark:border-l-blue-600",
  },
  {
    value: "inativo",
    label: "Inativo",
    badge: "bg-muted text-muted-foreground",
    dot:   "bg-gray-400",
    borderL: "border-l-red-400 dark:border-l-red-600",
  },
] as const;

export type EquipamentoStatusValue = typeof EQUIPAMENTO_STATUS[number]["value"];

export function getStatusConfig(status: string | null | undefined) {
  return (
    EQUIPAMENTO_STATUS.find((s) => s.value === status) ??
    EQUIPAMENTO_STATUS.find((s) => s.value === "inativo")!
  );
}

/** Retorna true se o equipamento está operacional (ativo ou reserva). */
export function isEquipamentoOperacional(status: string | null | undefined): boolean {
  return status === "ativo" || status === "reserva";
}
