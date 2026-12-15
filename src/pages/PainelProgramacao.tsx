import { useState, useEffect, useCallback, useMemo, useRef, memo } from "react";
import { useOrdensRealtimeSubscription } from "@/hooks/useOrdensRealtime";
import { useIsMobile } from "@/hooks/use-mobile";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { estornarEstoqueOP, ajustarEstoqueOP, baixarEstoqueOP } from "@/lib/estoqueUtils";
import { StatusBadge } from "@/components/StatusBadge";
import { GripVertical, Loader2, CalendarDays, ArrowRightLeft, Pencil, Trash2, Undo2, CheckCircle2, AlertTriangle, CalendarCheck2, Clock, FlaskConical, Lock, LockOpen, BookOpen, CalendarRange, PauseCircle, Plus, X, ShoppingCart, Package, MoreVertical, ChevronDown, Info, RefreshCw, RotateCcw, Shuffle, Tag } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFormula } from "@/hooks/useFormula";
import { formatKg, sortOrdens, cn, getClasse } from "@/lib/utils";
import { diasUteis, proximoDiaUtil } from "@/lib/diasUteis";
import { avancarOPNaFrenteDoDia, getNextPosicao } from "@/lib/recalcularPosicoes";
import { parseObsItems, formatObsLine } from "@/lib/obsUtils";
import { MarcaBadge } from "@/components/MarcaBadge";
import { EditarOrdemDialog } from "@/components/EditarOrdemDialog";
import { DetalheOrdemDialog } from "@/components/DetalheOrdemDialog";
import {
  DndContext,
  closestCorners,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  useDroppable,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

interface Ordem {
  id: string;
  produto: string;
  lote: string;
  quantidade: number;
  status: string;
  posicao: number | null;
  linha: number;
  balanca: number | null;
  formula_id: string | null;
  tamanho_batelada: number | null;
  obs: string | null;
  obs_laboratorio: string | null;
  marca: string | null;
  requer_mistura: boolean | null;
  data_programacao: string;
  data_emissao: string | null;
  quantidade_real: number | null;
  obs_linha: string | null;
  motivo_reprovacao: string | null;
  data_reprovacao: string | null;
  tipo_op: string | null;
  linha_iniciada: boolean | null;
  liberada_linha: boolean | null;
}

interface NotaProgramacao {
  id: string;
  texto: string;
  cor: "amarelo" | "azul" | "verde" | "rosa";
  data: string | null;
  criado_em: string | null;
}

const COR_CLASSES: Record<string, string> = {
  amarelo: "bg-yellow-200 border-yellow-300",
  azul: "bg-blue-200 border-blue-300",
  verde: "bg-green-200 border-green-300",
  rosa: "bg-pink-200 border-pink-300",
};

const COR_LABELS: Record<string, string> = {
  amarelo: "Amarelo",
  azul: "Azul",
  verde: "Verde",
  rosa: "Rosa",
};

const FormulaDialog = memo(function FormulaDialog({
  ordem,
  onClose,
  onMoverLinha,
}: {
  ordem: Ordem | null;
  onClose: () => void;
  onMoverLinha: (ordemId: string, novaLinha: number) => Promise<void>;
}) {
  const { itens, loading } = useFormula(
    ordem?.formula_id ?? null,
    ordem?.tamanho_batelada ?? null
  );
  const [linhaEdit, setLinhaEdit] = useState<number>(ordem?.linha ?? 1);
  const [movendo, setMovendo] = useState(false);

  // Sync quando a ordem muda (abre outro card)
  useEffect(() => { if (ordem) setLinhaEdit(ordem.linha); }, [ordem?.id]);

  if (!ordem) return null;

  const nbateladas =
    ordem.tamanho_batelada && ordem.tamanho_batelada > 0
      ? Math.round(ordem.quantidade / ordem.tamanho_batelada)
      : null;

  const linhaAlterada = linhaEdit !== ordem.linha;

  return (
    <Dialog open={!!ordem} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-baseline gap-3 flex-wrap">
            <DialogTitle className="leading-tight">{ordem.produto}</DialogTitle>
            <MarcaBadge marca={ordem.marca} />
          </div>
        </DialogHeader>

        <div className="text-sm text-muted-foreground space-y-0.5 mb-2">
          <p className="flex items-center gap-2 flex-wrap">
            Lote <span className="font-medium text-foreground">{ordem.lote}</span>
            <span className="mx-1">·</span>
            <StatusBadge status={ordem.status} />
          </p>
          <p>
            Quantidade total:{" "}
            <span className="font-semibold text-foreground">{formatKg(ordem.quantidade)} kg</span>
            {nbateladas && (
              <>
                <span className="mx-2">·</span>
                <span className="font-semibold text-foreground">{nbateladas}</span> batelada{nbateladas !== 1 ? "s" : ""} de{" "}
                <span className="font-semibold text-foreground">{ordem.tamanho_batelada} kg</span>
              </>
            )}
          </p>
          {ordem.formula_id && (
            <p>Fórmula: <span className="font-medium text-foreground">{ordem.formula_id}</span></p>
          )}
        </div>

        {/* Mover para linha */}
        <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2.5 mb-1">
          <ArrowRightLeft className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium shrink-0">Linha de destino:</span>
          <select
            value={linhaEdit}
            onChange={(e) => setLinhaEdit(Number(e.target.value))}
            className="flex-1 rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {[1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={l}>Linha {l}{l === ordem.linha ? " (atual)" : ""}</option>
            ))}
          </select>
          <Button
            size="sm"
            disabled={!linhaAlterada || movendo}
            onClick={async () => {
              setMovendo(true);
              await onMoverLinha(ordem.id, linhaEdit);
              setMovendo(false);
              onClose();
            }}
          >
            {movendo ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
            {linhaAlterada ? `Mover → L${linhaEdit}` : "Mover"}
          </Button>
        </div>

        {ordem.obs && (() => {
          const obsItems = parseObsItems(ordem.obs);
          return (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 mb-2">
              <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide mb-1">Adições para Mistura</p>
              {obsItems ? (
                <ul className="space-y-0.5">
                  {obsItems.map((item, i) => (
                    <li key={i} className="text-sm text-amber-900 font-mono">{formatObsLine(item)}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-amber-900 whitespace-pre-wrap">{ordem.obs}</p>
              )}
            </div>
          );
        })()}

        {!ordem.formula_id ? (
          <p className="text-sm text-muted-foreground text-center py-6">Sem fórmula vinculada</p>
        ) : loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : itens.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">Fórmula sem itens cadastrados</p>
        ) : (
          <div className="overflow-y-auto flex-1 rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2">Seq</th>
                  <th className="text-left px-3 py-2">Matéria-Prima</th>
                  <th className="text-left px-3 py-2">Un</th>
                  <th className="text-right px-3 py-2">%</th>
                  <th className="text-right px-3 py-2">Qtd (kg)</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((item) => (
                  <tr key={item.id} className="border-t">
                    <td className="px-3 py-2 text-muted-foreground">{item.sequencia ?? "-"}</td>
                    <td className="px-3 py-2 font-medium">{item.materia_prima}</td>
                    <td className="px-3 py-2 text-muted-foreground">{item.unidade ?? "-"}</td>
                    <td className="px-3 py-2 text-right">{item.percentual.toFixed(2).replace(".", ",")}%</td>
                    <td className="px-3 py-2 text-right font-bold">{formatKg(item.quantidade_kg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
});

const LabObsDialog = memo(function LabObsDialog({
  ordem,
  onClose,
  onSalvo,
}: {
  ordem: Ordem;
  onClose: () => void;
  onSalvo: (id: string, obs: string) => void;
}) {
  const [textoOP, setTextoOP] = useState(ordem.obs_laboratorio ?? "");
  const [textoFixo, setTextoFixo] = useState("");
  const [loadingFixo, setLoadingFixo] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Carrega Inf Lab Fixa pelo formula_id
  useEffect(() => {
    if (!ordem.formula_id) return;
    setLoadingFixo(true);
    (supabase as any)
      .from("inf_lab_fixa")
      .select("texto")
      .eq("formula_id", ordem.formula_id)
      .maybeSingle()
      .then(({ data }: { data: { texto: string } | null }) => {
        setTextoFixo(data?.texto ?? "");
        setLoadingFixo(false);
      });
  }, [ordem.formula_id]);

  const handleSalvar = async () => {
    setSalvando(true);
    const promessas: Promise<any>[] = [
      supabase.from("ordens").update({ obs_laboratorio: textoOP } as any).eq("id", ordem.id),
    ];
    if (ordem.formula_id) {
      promessas.push(
        (supabase as any).from("inf_lab_fixa").upsert(
          { formula_id: ordem.formula_id, texto: textoFixo, atualizado_em: new Date().toISOString() },
          { onConflict: "formula_id" }
        )
      );
    }
    const resultados = await Promise.all(promessas);
    setSalvando(false);
    if (resultados.some((r) => r.error)) {
      toast({ title: "Erro ao salvar", variant: "destructive" });
    } else {
      onSalvo(ordem.id, textoOP);
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-violet-500" />
            Informações de Laboratório
          </DialogTitle>
          <DialogDescription className="text-xs">{ordem.produto} · Lote {ordem.lote}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Inf Lab OP</label>
            <p className="text-xs text-muted-foreground">Exclusiva desta OP.</p>
            <textarea
              className="w-full rounded-md border bg-muted/30 p-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-ring"
              rows={3}
              value={textoOP}
              onChange={(e) => setTextoOP(e.target.value)}
              placeholder="Anotações específicas desta OP..."
              autoFocus
            />
          </div>
          {ordem.formula_id && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-violet-700 uppercase tracking-wide">Inf Lab Fixa</label>
              <p className="text-xs text-muted-foreground">Vale para todas as OPs com fórmula <span className="font-medium text-foreground">{ordem.formula_id}</span>.</p>
              {loadingFixo ? (
                <div className="flex justify-center py-2"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
              ) : (
                <textarea
                  className="w-full rounded-md border border-violet-200 bg-violet-50/50 p-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-violet-400"
                  rows={3}
                  value={textoFixo}
                  onChange={(e) => setTextoFixo(e.target.value)}
                  placeholder="Informação fixa para esta fórmula..."
                />
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSalvar} disabled={salvando}>
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

const EMPTY_REGS: any[] = [];

const SortableCard = memo(function SortableCard({
  ordem,
  registros,
  dataSelecionada,
  onReprogramarClick,
  onDblClick,
  onEditar,
  onExcluir,
  onVoltarFila,
  onForcarConclusao,
  onRegistrarDia,
  onVerDetalhes,
  onLab,
  onToggleConfirmado,
  onEditarRegistro,
  onDeletarRegistro,
  onEditarEmissao,
  onAddParada,
  onToggleDestino,
  onVoltarParaPesagem,
  onEnviarParaMistura,
  onEtiquetasAntecipadas,
  isMobile,
}: {
  ordem: Ordem;
  registros?: any[];
  dataSelecionada: string;
  onReprogramarClick: (ordem: Ordem) => void;
  onDblClick: (ordem: Ordem) => void;
  onEditar: (ordem: Ordem) => void;
  onExcluir: (ordem: Ordem) => void;
  onEditarRegistro: (ordem: Ordem, registro: any) => void;
  onDeletarRegistro: (ordem: Ordem, registro: any) => void;
  onVoltarFila: (ordem: Ordem) => void;
  onForcarConclusao: (ordem: Ordem) => void;
  onRegistrarDia: (ordem: Ordem) => void;
  onVerDetalhes: (ordem: Ordem) => void;
  onLab: (ordem: Ordem) => void;
  onToggleConfirmado: (ordem: Ordem) => void;
  onEditarEmissao: (ordem: Ordem) => void;
  onAddParada: (ordem: Ordem) => void;
  onToggleDestino: (ordem: Ordem) => void;
  onVoltarParaPesagem: (ordem: Ordem) => void;
  onEnviarParaMistura: (ordem: Ordem) => void;
  onEtiquetasAntecipadas: (ordem: Ordem) => void;
  isMobile?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [acoesAbertas, setAcoesAbertas] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: ordem.id });

  const du = useMemo(
    () => ordem.data_emissao ? diasUteis(ordem.data_emissao, ordem.data_programacao) : 0,
    [ordem.data_emissao, ordem.data_programacao]
  );
  const atrasado = du > 7;

  // Tom do card concluído — ajuste aqui se precisar calibrar o verde
  const CONCLUIDO_BG = 'border-green-400 bg-green-100/80 dark:bg-green-900/40';

  // Borda colorida por status — igual ao padrão do Comercial
  const reprovadaNesteDia = !!(registros?.some((r: any) => r.reprovado === true && r.data === dataSelecionada));

  const cardBorderClass =
    reprovadaNesteDia                                                ? 'border-red-300 bg-red-50/60 dark:bg-red-900/20' :
    ordem.status === 'concluido'                                     ? CONCLUIDO_BG :
    atrasado                                                         ? 'border-2 border-red-600 dark:border-red-500 bg-red-50/[.05] dark:bg-red-950/20 shadow-[0_0_8px_2px_rgba(220,38,38,0.22)]' :
    ordem.programacao_confirmada                                     ? 'border-green-400' :
    ordem.status === 'em_linha'                                      ? 'border-blue-300 bg-blue-50/50 dark:bg-blue-900/20'    :
    ordem.tipo_op === 'estoque'                                      ? 'border-purple-300 bg-purple-50/50 dark:bg-purple-900/20' :
    'border-border';

  const dotClass =
    reprovadaNesteDia          ? 'bg-red-500'    :
    ordem.status === 'concluido' ? 'bg-green-500' :
    atrasado                   ? 'bg-red-400'    :
    ordem.programacao_confirmada ? 'bg-green-500' :
    ordem.status === 'em_linha'  ? 'bg-blue-500'  :
    ordem.tipo_op === 'estoque'  ? 'bg-purple-500':
    'bg-orange-400';

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, ...(reprovadaNesteDia ? { background: '#fee2e2' } : {}) }}
      className={cn('rounded-xl border bg-card select-none', cardBorderClass)}
    >
      {/* ── Cabeçalho — sempre visível ─────────────────────────── */}
      <div className="flex items-start gap-1.5 px-3 py-2.5">
        {/* Grip — estreito para não empurrar o conteúdo */}
        <button
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          className="mt-0.5 text-muted-foreground/30 hover:text-muted-foreground/60 cursor-grab active:cursor-grabbing shrink-0"
        >
          <GripVertical className="h-4 w-3" />
        </button>

        <span className={cn('mt-1 h-2 w-2 rounded-full shrink-0', dotClass)} />

        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold leading-snug break-words">{ordem.produto}</p>
          <p className="text-xs font-bold tabular-nums text-muted-foreground mt-0.5">{formatKg(ordem.quantidade)} kg</p>
        </div>

        {isMobile && (
          <button
            onClick={(e) => { e.stopPropagation(); setAcoesAbertas((v) => !v); setIsOpen(true); }}
            className="mt-0.5 shrink-0 p-1 text-muted-foreground/60 active:text-foreground"
            title="Ações"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        )}

        <button
          onClick={(e) => { e.stopPropagation(); setIsOpen((v) => !v); }}
          className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
          aria-expanded={isOpen}
        >
          <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform duration-200', isOpen && 'rotate-180')} />
        </button>
      </div>

      {/* ── Corpo expansível ────────────────────────────────────── */}
      <div className={cn('grid transition-[grid-template-rows] duration-200', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="overflow-hidden">
          <div className="px-3 pb-3 pt-1.5 space-y-1 border-t border-black/5 dark:border-white/10">

            {/* Lote + marca */}
            <p className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
              <span>Lote {ordem.lote}</span>
              <MarcaBadge marca={ordem.marca} size="sm" />
            </p>

            {/* Criado em */}
            {ordem.criado_em && (
              <p className="text-xs text-muted-foreground">
                Criado: {format(new Date(ordem.criado_em), "dd/MM/yyyy")}
              </p>
            )}

            {/* Status */}
            <StatusBadge status={ordem.status} className="text-[10px] px-1.5 py-0" />
            {(ordem as any).finalizacao_pendente && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400 whitespace-nowrap">
                Aguardando finalização
              </span>
            )}

            {/* Iniciada na linha — aparece assim que o operador salva o início */}
            {(ordem.status === "em_linha" || (ordem as any).linha_iniciada) && (ordem as any).hora_inicio && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded px-1.5 py-0.5">
                <Clock className="h-2.5 w-2.5 shrink-0" />
                Iniciada às {String((ordem as any).hora_inicio).slice(0, 5)}
              </span>
            )}

            {/* Aguardando registro */}
            {!(ordem as any).hora_inicio && (!registros || registros.length === 0) && (ordem.status === "em_linha" || ordem.status === "aguardando_linha" || ordem.status === "em_pesagem" || ordem.status === "aguardando_mistura") && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded px-1.5 py-0.5">
                <Clock className="h-2.5 w-2.5 shrink-0" />
                aguardando registro
              </span>
            )}

            {/* Registros do dia */}
            {registros && registros.length > 0 && (() => {
              const totalKg = registros.reduce((acc: number, reg: any) => {
                const items: any[] = Array.isArray(reg.registro_producao) ? reg.registro_producao : [];
                return acc + items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
              }, 0);
              const exibirTotal = totalKg > 0 ? totalKg : null;
              return (
                <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-900/20 text-[10px] font-mono text-blue-700 dark:text-blue-300 overflow-hidden">
                  {registros.map((reg: any, i: number) => {
                    const items: any[] = Array.isArray(reg.registro_producao) ? reg.registro_producao : [];
                    const kg = items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
                    const hi = reg.hora_inicio ? String(reg.hora_inicio).slice(0, 5) : null;
                    const hf = reg.hora_fim ? String(reg.hora_fim).slice(0, 5) : null;
                    const dataFmt = reg.data ? format(new Date(reg.data + "T12:00:00"), "dd/MM") : "";
                    const eReprovado = reg.reprovado === true;
                    return (
                      <div key={reg.id} style={eReprovado ? { background: "#fee2e2" } : {}} className={`px-1.5 py-1 ${i > 0 ? "border-t border-blue-200 dark:border-blue-800" : ""} ${eReprovado ? "text-red-700 dark:text-red-400" : ""}`}>
                        <div className="flex items-center gap-1">
                          <span className="w-[28px] shrink-0 text-muted-foreground">{dataFmt}</span>
                          <span className="flex-1 text-right font-semibold">{kg > 0 ? `${kg.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : "—"}</span>
                          {eReprovado && <span className="text-[9px] font-bold text-red-500 uppercase tracking-wide shrink-0">reprov.</span>}
                          <button onClick={(e) => { e.stopPropagation(); onEditarRegistro(ordem, reg); }} className="text-blue-400 hover:text-blue-600 dark:text-blue-500 dark:hover:text-blue-300 shrink-0" title="Editar"><Pencil className="h-3 w-3" /></button>
                          <button onClick={(e) => { e.stopPropagation(); onDeletarRegistro(ordem, reg); }} className="text-blue-300 hover:text-red-500 dark:text-blue-600 dark:hover:text-red-400 shrink-0" title="Excluir"><Trash2 className="h-3 w-3" /></button>
                        </div>
                        {hi && hf && <div className={`mt-0.5 pl-[28px] ${eReprovado ? "text-red-400" : "text-blue-500 dark:text-blue-400"}`}>{hi}–{hf}</div>}
                      </div>
                    );
                  })}
                  {registros.length > 1 && exibirTotal != null && (
                    <div className="flex items-center gap-1 px-1.5 py-1 border-t border-blue-200 dark:border-blue-700 bg-blue-100/80 dark:bg-blue-900/40 font-semibold">
                      <span className="w-[28px] shrink-0 text-muted-foreground">Tot.</span>
                      <span className="flex-1 text-right">{exibirTotal.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg</span>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Atraso */}
            {atrasado && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                {du - 7} {du - 7 === 1 ? 'dia' : 'dias'} em atraso
              </span>
            )}

            {/* Destino */}
            <button
              onClick={(e) => { e.stopPropagation(); onToggleDestino(ordem); }}
              title="Alternar Venda / Estoque"
              className={cn(
                'inline-flex items-center gap-0.5 text-[10px] font-semibold rounded px-1.5 py-0.5 border transition-colors',
                ordem.tipo_op === 'estoque'
                  ? 'text-purple-700 bg-purple-50 border-purple-200 hover:bg-purple-100'
                  : 'text-blue-700 bg-blue-50 border-blue-200 hover:bg-blue-100'
              )}
            >
              {ordem.tipo_op === 'estoque'
                ? <><Package className="h-2.5 w-2.5 shrink-0" /> Estoque</>
                : <><ShoppingCart className="h-2.5 w-2.5 shrink-0" /> Venda</>}
            </button>

            {/* ── Ações desktop — linha horizontal discreta ──────── */}
            {!isMobile && (
              <div className="flex flex-wrap gap-1 pt-1.5 mt-0.5 border-t border-black/5 dark:border-white/10">
                <button onClick={(e) => { e.stopPropagation(); onVerDetalhes(ordem); }} className="text-muted-foreground/50 hover:text-primary" title="Ver detalhes"><Info className="h-3.5 w-3.5" /></button>
                <button onClick={(e) => { e.stopPropagation(); onToggleConfirmado(ordem); }} className={ordem.programacao_confirmada ? "text-green-500 hover:text-green-600" : "text-orange-400 hover:text-orange-500"} title={ordem.programacao_confirmada ? "Confirmado" : "Não confirmado"}>{ordem.programacao_confirmada ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}</button>
                <button onClick={(e) => { e.stopPropagation(); onEditar(ordem); }} className="text-muted-foreground/50 hover:text-primary" title="Editar"><Pencil className="h-3.5 w-3.5" /></button>
                <button onClick={(e) => { e.stopPropagation(); onEditarEmissao(ordem); }} className={ordem.data_emissao ? "text-muted-foreground/70 hover:text-amber-500" : "text-muted-foreground/50 hover:text-amber-500"} title="Emissão"><CalendarRange className="h-3.5 w-3.5" /></button>
                <button onClick={(e) => { e.stopPropagation(); onReprogramarClick(ordem); }} className="text-muted-foreground/50 hover:text-orange-500" title="Reprogramar"><ArrowRightLeft className="h-3.5 w-3.5" /></button>
                {(ordem.status === "em_linha" || ordem.status === "aguardando_linha" || ordem.status === "em_pesagem" || ordem.status === "aguardando_mistura") && <button onClick={(e) => { e.stopPropagation(); onRegistrarDia(ordem); }} className="text-muted-foreground/50 hover:text-blue-600" title="Registrar Dia"><CalendarCheck2 className="h-3.5 w-3.5" /></button>}
                {(ordem.status === "em_linha" || ordem.status === "aguardando_linha") && <button onClick={(e) => { e.stopPropagation(); onForcarConclusao(ordem); }} className="text-muted-foreground/50 hover:text-green-600" title="Forçar Conclusão"><CheckCircle2 className="h-3.5 w-3.5" /></button>}
                {["aguardando_mistura", "em_mistura", "aguardando_linha"].includes(ordem.status) && <button onClick={(e) => { e.stopPropagation(); onVoltarParaPesagem(ordem); }} className="text-muted-foreground/50 hover:text-orange-500" title="Voltar para pesagem"><RotateCcw className="h-3.5 w-3.5" /></button>}
                {ordem.status === "em_linha" && <button onClick={(e) => { e.stopPropagation(); onVoltarFila(ordem); }} className="text-muted-foreground/50 hover:text-amber-600" title="Voltar para Fila"><Undo2 className="h-3.5 w-3.5" /></button>}
                {!ordem.requer_mistura && ["pendente", "em_pesagem", "aguardando_linha"].includes(ordem.status) && !ordem.linha_iniciada && <button onClick={(e) => { e.stopPropagation(); onEnviarParaMistura(ordem); }} className="text-muted-foreground/50 hover:text-teal-600" title="Enviar para mistura"><Shuffle className="h-3.5 w-3.5" /></button>}
                {ordem.formula_id && <button onClick={(e) => { e.stopPropagation(); onDblClick(ordem); }} className="text-muted-foreground/50 hover:text-primary" title="Ver fórmula"><BookOpen className="h-3.5 w-3.5" /></button>}
                <button onClick={(e) => { e.stopPropagation(); onLab(ordem); }} className={ordem.obs_laboratorio ? "text-violet-500 hover:text-violet-600" : "text-muted-foreground/50 hover:text-violet-500"} title="Lab"><FlaskConical className="h-3.5 w-3.5" /></button>
                <button onClick={(e) => { e.stopPropagation(); onAddParada(ordem); }} className="text-muted-foreground/50 hover:text-amber-600" title="Parada"><PauseCircle className="h-3.5 w-3.5" /></button>
                <button onClick={(e) => { e.stopPropagation(); onExcluir(ordem); }} className="text-muted-foreground/50 hover:text-destructive" title="Excluir"><Trash2 className="h-3.5 w-3.5" /></button>
                <button onClick={(e) => { e.stopPropagation(); onEtiquetasAntecipadas(ordem); }} className="text-muted-foreground/50 hover:text-orange-500" title="Etiquetas antecipadas"><Tag className="h-3.5 w-3.5" /></button>
              </div>
            )}

            {/* ── Tray de ações — mobile ─────────────────────────── */}
            {isMobile && acoesAbertas && (
              <div className="flex flex-wrap gap-1.5 pt-2 mt-1 border-t border-black/5 dark:border-white/10" onClick={(e) => e.stopPropagation()}>
                {[
                  { icon: Info,           label: 'Detalhes',    color: 'text-primary',       action: () => { onVerDetalhes(ordem);      setAcoesAbertas(false); } },
                  { icon: ordem.programacao_confirmada ? Lock : LockOpen, label: ordem.programacao_confirmada ? 'Desconfirmar' : 'Confirmar', color: ordem.programacao_confirmada ? 'text-green-600' : 'text-orange-500', action: () => { onToggleConfirmado(ordem); setAcoesAbertas(false); } },
                  { icon: Pencil,         label: 'Editar',      color: 'text-foreground',    action: () => { onEditar(ordem);           setAcoesAbertas(false); } },
                  { icon: CalendarRange,  label: 'Emissão',     color: 'text-amber-600',     action: () => { onEditarEmissao(ordem);    setAcoesAbertas(false); } },
                  { icon: ArrowRightLeft, label: 'Reprogramar', color: 'text-orange-500',    action: () => { onReprogramarClick(ordem); setAcoesAbertas(false); } },
                  ...(ordem.status === "em_linha" || ordem.status === "aguardando_linha" || ordem.status === "em_pesagem" || ordem.status === "aguardando_mistura" ? [
                    { icon: CalendarCheck2, label: 'Reg. Dia', color: 'text-blue-600',  action: () => { onRegistrarDia(ordem);    setAcoesAbertas(false); } },
                  ] : []),
                  ...(ordem.status === "em_linha" || ordem.status === "aguardando_linha" ? [
                    { icon: CheckCircle2,   label: 'Concluir', color: 'text-green-600', action: () => { onForcarConclusao(ordem); setAcoesAbertas(false); } },
                  ] : []),
                  ...(["aguardando_mistura", "em_mistura", "aguardando_linha"].includes(ordem.status) ? [{ icon: RotateCcw, label: 'Voltar Pesagem', color: 'text-orange-500', action: () => { onVoltarParaPesagem(ordem); setAcoesAbertas(false); } }] : []),
                  ...(ordem.status === "em_linha" ? [{ icon: Undo2, label: 'Voltar Fila', color: 'text-amber-600', action: () => { onVoltarFila(ordem); setAcoesAbertas(false); } }] : []),
                  ...(!ordem.requer_mistura && ["pendente", "em_pesagem", "aguardando_linha"].includes(ordem.status) && !ordem.linha_iniciada ? [{ icon: Shuffle, label: 'p/ Mistura', color: 'text-teal-600', action: () => { onEnviarParaMistura(ordem); setAcoesAbertas(false); } }] : []),
                  ...(ordem.formula_id    ? [{ icon: BookOpen, label: 'Fórmula', color: 'text-primary', action: () => { onDblClick(ordem); setAcoesAbertas(false); } }] : []),
                  { icon: ordem.tipo_op === 'estoque' ? Package : ShoppingCart, label: ordem.tipo_op === 'estoque' ? 'Estoque' : 'Venda', color: ordem.tipo_op === 'estoque' ? 'text-purple-600' : 'text-blue-600', action: () => { onToggleDestino(ordem); setAcoesAbertas(false); } },
                  { icon: FlaskConical,   label: 'Lab',         color: ordem.obs_laboratorio ? 'text-violet-600' : 'text-muted-foreground', action: () => { onLab(ordem);      setAcoesAbertas(false); } },
                  { icon: PauseCircle,    label: 'Parada',      color: 'text-amber-600',     action: () => { onAddParada(ordem);               setAcoesAbertas(false); } },
                  { icon: Trash2,         label: 'Excluir',     color: 'text-destructive',   action: () => { onExcluir(ordem);                 setAcoesAbertas(false); } },
                  { icon: Tag,            label: 'Etiq. Antec.', color: 'text-orange-500',   action: () => { onEtiquetasAntecipadas(ordem);    setAcoesAbertas(false); } },
                ].map(({ icon: Icon, label, color, action }) => (
                  <button key={label} onClick={action} className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-muted active:bg-muted/70 text-xs font-medium min-h-[44px] ${color}`}>
                    <Icon className="h-3.5 w-3.5 shrink-0" />{label}
                  </button>
                ))}
              </div>
            )}

          </div>
        </div>
      </div>
    </div>
  );
});

const LinhaColumn = memo(function LinhaColumn({
  linha,
  ordens,
  registrosDoDia,
  dataSelecionada,
  onReprogramarClick,
  onDblClick,
  onEditar,
  onExcluir,
  onVoltarFila,
  onForcarConclusao,
  onRegistrarDia,
  onVerDetalhes,
  onLab,
  onToggleConfirmado,
  onEditarRegistro,
  onDeletarRegistro,
  onEditarEmissao,
  onAddParada,
  onToggleDestino,
  onVoltarParaPesagem,
  onEnviarParaMistura,
  onEtiquetasAntecipadas,
  isMobile,
}: {
  linha: number;
  ordens: Ordem[];
  registrosDoDia: Record<string, any[]>;
  dataSelecionada: string;
  onReprogramarClick: (ordem: Ordem) => void;
  onDblClick: (ordem: Ordem) => void;
  onEditar: (ordem: Ordem) => void;
  onExcluir: (ordem: Ordem) => void;
  onVoltarFila: (ordem: Ordem) => void;
  onForcarConclusao: (ordem: Ordem) => void;
  onRegistrarDia: (ordem: Ordem) => void;
  onVerDetalhes: (ordem: Ordem) => void;
  onLab: (ordem: Ordem) => void;
  onToggleConfirmado: (ordem: Ordem) => void;
  onEditarRegistro: (ordem: Ordem, registro: any) => void;
  onDeletarRegistro: (ordem: Ordem, registro: any) => void;
  onEditarEmissao: (ordem: Ordem) => void;
  onAddParada: (ordem: Ordem) => void;
  onToggleDestino: (ordem: Ordem) => void;
  onVoltarParaPesagem: (ordem: Ordem) => void;
  onEnviarParaMistura: (ordem: Ordem) => void;
  onEtiquetasAntecipadas: (ordem: Ordem) => void;
  isMobile?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `linha-${linha}` });

  const totalKg = useMemo(
    () => ordens.reduce((acc, o) => {
      const regs = (registrosDoDia[o.id] ?? EMPTY_REGS).filter((r: any) => r.data === dataSelecionada);
      const produzido = regs.reduce((sum: number, reg: any) => {
        const items: any[] = Array.isArray(reg.registro_producao) ? reg.registro_producao : [];
        return sum + items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
      }, 0);
      if (produzido > 0) return acc + produzido;
      if (o.status === "concluido") return acc + (Number(o.quantidade_real) || Number(o.quantidade) || 0);
      return acc + (Number(o.quantidade) || 0);
    }, 0),
    [ordens, registrosDoDia, dataSelecionada]
  );

  return (
    <div className={`flex flex-col ${isMobile ? "w-full h-full" : "h-full min-w-[200px] w-[200px]"}`}>
      {/* Cabeçalho da coluna — fica parado enquanto os cards rolam */}
      <div className="shrink-0 mb-2">
        <div className="bg-muted rounded-md py-1.5 px-2 flex items-center justify-between">
          <span className="text-xs font-bold">Linha {linha}</span>
          <span className="text-xs text-muted-foreground">{ordens.length}</span>
        </div>
      </div>
      <SortableContext
        items={ordens.map((o) => o.id)}
        strategy={verticalListSortingStrategy}
      >
        <div
          ref={setNodeRef}
          className={`flex-1 min-h-0 overflow-y-auto space-y-1.5 rounded-lg transition-colors ${isOver ? "bg-primary/5 ring-1 ring-primary/30" : ""}`}
        >
          {ordens.length === 0 ? (
            <div className="flex items-center justify-center h-20 rounded-lg border border-dashed text-xs text-muted-foreground">
              Sem ordens
            </div>
          ) : (
            ordens.map((ordem) => (
              <SortableCard key={ordem.id} ordem={ordem} registros={registrosDoDia[ordem.id] ?? EMPTY_REGS} dataSelecionada={dataSelecionada} onReprogramarClick={onReprogramarClick} onDblClick={onDblClick} onEditar={onEditar} onExcluir={onExcluir} onVoltarFila={onVoltarFila} onForcarConclusao={onForcarConclusao} onRegistrarDia={onRegistrarDia} onVerDetalhes={onVerDetalhes} onLab={onLab} onToggleConfirmado={onToggleConfirmado} onEditarRegistro={onEditarRegistro} onDeletarRegistro={onDeletarRegistro} onEditarEmissao={onEditarEmissao} onAddParada={onAddParada} onToggleDestino={onToggleDestino} onVoltarParaPesagem={onVoltarParaPesagem} onEnviarParaMistura={onEnviarParaMistura} onEtiquetasAntecipadas={onEtiquetasAntecipadas} isMobile={isMobile} />
            ))
          )}
        </div>
      </SortableContext>
      <div className="shrink-0 mt-2 border-t pt-2">
        <p className="text-xs text-muted-foreground text-right">
          Total:{" "}
          <span className="font-semibold text-foreground">
            {formatKg(totalKg)} kg
          </span>
        </p>
      </div>
    </div>
  );
});

export default function PainelProgramacao() {
  const todayStr = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);
  const isMobile = useIsMobile();
  const [linhaAtivaMobile, setLinhaAtivaMobile] = useState(1);
  const [data, setData] = useState(todayStr);
  const [ordens, setOrdens] = useState<Ordem[]>([]);
  const [loading, setLoading] = useState(true);
  const [ordemFormula, setOrdemFormula] = useState<Ordem | null>(null);
  const [ordemEditando, setOrdemEditando] = useState<Ordem | null>(null);
  const [ordemParaExcluir, setOrdemParaExcluir] = useState<Ordem | null>(null);
  const [registrosDoDia, setRegistrosDoDia] = useState<Record<string, any[]>>({});
  const [excluindo, setExcluindo] = useState(false);
  const [ordemParaVoltar, setOrdemParaVoltar] = useState<Ordem | null>(null);
  const [voltando, setVoltando] = useState(false);
  const [confirmEnviarMistura, setConfirmEnviarMistura] = useState<Ordem | null>(null);
  const [enviandoMistura, setEnviandoMistura] = useState(false);
  const [ordemParaVoltarPesagem, setOrdemParaVoltarPesagem] = useState<Ordem | null>(null);
  const [voltandoPesagem, setVoltandoPesagem] = useState(false);
  const [voltarPesagemDados, setVoltarPesagemDados] = useState<{ jaProduzidoKg: number; faltaKg: number } | null>(null);
  const [voltarPesagemBatelada, setVoltarPesagemBatelada] = useState('');
  const [voltarPesagemItens, setVoltarPesagemItens] = useState<{ sequencia: number | null; materia_prima: string; quantidade_kg: number }[]>([]);
  const [voltarPesagemFormulaBase, setVoltarPesagemFormulaBase] = useState<{ sequencia: number | null; materia_prima: string; percentual: number }[]>([]);
  const [voltarPesagemTipo, setVoltarPesagemTipo] = useState<'mesma' | 'extra'>('mesma');
  const [voltarPesagemObsExtra, setVoltarPesagemObsExtra] = useState([{ qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }]);
  const [voltarPesagemCarregando, setVoltarPesagemCarregando] = useState(false);
  const [ordemParaForcar, setOrdemParaForcar] = useState<Ordem | null>(null);
  const [forcarHoraInicio, setForcarHoraInicio] = useState("");
  const [forcarHoraFim, setForcarHoraFim] = useState("");
  const [forcarProdItems, setForcarProdItems] = useState([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
  const [forcarQtdReal, setForcarQtdReal] = useState("");
  const [forcando, setForcando] = useState(false);
  const [ordemParaRegistrar, setOrdemParaRegistrar] = useState<Ordem | null>(null);
  const [ordemParaReprogramar, setOrdemParaReprogramar] = useState<Ordem | null>(null);
  const [novaDataReprogramar, setNovaDataReprogramar] = useState("");
  const [salvandoReprogramar, setSalvandoReprogramar] = useState(false);
  const [ordemEditandoEmissao, setOrdemEditandoEmissao] = useState<Ordem | null>(null);
  const [novaDataEmissao, setNovaDataEmissao] = useState("");
  const [salvandoEmissao, setSalvandoEmissao] = useState(false);
  const [ordemDetalhe, setOrdemDetalhe] = useState<Ordem | null>(null);
  const [regDia, setRegDia] = useState(todayStr);
  const [regHoraInicio, setRegHoraInicio] = useState("");
  const [regHoraFim, setRegHoraFim] = useState("");
  const [regProdItems, setRegProdItems] = useState([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
  const [registrando, setRegistrando] = useState(false);
  const [ordemLab, setOrdemLab] = useState<Ordem | null>(null);
  const [editRegOrdem, setEditRegOrdem] = useState<Ordem | null>(null);
  const [editRegRegistro, setEditRegRegistro] = useState<any>(null);
  const editRegDataOriginal = useRef<string>("");
  const [editRegData, setEditRegData] = useState("");
  const [editRegHoraInicio, setEditRegHoraInicio] = useState("");
  const [editRegHoraFim, setEditRegHoraFim] = useState("");
  const [editRegItems, setEditRegItems] = useState<{ qty: string; peso: string }[]>([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
  const [editandoRegistro, setEditandoRegistro] = useState(false);
  const [ordemParaParada, setOrdemParaParada] = useState<Ordem | null>(null);
  const [paradaMotivo, setParadaMotivo] = useState("");
  const [confirmEtiquetasAntecipadas, setConfirmEtiquetasAntecipadas] = useState<Ordem | null>(null);
  const [etiqQtd, setEtiqQtd] = useState('');
  const [etiqPeso, setEtiqPeso] = useState('25');
  const [etiqQtdManual, setEtiqQtdManual] = useState(false);
  const [etiqDataProd, setEtiqDataProd] = useState('');
  const [etiqValidade, setEtiqValidade] = useState('');

  // Modal parada avulsa (gestor)
  const [modalParadaAvulsaAberto, setModalParadaAvulsaAberto] = useState(false);
  const [paradaAvulsaLinha, setParadaAvulsaLinha] = useState("1");
  const [paradaAvulsaMotivo, setParadaAvulsaMotivo] = useState("");
  const [paradaAvulsaData, setParadaAvulsaData] = useState(todayStr);
  const [paradaAvulsaHoraInicio, setParadaAvulsaHoraInicio] = useState("");
  const [paradaAvulsaHoraFim, setParadaAvulsaHoraFim] = useState("");
  const [salvandoParadaAvulsa, setSalvandoParadaAvulsa] = useState(false);

  // Notas
  const [notas, setNotas] = useState<NotaProgramacao[]>([]);
  const [modalNotaAberto, setModalNotaAberto] = useState(false);
  const [notaTexto, setNotaTexto] = useState("");
  const [notaCor, setNotaCor] = useState<"amarelo" | "azul" | "verde" | "rosa">("amarelo");
  const [notaData, setNotaData] = useState("");
  const [salvandoNota, setSalvandoNota] = useState(false);
  const [paradaData, setParadaData] = useState(todayStr);
  const [paradaHoraInicio, setParadaHoraInicio] = useState("");
  const [paradaHoraFim, setParadaHoraFim] = useState("");
  const [salvandoParada, setSalvandoParada] = useState(false);

  // Copiar programação para outro dia
  const [modalCopiarAberto, setModalCopiarAberto] = useState(false);
  const [dataCopiarDestino, setDataCopiarDestino] = useState("");
  const [copiarLinha, setCopiarLinha] = useState<string>("todas");
  const [copiando, setCopiando] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } })
  );

  const dataRef = useRef(data);
  dataRef.current = data;

  // Ref para registrosDoDia — permite que handleDeletarRegistro seja estável
  // sem precisar de [registrosDoDia] como dependência (invalida memo de todas as colunas a cada fetch)
  const registrosDoDiaRef = useRef<Record<string, any[]>>({});
  registrosDoDiaRef.current = registrosDoDia;

  const fetchOrdens = useCallback(async (dataSel: string, showLoading = true) => {
    if (showLoading) setLoading(true);
    const fields = "id, produto, lote, quantidade, quantidade_real, status, posicao, linha, balanca, formula_id, tamanho_batelada, obs, obs_linha, obs_laboratorio, marca, requer_mistura, data_programacao, data_emissao, programacao_confirmada, criado_em, motivo_reprovacao, data_reprovacao, tipo_op, hora_inicio, linha_iniciada, liberada_linha, finalizacao_pendente";

    // Round-trip 1: OPs programadas + IDs de ordens com registros nesta data (paralelo)
    const [{ data: programadas }, { data: regsHoje }] = await Promise.all([
      supabase
        .from("ordens")
        .select(fields)
        .eq("data_programacao", dataSel)
        .not("linha", "is", null)
        .order("posicao", { ascending: true, nullsFirst: false }),
      (supabase as any)
        .from("registros_diarios")
        .select("ordem_id")
        .eq("data", dataSel),
    ]);

    const programadasIds = new Set((programadas ?? []).map((o: any) => o.id));

    // IDs de ordens com registros neste dia, excluindo já programadas
    const extraIdsFromRegs = [...new Set((regsHoje ?? []).map((r: any) => r.ordem_id))]
      .filter((id: string) => !programadasIds.has(id));

    // Round-trip 2: extra OPs (com regs mas não programadas) + registros de TODAS as ordens em paralelo
    const allIds = [...programadasIds, ...extraIdsFromRegs];
    const [extraResult, allRegsResult] = await Promise.all([
      extraIdsFromRegs.length > 0
        ? supabase.from("ordens").select(fields).in("id", extraIdsFromRegs).not("linha", "is", null)
        : Promise.resolve({ data: [] as any[] }),
      allIds.length > 0
        ? (supabase as any)
            .from("registros_diarios")
            .select("id, ordem_id, data, registro_producao, hora_inicio, hora_fim, reprovado")
            .in("ordem_id", allIds)
            .order("data", { ascending: true })
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const extraOrdens = (extraResult.data ?? []) as Ordem[];
    const all = [...(programadas ?? []) as Ordem[], ...extraOrdens];
    const deduped = [...new Map(all.map((o) => [o.id, o])).values()];

    const regsPorOrdem: Record<string, any[]> = {};
    ((allRegsResult.data ?? []) as any[]).forEach((r: any) => {
      if (!regsPorOrdem[r.ordem_id]) regsPorOrdem[r.ordem_id] = [];
      regsPorOrdem[r.ordem_id].push(r);
    });

    // OP concluída (ou aguardando liberação) só aparece nos dias em que foi PRODUZIDA,
    // ou seja, nos dias em que tem registro, e não no dia em que foi liberada.
    const visiveis = deduped.filter((o: any) => {
      if (o.status !== "concluido" && o.status !== "aguardando_liberacao") return true;
      const diasComRegistro = new Set((regsPorOrdem[o.id] ?? []).map((r: any) => r.data));
      if (diasComRegistro.size === 0) return true; // concluída direto, sem registros: fica pela data programada
      return diasComRegistro.has(dataSel);
    });

    setRegistrosDoDia(regsPorOrdem);
    setOrdens(visiveis);
    setLoading(false);
  }, []);

  // Re-busca ao mudar o dia — sem spinner: dados anteriores ficam visíveis enquanto carrega
  useEffect(() => {
    fetchOrdens(data, false);
  }, [data, fetchOrdens]);

  const fetchOrdensRef = useRef(fetchOrdens);
  fetchOrdensRef.current = fetchOrdens;

  // ── Realtime: ordens via canal global ────────────────────────────────────────
  const progIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    progIdsRef.current = new Set(ordens.map((o: any) => o.id));
  }, [ordens]);

  const progDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOrdensRealtimeSubscription(
    (payload) => {
      if (payload.type === 'RESYNC') {
        if (progDebounceRef.current) clearTimeout(progDebounceRef.current);
        fetchOrdensRef.current(dataRef.current, false);
        return;
      }
      if (progDebounceRef.current) clearTimeout(progDebounceRef.current);
      progDebounceRef.current = setTimeout(() => fetchOrdensRef.current(dataRef.current, false), 1500);
    },
    (payload) => {
      if (payload.eventType === 'DELETE') return true;
      const rec = payload.new ?? payload.old;
      if (!rec) return true;
      return (
        rec.data_programacao === dataRef.current ||
        rec.data_reprovacao  === dataRef.current ||
        progIdsRef.current.has(rec.id)
      );
    },
  );

  // ── Realtime: registros_diários (canal próprio, não consolidado) ──────────────
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const trigger = (payload: any) => {
      const rec = payload?.new ?? payload?.old;
      if (rec && rec.data !== dataRef.current) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fetchOrdensRef.current(dataRef.current, false), 1500);
    };
    const channel = supabase
      .channel('programacao-registros-diarios')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'registros_diarios' }, trigger)
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchNotas = useCallback(async () => {
    const { data: rows } = await (supabase as any)
      .from("notas_programacao")
      .select("id, texto, cor, data, criado_em")
      .order("criado_em", { ascending: true });
    setNotas((rows ?? []) as NotaProgramacao[]);
  }, []);

  useEffect(() => { fetchNotas(); }, [fetchNotas]);

  const handleSalvarNota = async () => {
    if (!notaTexto.trim()) return;
    setSalvandoNota(true);
    const { error } = await (supabase as any).from("notas_programacao").insert({
      texto: notaTexto.trim(),
      cor: notaCor,
      data: notaData || null,
    });
    setSalvandoNota(false);
    if (error) { toast({ title: "Erro ao salvar nota", variant: "destructive" }); return; }
    setModalNotaAberto(false);
    setNotaTexto("");
    setNotaCor("amarelo");
    setNotaData("");
    fetchNotas();
  };

  const handleDeletarNota = async (id: string) => {
    const { error } = await (supabase as any).from("notas_programacao").delete().eq("id", id);
    if (error) { toast({ title: "Erro ao deletar nota", variant: "destructive" }); return; }
    setNotas((prev) => prev.filter((n) => n.id !== id));
  };

  const notasVisiveis = useMemo(
    () => notas.filter((n) => !n.data || n.data === data),
    [notas, data],
  );

  const handleReorder = async (linha: number, reordered: Ordem[]) => {
    const anterior = ordens;

    // Atualiza posicao nos objetos para que ordensParaLinha não reverta a ordem
    const comPosicao = reordered.map((o, i) => ({ ...o, posicao: i + 1 }));

    setOrdens((prev) => [
      ...prev.filter((o) => o.linha !== linha),
      ...comPosicao,
    ]);

    const ids = comPosicao.map((o) => o.id);
    const posicoes = comPosicao.map((_, i) => i + 1);
    const { error } = await supabase.rpc('reordenar_posicoes', { p_ids: ids, p_posicoes: posicoes });

    if (error) {
      setOrdens(anterior);
      toast({ title: "Erro ao salvar sequência", description: "Tente novamente.", variant: "destructive" });
    }
  };

  const handleReprogramarClick = useCallback((o: Ordem) => {
    setOrdemParaReprogramar(o);
    setNovaDataReprogramar("");
  }, []);

  const handleRegistrarDiaClick = useCallback((o: Ordem) => {
    setOrdemParaRegistrar(o);
    setRegDia(o.data_programacao);
  }, []);

  const handleEditarEmissaoClick = useCallback((o: Ordem) => {
    setOrdemEditandoEmissao(o);
    setNovaDataEmissao(o.data_emissao ?? "");
  }, []);

  const handleToggleConfirmado = useCallback(async (ordem: Ordem) => {
    const novoValor = !ordem.programacao_confirmada;
    setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, programacao_confirmada: novoValor } : o));
    const { error } = await supabase
      .from("ordens")
      .update({ programacao_confirmada: novoValor } as any)
      .eq("id", ordem.id);
    if (error) {
      setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, programacao_confirmada: ordem.programacao_confirmada } : o));
      toast({ title: "Erro ao atualizar confirmação", description: error.message, variant: "destructive" });
    }
  }, []);

  const handleToggleDestino = useCallback(async (ordem: Ordem) => {
    const novoValor = ordem.tipo_op === 'estoque' ? 'venda' : 'estoque';
    setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, tipo_op: novoValor } : o));
    const { error } = await supabase
      .from("ordens")
      .update({ tipo_op: novoValor } as any)
      .eq("id", ordem.id);
    if (error) {
      setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, tipo_op: ordem.tipo_op } : o));
      toast({ title: "Erro ao alterar destino", description: error.message, variant: "destructive" });
    }
  }, []);

  const handleReprogramar = async (id: string, novaData: string) => {
    const ordem = ordens.find((o) => o.id === id);
    if (!ordem) return;

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dataSelecionada = new Date(novaData + "T00:00:00");
    if (dataSelecionada < hoje) {
      const confirmado = window.confirm("A data selecionada é anterior a hoje. Tem certeza que deseja reprogramar para o passado?");
      if (!confirmado) return;
    }

    const novaPosicao = await getNextPosicao(ordem.linha);
    const { error } = await supabase
      .from("ordens")
      .update({ data_programacao: novaData, posicao: novaPosicao } as any)
      .eq("id", id);

    if (error) {
      toast({ title: "Erro ao reprogramar ordem", description: error.message, variant: "destructive" });
    } else {
      setOrdens((prev) => prev.filter((o) => o.id !== id));
      toast({ title: "Ordem reprogramada com sucesso" });
    }
  };

  const handleSalvarEmissao = async () => {
    if (!ordemEditandoEmissao) return;
    setSalvandoEmissao(true);
    const { error } = await supabase
      .from("ordens")
      .update({ data_emissao: novaDataEmissao || null, criado_em: novaDataEmissao || null } as any)
      .eq("id", ordemEditandoEmissao.id);
    setSalvandoEmissao(false);
    if (error) {
      toast({ title: "Erro ao salvar data de emissão", description: error.message, variant: "destructive" });
      return;
    }
    setOrdens((prev) => prev.map((o) => o.id === ordemEditandoEmissao.id ? { ...o, data_emissao: novaDataEmissao || null, criado_em: novaDataEmissao || null } : o));
    toast({ title: "Data de emissão atualizada" });
    setOrdemEditandoEmissao(null);
    setNovaDataEmissao("");
  };

  const handleMoverLinha = useCallback(async (id: string, novaLinha: number) => {
    const novaPosicao = await getNextPosicao(novaLinha);

    const { error } = await supabase
      .from("ordens")
      .update({ linha: novaLinha, posicao: novaPosicao } as any)
      .eq("id", id);

    if (error) {
      toast({ title: "Erro ao mover ordem", description: error.message, variant: "destructive" });
      return;
    }

    setOrdens((prev) =>
      prev.map((o) => o.id === id ? { ...o, linha: novaLinha, posicao: novaPosicao } : o)
    );
    toast({ title: `Ordem movida para Linha ${novaLinha}` });
  }, []);

  const handleExcluirDia = async () => {
    if (!ordemParaExcluir) return;
    setExcluindo(true);

    // 1. Apaga o registro_diario deste dia, se existir
    const { data: regsDia } = await (supabase as any)
      .from("registros_diarios")
      .select("id")
      .eq("ordem_id", ordemParaExcluir.id)
      .eq("data", data);

    if (regsDia && regsDia.length > 0) {
      const ids = regsDia.map((r: any) => r.id);
      const { error } = await (supabase as any).from("registros_diarios").delete().in("id", ids);
      if (error) {
        toast({ title: "Erro ao excluir registro do dia", description: error.message, variant: "destructive" });
        setExcluindo(false);
        setOrdemParaExcluir(null);
        return;
      }
    }

    // 2. Busca o registro mais recente de outros dias para reprogramar a OP
    const { data: outrosDias } = await (supabase as any)
      .from("registros_diarios")
      .select("data")
      .eq("ordem_id", ordemParaExcluir.id)
      .neq("data", data)
      .order("data", { ascending: false })
      .limit(1);

    const novaData = outrosDias && outrosDias.length > 0 ? outrosDias[0].data : null;

    // 3. Move a data_programacao para o dia mais recente com registro (ou seta null)
    //    para remover o card deste dia sem apagar a OP
    await supabase.from("ordens").update({ data_programacao: novaData } as any).eq("id", ordemParaExcluir.id);

    setOrdens((prev) => prev.filter((o) => o.id !== ordemParaExcluir.id));
    setRegistrosDoDia((prev) => { const n = { ...prev }; delete n[ordemParaExcluir.id]; return n; });
    toast({ title: "Registro do dia removido. Histórico anterior mantido." });

    setExcluindo(false);
    setOrdemParaExcluir(null);
  };

  const handleExcluirOP = async () => {
    if (!ordemParaExcluir) return;
    setExcluindo(true);
    if (ordemParaExcluir.status === 'concluido') {
      try {
        await estornarEstoqueOP(ordemParaExcluir.id);
      } catch (err: any) {
        setExcluindo(false);
        setOrdemParaExcluir(null);
        toast({ title: 'Erro ao estornar estoque', description: err?.message ?? 'Falha desconhecida', variant: 'destructive' });
        return;
      }
    }
    const { error } = await supabase.from("ordens").delete().eq("id", ordemParaExcluir.id);
    setExcluindo(false);
    setOrdemParaExcluir(null);
    if (error) {
      toast({ title: "Erro ao excluir ordem", description: error.message, variant: "destructive" });
    } else {
      setOrdens((prev) => prev.filter((o) => o.id !== ordemParaExcluir.id));
      toast({ title: "Ordem excluída com sucesso!" });
    }
  };

  const handleVoltarFila = async () => {
    if (!ordemParaVoltar) return;
    setVoltando(true);
    const { error } = await supabase
      .from("ordens")
      .update({ status: "aguardando_linha" } as any)
      .eq("id", ordemParaVoltar.id);
    if (!error) {
      supabase.from("historico").insert({
        ordem_id: ordemParaVoltar.id,
        status_anterior: "em_linha",
        status_novo: "aguardando_linha",
      });
      setOrdens((prev) => prev.map((o) => o.id === ordemParaVoltar.id ? { ...o, status: "aguardando_linha" } : o));
      toast({ title: "Ordem voltou para a fila" });
    } else {
      toast({ title: "Erro ao voltar para fila", description: error.message, variant: "destructive" });
    }
    setVoltando(false);
    setOrdemParaVoltar(null);
  };

  const handleEnviarParaMistura = async () => {
    if (!confirmEnviarMistura) return;
    setEnviandoMistura(true);
    const ordem = confirmEnviarMistura;
    const novoStatus = ordem.status === "aguardando_linha" ? "aguardando_mistura" : ordem.status;
    const update: any = { requer_mistura: true };
    if (ordem.status === "aguardando_linha") {
      update.status = "aguardando_mistura";
      if (ordem.liberada_linha) update.liberada_linha = false;
    }
    const { error } = await (supabase as any).from("ordens").update(update).eq("id", ordem.id);
    if (!error) {
      await (supabase as any).from("historico").insert({
        ordem_id: ordem.id,
        status_anterior: ordem.status,
        status_novo: novoStatus,
        obs: "Enviada para mistura (mudança de plano)",
      });
      setOrdens((prev) => prev.map((o) =>
        o.id === ordem.id ? { ...o, requer_mistura: true, ...(ordem.status === "aguardando_linha" ? { status: "aguardando_mistura", liberada_linha: false } : {}) } : o
      ));
      toast({
        title: "OP enviada para mistura",
        description: "Confira as adições para mistura desta OP (use o botão Editar) e inclua os itens necessários se precisar.",
        duration: 7000,
      });
    } else {
      toast({ title: "Erro ao enviar para mistura", description: error.message, variant: "destructive" });
    }
    setEnviandoMistura(false);
    setConfirmEnviarMistura(null);
  };

  const abrirVoltarParaPesagem = async (ordem: Ordem) => {
    setOrdemParaVoltarPesagem(ordem);
    setVoltarPesagemDados(null);
    setVoltarPesagemBatelada('');
    setVoltarPesagemItens([]);
    setVoltarPesagemFormulaBase([]);
    setVoltarPesagemCarregando(true);
    const [{ data: pesagensData }, { data: formulaData }, { data: baseData }] = await Promise.all([
      (supabase as any).from('pesagens').select('kg_nominal').eq('ordem_id', ordem.id).not('fim', 'is', null),
      (supabase as any).from('ordens_formula').select('sequencia, materia_prima, quantidade_kg').eq('ordem_id', ordem.id).order('sequencia', { ascending: true }),
      ordem.formula_id
        ? (supabase as any).from('formulas').select('sequencia, materia_prima, percentual').eq('formula_id', ordem.formula_id).order('sequencia', { ascending: true })
        : Promise.resolve({ data: [] }),
    ]);
    const jaProduzidoKg = (pesagensData ?? []).reduce((s: number, p: any) => s + (p.kg_nominal ?? 0), 0);
    const faltaKg = ordem.quantidade - jaProduzidoKg;
    setVoltarPesagemDados({ jaProduzidoKg, faltaKg });
    setVoltarPesagemItens((formulaData ?? []) as { sequencia: number | null; materia_prima: string; quantidade_kg: number }[]);
    setVoltarPesagemFormulaBase((baseData ?? []) as { sequencia: number | null; materia_prima: string; percentual: number }[]);
    setVoltarPesagemCarregando(false);
  };

  const handleVoltarParaPesagem = async () => {
    if (!ordemParaVoltarPesagem) return;
    setVoltandoPesagem(true);
    const jaProduzidoKg = voltarPesagemDados?.jaProduzidoKg ?? 0;
    const update: any = { status: "pendente", bateladas_feitas: 0, obs_pausa: null };

    if (voltarPesagemTipo === 'extra') {
      const novaBatelada = voltarPesagemBatelada ? parseFloat(voltarPesagemBatelada.replace(',', '.')) : null;
      if (novaBatelada && novaBatelada > 0) update.tamanho_batelada = novaBatelada;
      const filledObs = voltarPesagemObsExtra.filter((r) => r.mp.trim() || r.qty.trim());
      update.obs_carga_extra = filledObs.length > 0
        ? JSON.stringify(filledObs.map((r) => ({ qty: parseInt(r.qty) || 0, mp: r.mp.trim() })))
        : null;
    } else {
      update.obs_carga_extra = null;
    }

    const { error } = await (supabase as any)
      .from("ordens")
      .update(update)
      .eq("id", ordemParaVoltarPesagem.id);

    if (!error) {
      // Carga extra: salvar fórmula editada no ordens_formula
      if (voltarPesagemTipo === 'extra' && voltarPesagemItens.length > 0) {
        await (supabase as any).from("ordens_formula").delete().eq("ordem_id", ordemParaVoltarPesagem.id);
        await (supabase as any).from("ordens_formula").insert(
          voltarPesagemItens.map((item) => ({
            ordem_id: ordemParaVoltarPesagem!.id,
            sequencia: item.sequencia,
            materia_prima: item.materia_prima,
            quantidade_kg: item.quantidade_kg,
          }))
        );
      }
      supabase.from("historico").insert({
        ordem_id: ordemParaVoltarPesagem.id,
        status_anterior: ordemParaVoltarPesagem.status,
        status_novo: "pendente",
        obs: jaProduzidoKg > 0
          ? `Retorno para pesagem (${voltarPesagemTipo === 'extra' ? 'carga extra' : 'mesma carga'}) — ${formatKg(jaProduzidoKg)} kg já pesados`
          : "Retorno para pesagem solicitado pelo gestor — pesagem anterior cancelada",
      } as any);
      const novaBatelada = voltarPesagemTipo === 'extra' && voltarPesagemBatelada
        ? parseFloat(voltarPesagemBatelada.replace(',', '.'))
        : null;
      setOrdens((prev) => prev.map((o) => o.id === ordemParaVoltarPesagem!.id
        ? { ...o, status: "pendente", bateladas_feitas: 0, obs_pausa: null, ...(novaBatelada ? { tamanho_batelada: novaBatelada } : {}) }
        : o
      ));
      toast({ title: "OP voltou para a pesagem" });
    } else {
      toast({ title: "Erro ao voltar para pesagem", description: error.message, variant: "destructive" });
    }
    setVoltandoPesagem(false);
    setOrdemParaVoltarPesagem(null); setVoltarPesagemDados(null); setVoltarPesagemBatelada(''); setVoltarPesagemItens([]); setVoltarPesagemFormulaBase([]); setVoltarPesagemTipo('mesma'); setVoltarPesagemObsExtra([{ qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }]);
  };

  const handleForcarConclusao = async () => {
    if (!ordemParaForcar) return;
    setForcando(true);

    const filledItems = forcarProdItems.filter((r) => r.qty.trim() || r.peso.trim());
    if (filledItems.length > 0) {
      const { error: errReg } = await (supabase as any).from("registros_diarios").insert({
        ordem_id: ordemParaForcar.id,
        data: ordemParaForcar.data_programacao,
        hora_inicio: forcarHoraInicio || null,
        hora_fim: forcarHoraFim || null,
        registro_producao: filledItems.map((r) => ({
          qty: parseInt(r.qty) || 0,
          peso: parseFloat(r.peso.replace(",", ".")) || 0,
        })),
      });

      if (errReg) {
        toast({ title: "Erro ao salvar registro de produção", description: errReg.message, variant: "destructive" });
        setForcando(false);
        return;
      }
    }

    const statusAnterior = ordemParaForcar.status;
    const payload: any = { status: "aguardando_liberacao", hora_inicio: forcarHoraInicio || null, hora_fim: forcarHoraFim || null, motivo_reprovacao: null };
    if (forcarQtdReal.trim()) payload.quantidade_real = parseFloat(forcarQtdReal.replace(",", "."));

    const { error } = await supabase.from("ordens").update(payload as any).eq("id", ordemParaForcar.id);
    if (!error) {
      supabase.from("historico").insert({
        ordem_id: ordemParaForcar.id,
        status_anterior: statusAnterior,
        status_novo: "aguardando_liberacao",
      });
      setOrdens((prev) => prev.map((o) => o.id === ordemParaForcar.id ? { ...o, status: "aguardando_liberacao" } : o));
      toast({ title: "Ordem enviada para aguardando liberação" });
    } else {
      toast({ title: "Erro ao concluir ordem", description: error.message, variant: "destructive" });
    }
    setForcando(false);
    setOrdemParaForcar(null);
    setForcarHoraInicio("");
    setForcarHoraFim("");
    setForcarProdItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
    setForcarQtdReal("");
  };

  const handleEditar = async (id: string, payload: Record<string, unknown>) => {
    // Captura valores antigos antes do update (ordemEditando ainda está no estado)
    const qtdAntiga = ordemEditando?.quantidade;
    const formulaIdAntigo = ordemEditando?.formula_id ?? null;
    const lote = String(ordemEditando?.lote ?? "");

    const { error } = await supabase
      .from("ordens")
      .update(payload as any)
      .eq("id", id);
    if (error) {
      toast({ title: "Erro ao editar ordem", description: error.message, variant: "destructive" });
      return;
    }
    setOrdens((prev) => prev.map((o) => o.id === id ? { ...o, ...payload } : o));
    toast({ title: "Ordem atualizada com sucesso" });

    // Ajusta estoque ZC apenas se a OP já foi concluída
    if (ordemEditando?.status === 'concluido') {
      try {
        const qtdNova = payload.quantidade as number | undefined;
        const formulaIdNovo = "formula_id" in payload ? (payload.formula_id as string | null) : formulaIdAntigo;
        const formulaMudou = formulaIdNovo !== formulaIdAntigo;

        if (qtdAntiga !== undefined && qtdNova !== undefined) {
          if (formulaMudou) {
            // Fórmula trocada: estorna tudo e rebaixa com novos valores
            await estornarEstoqueOP(id);
            if (formulaIdNovo) await baixarEstoqueOP(id, formulaIdNovo, qtdNova, lote);
          } else if (qtdNova !== qtdAntiga && formulaIdAntigo) {
            // Só quantidade mudou: aplica diferença
            await ajustarEstoqueOP(id, formulaIdAntigo, qtdAntiga, qtdNova, lote);
          }
        }
      } catch (err: any) {
        toast({ title: 'Aviso: falha ao atualizar estoque', description: err?.message ?? 'Erro desconhecido', variant: 'destructive' });
      }
    }
  };

  const handleRegistrarDia = async () => {
    if (!ordemParaRegistrar) return;
    const dataRegistro = (regDia || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataRegistro)) {
      toast({ title: "Data inválida", description: "Selecione uma data válida no formato YYYY-MM-DD.", variant: "destructive" });
      return;
    }
    setRegistrando(true);
    const filledItems = regProdItems.filter((r) => r.qty.trim() || r.peso.trim());
    const { error } = await (supabase as any).from("registros_diarios").insert({
      ordem_id: ordemParaRegistrar.id,
      data: dataRegistro,
      hora_inicio: regHoraInicio || null,
      hora_fim: regHoraFim || null,
      registro_producao: filledItems.map((r) => ({
        qty: parseInt(r.qty) || 0,
        peso: parseFloat(r.peso.replace(",", ".")) || 0,
      })),
    });
    if (error) {
      setRegistrando(false);
      toast({ title: "Erro ao registrar dia", description: error.message, variant: "destructive" });
      return;
    }
    const proximaData = proximoDiaUtil(dataRegistro);
    try {
      await avancarOPNaFrenteDoDia(
        ordemParaRegistrar.id,
        ordemParaRegistrar.linha,
        proximaData,
        ordemParaRegistrar.posicao
      );
    } catch (errUpdate: any) {
      setRegistrando(false);
      toast({ title: "Registro salvo, mas erro ao avançar data", description: errUpdate?.message ?? "Erro desconhecido", variant: "destructive" });
      return;
    }
    const proximaPosicao = ordemParaRegistrar.posicao ?? 9_999;
    setOrdens((prev) => prev.map((o) => o.id === ordemParaRegistrar!.id ? { ...o, data_programacao: proximaData, posicao: proximaPosicao } : o));
    setRegistrando(false);
    const dataFmt = format(new Date(dataRegistro + "T12:00:00"), "dd/MM/yyyy");
    toast({ title: `Registro de ${dataFmt} salvo — próxima data: ${format(new Date(proximaData + "T12:00:00"), "dd/MM/yyyy")}` });
    setOrdemParaRegistrar(null);
    setRegDia(todayStr);
    setRegHoraInicio("");
    setRegHoraFim("");
    setRegProdItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
    if (dataRegistro !== data) {
      // Navega para a data salva para confirmar o registro visualmente
      setData(dataRegistro);
    } else {
      fetchOrdens(data, false);
    }
  };

  const handleEditarRegistro = useCallback((ordem: Ordem, registro: any) => {
    setEditRegOrdem(ordem);
    setEditRegRegistro(registro);
    editRegDataOriginal.current = registro.data ?? "";
    setEditRegData(registro.data ?? "");
    setEditRegHoraInicio(registro.hora_inicio ? String(registro.hora_inicio).slice(0, 5) : "");
    setEditRegHoraFim(registro.hora_fim ? String(registro.hora_fim).slice(0, 5) : "");
    const existingItems: any[] = Array.isArray(registro.registro_producao) ? registro.registro_producao : [];
    setEditRegItems(
      existingItems.length > 0
        ? existingItems.map((it: any) => ({ qty: String(it.qty ?? ""), peso: String(it.peso ?? "").replace(".", ",") }))
        : [{ qty: "", peso: "" }, { qty: "", peso: "" }]
    );
  }, []);

  const handleDeletarRegistro = useCallback(async (ordem: Ordem, registro: any) => {
    if (!window.confirm(`Deletar registro de ${registro.data ? format(new Date(registro.data + "T12:00:00"), "dd/MM/yyyy") : "?"}?`)) return;
    const { error } = await (supabase as any).from("registros_diarios").delete().eq("id", registro.id);
    if (error) {
      toast({ title: "Erro ao deletar registro", description: error.message, variant: "destructive" });
      return;
    }
    // Usa ref em vez de capturar registrosDoDia — evita recriar o callback a cada fetch
    const restantes = (registrosDoDiaRef.current[ordem.id] ?? []).filter((r: any) => r.id !== registro.id);
    let qtdReal = 0;
    restantes.forEach((r: any) => {
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      items.forEach((it: any) => { qtdReal += (it.qty || 0) * (it.peso || 0); });
    });
    await (supabase as any).from("ordens").update({ quantidade_real: qtdReal } as any).eq("id", ordem.id);
    setRegistrosDoDia((prev) => ({ ...prev, [ordem.id]: restantes }));
    setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, quantidade_real: qtdReal } : o));
    toast({ title: "Registro deletado" });
    fetchOrdens(dataRef.current, false);
  }, [fetchOrdens]);

  const handleSalvarEditarRegistro = async () => {
    if (!editRegOrdem || !editRegRegistro) return;
    setEditandoRegistro(true);
    const filledItems = editRegItems.filter((r) => r.qty.trim() || r.peso.trim());
    const registroProducao = filledItems.map((r) => ({
      qty: parseInt(r.qty) || 0,
      peso: parseFloat(r.peso.replace(",", ".")) || 0,
    }));
    const { error } = await (supabase as any).from("registros_diarios").update({
      data: editRegData || editRegRegistro.data,
      hora_inicio: editRegHoraInicio || null,
      hora_fim: editRegHoraFim || null,
      registro_producao: registroProducao,
    }).eq("id", editRegRegistro.id);
    if (error) {
      setEditandoRegistro(false);
      toast({ title: "Erro ao salvar registro", description: error.message, variant: "destructive" });
      return;
    }

    // Recalcula quantidade_real somando todos os registros_diarios da ordem
    const { data: todosRegistros } = await (supabase as any)
      .from("registros_diarios")
      .select("registro_producao")
      .eq("ordem_id", editRegOrdem.id);
    let qtdReal = 0;
    (todosRegistros ?? []).forEach((r: any) => {
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      items.forEach((it: any) => { qtdReal += (it.qty || 0) * (it.peso || 0); });
    });
    const novaDataRegistro = editRegData || editRegRegistro.data;
    const dataAnterior = editRegDataOriginal.current;
    const dataAlterada = !!novaDataRegistro && novaDataRegistro !== dataAnterior;

    await (supabase as any).from("ordens").update({ quantidade_real: qtdReal } as any).eq("id", editRegOrdem.id);

    let proximaData: string | null = null;
    if (dataAlterada && editRegOrdem.status !== "concluido") {
      proximaData = proximoDiaUtil(novaDataRegistro);
      await avancarOPNaFrenteDoDia(
        editRegOrdem.id,
        editRegOrdem.linha,
        proximaData,
        editRegOrdem.posicao
      );
    }

    setEditandoRegistro(false);
    setRegistrosDoDia((prev) => {
      const ordemRegs = (prev[editRegOrdem.id] ?? []).map((r: any) =>
        r.id === editRegRegistro.id
          ? { ...r, data: novaDataRegistro, hora_inicio: editRegHoraInicio || null, hora_fim: editRegHoraFim || null, registro_producao: registroProducao }
          : r
      );
      return { ...prev, [editRegOrdem.id]: ordemRegs };
    });
    setOrdens((prev) => prev.map((o) =>
      o.id === editRegOrdem.id
        ? {
            ...o,
            quantidade_real: qtdReal,
            ...(proximaData && o.status !== "concluido"
              ? { data_programacao: proximaData, posicao: editRegOrdem.posicao ?? 9_999 }
              : {}),
          }
        : o
    ));
    toast({ title: "Registro atualizado" });
    setEditRegOrdem(null);
    setEditRegRegistro(null);
  };

  const handleSalvarParada = async () => {
    if (!ordemParaParada || !paradaMotivo || !paradaData || !paradaHoraInicio || !paradaHoraFim) {
      toast({ title: "Preencha todos os campos obrigatórios", variant: "destructive" });
      return;
    }
    setSalvandoParada(true);
    const { error } = await (supabase as any).from("paradas").insert({
      linha: ordemParaParada.linha,
      data: paradaData,
      motivo: paradaMotivo,
      hora_inicio: paradaHoraInicio,
      hora_fim: paradaHoraFim,
    });
    setSalvandoParada(false);
    if (error) {
      toast({ title: "Erro ao salvar parada", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Parada registrada com sucesso" });
    setOrdemParaParada(null);
    setParadaMotivo("");
    setParadaData(todayStr);
    setParadaHoraInicio("");
    setParadaHoraFim("");
  };

  const handleSalvarParadaAvulsa = async () => {
    if (!paradaAvulsaLinha || !paradaAvulsaMotivo || !paradaAvulsaData || !paradaAvulsaHoraInicio || !paradaAvulsaHoraFim) {
      toast({ title: "Preencha todos os campos obrigatórios", variant: "destructive" });
      return;
    }
    setSalvandoParadaAvulsa(true);
    const { error } = await (supabase as any).from("paradas").insert({
      linha: Number(paradaAvulsaLinha),
      data: paradaAvulsaData,
      motivo: paradaAvulsaMotivo,
      hora_inicio: paradaAvulsaHoraInicio,
      hora_fim: paradaAvulsaHoraFim,
    });
    setSalvandoParadaAvulsa(false);
    if (error) {
      toast({ title: "Erro ao salvar parada", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Parada registrada com sucesso" });
    setModalParadaAvulsaAberto(false);
    setParadaAvulsaLinha("1");
    setParadaAvulsaMotivo("");
    setParadaAvulsaData(todayStr);
    setParadaAvulsaHoraInicio("");
    setParadaAvulsaHoraFim("");
  };

  const handleCopiarProgramacao = async () => {
    if (!dataCopiarDestino) return;
    const opsFiltradas = copiarLinha === "todas" ? ordens : ordens.filter((o) => o.linha === Number(copiarLinha));
    const total = opsFiltradas.length;
    if (total === 0) {
      toast({ title: "Nenhuma OP encontrada com o filtro selecionado." });
      return;
    }
    const descLinha = copiarLinha === "todas" ? "todas as linhas" : `Linha ${copiarLinha}`;
    const ok = window.confirm(`Isso vai mover ${total} OP(s) de ${descLinha} da data ${data.split("-").reverse().join("/")} para ${dataCopiarDestino.split("-").reverse().join("/")}. As OPs terão a data alterada, mantendo linha e posição. Confirmar?`);
    if (!ok) return;
    setCopiando(true);
    try {
      const ids = opsFiltradas.map((o) => o.id);
      const { error } = await supabase
        .from("ordens")
        .update({ data_programacao: dataCopiarDestino })
        .in("id", ids);
      if (error) throw error;
      toast({ title: `${total} OP(s) movidas para ${dataCopiarDestino.split("-").reverse().join("/")} com sucesso!` });
      setModalCopiarAberto(false);
      setDataCopiarDestino("");
      setCopiarLinha("todas");
      fetchOrdens(data);
    } catch (err: any) {
      toast({ title: "Erro ao mover programação", description: err.message, variant: "destructive" });
    } finally {
      setCopiando(false);
    }
  };

  const ordensParaLinha = useCallback((l: number) => sortOrdens(ordens.filter((o) => o.linha === l)), [ordens]);

  const prevOrdensPerLinhaRef = useRef<Record<number, Ordem[]>>({});
  const ordensPerLinha = useMemo(() => {
    const map: Record<number, Ordem[]> = {};
    for (let l = 1; l <= 5; l++) {
      const next = sortOrdens(ordens.filter((o) => o.linha === l));
      const prev = prevOrdensPerLinhaRef.current[l];
      // Preserva referência se IDs e statuses iguais — evita re-render das colunas não afetadas
      map[l] = (prev &&
        prev.length === next.length &&
        next.every((o, i) => o.id === prev[i].id && o.status === prev[i].status && o.posicao === prev[i].posicao && o.programacao_confirmada === prev[i].programacao_confirmada && o.tipo_op === prev[i].tipo_op)
      ) ? prev : next;
    }
    prevOrdensPerLinhaRef.current = map;
    return map;
  }, [ordens]);

  const prevRegistrosPorLinhaRef = useRef<Record<number, Record<string, any[]>>>({});
  const registrosPorLinha = useMemo(() => {
    const map: Record<number, Record<string, any[]>> = {};
    for (let l = 1; l <= 5; l++) {
      const prev = prevRegistrosPorLinhaRef.current[l];
      const next: Record<string, any[]> = {};
      for (const op of ordensPerLinha[l] ?? []) {
        const regs = registrosDoDia[op.id];
        if (regs) next[op.id] = regs;
      }
      // Preserva referência se nenhum registro desta linha mudou — evita re-render das colunas não afetadas
      const nextKeys = Object.keys(next);
      map[l] = (
        prev &&
        nextKeys.length === Object.keys(prev).length &&
        nextKeys.every((k) => next[k] === prev[k])
      ) ? prev : next;
    }
    prevRegistrosPorLinhaRef.current = map;
    return map;
  }, [registrosDoDia, ordensPerLinha]);

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeId = active.id as string;
    const overId = over.id as string;

    const activeOrdem = ordens.find((o) => o.id === activeId);
    if (!activeOrdem) return;

    // Determine target linha — over can be a column droppable ("linha-N") or a card id
    let targetLinha: number;
    if (overId.startsWith("linha-")) {
      targetLinha = parseInt(overId.replace("linha-", ""), 10);
    } else {
      const overOrdem = ordens.find((o) => o.id === overId);
      if (!overOrdem) return;
      targetLinha = overOrdem.linha;
    }

    if (activeOrdem.linha !== targetLinha) {
      if (["aguardando_liberacao", "concluido"].includes(activeOrdem.status)) {
        toast({ title: "Não é possível mover esta OP pois já foi produzida.", variant: "destructive" });
        return;
      }
      // Cross-column drop → move to target linha
      await handleMoverLinha(activeId, targetLinha);
    } else {
      // Same column → reorder
      if (activeId === overId) return;
      const colOrdens = ordensParaLinha(activeOrdem.linha);
      const oldIndex = colOrdens.findIndex((o) => o.id === activeId);
      const newIndex = colOrdens.findIndex((o) => o.id === overId);
      if (oldIndex !== -1 && newIndex !== -1) {
        await handleReorder(activeOrdem.linha, arrayMove(colOrdens, oldIndex, newIndex));
      }
    }
  };

  return (
    <div className="flex flex-col h-[calc(100svh-72px)] sm:h-[calc(100svh-96px)] relative z-0">

      {/* ── Cabeçalho fixo — não rola ─────────────────────────────── */}
      <div className="shrink-0 space-y-2 pb-2">
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-sm font-medium text-muted-foreground">Data:</label>
        <input
          type="date"
          value={data}
          onChange={(e) => setData(e.target.value)}
          className="rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <span className="text-sm text-muted-foreground capitalize">
          {format(new Date(data + "T12:00:00"), "EEEE", { locale: ptBR })}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 ml-2"
          onClick={() => { setDataCopiarDestino(""); setModalCopiarAberto(true); }}
        >
          <CalendarDays className="h-3.5 w-3.5" />
          Copiar para Outro Dia
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 text-amber-700 border-amber-300 hover:bg-amber-50 dark:text-amber-400 dark:border-amber-700 dark:hover:bg-amber-950"
          onClick={() => { setParadaAvulsaData(data); setModalParadaAvulsaAberto(true); }}
        >
          <PauseCircle className="h-3.5 w-3.5" />
          Adicionar Parada
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={loading}
          className="gap-1.5 ml-auto"
          title="Atualizar dados"
          onClick={() => fetchOrdens(data)}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Atualizar</span>
        </Button>
      </div>

      {/* Modal Copiar Programação */}
      <Dialog open={modalCopiarAberto} onOpenChange={(open) => { if (!open) { setModalCopiarAberto(false); setDataCopiarDestino(""); setCopiarLinha("todas"); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Copiar Programação para Outro Dia</DialogTitle>
            <DialogDescription>
              Selecione a linha e a data de destino. As OPs serão copiadas mantendo linha e posição originais.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Linha</label>
              <Select value={copiarLinha} onValueChange={setCopiarLinha}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione a linha" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as linhas</SelectItem>
                  {[1, 2, 3, 4, 5].map((l) => (
                    <SelectItem key={l} value={String(l)}>Linha {l}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Data de destino</label>
              <input
                type="date"
                value={dataCopiarDestino}
                onChange={(e) => setDataCopiarDestino(e.target.value)}
                min={data}
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalCopiarAberto(false)} disabled={copiando}>Cancelar</Button>
            <Button onClick={handleCopiarProgramacao} disabled={!dataCopiarDestino || copiando}>
              {copiando ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" />Movendo...</> : "Mover"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Painel de Notas */}
      <div className="flex items-start gap-2">
        <Button
          size="sm"
          variant="outline"
          className="shrink-0 gap-1.5"
          onClick={() => setModalNotaAberto(true)}
        >
          <Plus className="h-3.5 w-3.5" />
          Nova Nota
        </Button>
        {notasVisiveis.length > 0 && (
          <div className="flex items-start gap-2 overflow-x-auto pb-1 flex-1">
            {notasVisiveis.map((nota) => (
              <div
                key={nota.id}
                className={`relative shrink-0 rounded border p-2 w-44 text-xs shadow-sm ${COR_CLASSES[nota.cor] ?? COR_CLASSES.amarelo}`}
              >
                <button
                  onClick={() => handleDeletarNota(nota.id)}
                  className="absolute top-1 right-1 rounded-full p-0.5 hover:bg-black/10 text-gray-500 hover:text-gray-800"
                >
                  <X className="h-3 w-3" />
                </button>
                <p className="pr-4 break-words whitespace-pre-wrap leading-relaxed">{nota.texto}</p>
                {nota.data && (
                  <p className="mt-1 text-[10px] text-gray-500">{nota.data.split("-").reverse().join("/")}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      </div>{/* fim shrink-0 cabeçalho fixo */}

      {/* Modal Nova Nota */}
      <Dialog open={modalNotaAberto} onOpenChange={(open) => { if (!open) { setModalNotaAberto(false); setNotaTexto(""); setNotaCor("amarelo"); setNotaData(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nova Nota</DialogTitle>
            <DialogDescription>Adicione um lembrete ao painel de programação.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Texto</label>
              <textarea
                value={notaTexto}
                onChange={(e) => setNotaTexto(e.target.value)}
                rows={3}
                placeholder="Escreva sua nota..."
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Cor</label>
              <div className="flex gap-2">
                {(["amarelo", "azul", "verde", "rosa"] as const).map((c) => (
                  <button
                    key={c}
                    onClick={() => setNotaCor(c)}
                    className={`flex-1 rounded border py-1.5 text-xs font-medium transition-all ${COR_CLASSES[c]} ${notaCor === c ? "ring-2 ring-offset-1 ring-gray-500 scale-105" : "opacity-70 hover:opacity-100"}`}
                  >
                    {COR_LABELS[c]}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Data (opcional)</label>
              <input
                type="date"
                value={notaData}
                onChange={(e) => setNotaData(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <p className="text-xs text-muted-foreground">Sem data: aparece sempre. Com data: só aparece nesse dia.</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setModalNotaAberto(false)} disabled={salvandoNota}>Cancelar</Button>
            <Button onClick={handleSalvarNota} disabled={salvandoNota || !notaTexto.trim()} className="bg-amber-500 hover:bg-amber-600 text-white">
              {salvandoNota && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Plus className="mr-1.5 h-4 w-4" />
              Salvar Nota
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Área de scroll das colunas ───────────────────────────── */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : (
        <>
          {/* Seletor de linha — mobile apenas */}
          {isMobile && (
            <div className="shrink-0 flex gap-1 overflow-x-auto pb-1">
              {[1, 2, 3, 4, 5].map((l) => (
                <button
                  key={l}
                  onClick={() => setLinhaAtivaMobile(l)}
                  className={`shrink-0 flex items-center justify-between gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold min-h-[44px] border transition-colors ${
                    linhaAtivaMobile === l
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:bg-muted"
                  }`}
                >
                  <span>L{l}</span>
                  <span className={`text-xs font-normal ${linhaAtivaMobile === l ? "text-primary-foreground/70" : "text-muted-foreground/60"}`}>
                    {ordensPerLinha[l]?.length ?? 0}
                  </span>
                </button>
              ))}
            </div>
          )}
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
            <div className={isMobile ? "flex-1 min-h-0" : "flex-1 min-h-0 flex gap-2 overflow-x-auto pb-2"}>
              {[1, 2, 3, 4, 5].map((l) => {
                if (isMobile && l !== linhaAtivaMobile) return null;
                return (
                  <LinhaColumn
                    key={l}
                    linha={l}
                    ordens={ordensPerLinha[l]}
                    registrosDoDia={registrosPorLinha[l]}
                    dataSelecionada={data}
                    onReprogramarClick={handleReprogramarClick}
                    onDblClick={setOrdemFormula}
                    onEditar={setOrdemEditando}
                    onExcluir={setOrdemParaExcluir}
                    onVoltarFila={setOrdemParaVoltar}
                    onVoltarParaPesagem={abrirVoltarParaPesagem}
                    onEnviarParaMistura={setConfirmEnviarMistura}
                    onForcarConclusao={setOrdemParaForcar}
                    onRegistrarDia={handleRegistrarDiaClick}
                    onVerDetalhes={setOrdemDetalhe}
                    onLab={setOrdemLab}
                    onToggleConfirmado={handleToggleConfirmado}
                    onEditarRegistro={handleEditarRegistro}
                    onDeletarRegistro={handleDeletarRegistro}
                    onEditarEmissao={handleEditarEmissaoClick}
                    onAddParada={setOrdemParaParada}
                    onToggleDestino={handleToggleDestino}
                    onEtiquetasAntecipadas={(ordem) => {
                      setConfirmEtiquetasAntecipadas(ordem);
                      setEtiqPeso('25');
                      setEtiqQtdManual(false);
                      setEtiqQtd(String(Math.floor(ordem.quantidade / 25)));
                      setEtiqValidade('');
                      setEtiqDataProd(ordem.data_programacao);
                    }}
                    isMobile={isMobile}
                  />
                );
              })}
            </div>
          </DndContext>
        </>
      )}
      </div>{/* fim flex-1 min-h-0 área de colunas */}

      <Dialog
        open={!!ordemParaReprogramar}
        onOpenChange={(open) => { if (!open) { setOrdemParaReprogramar(null); setNovaDataReprogramar(""); } }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reprogramar OP</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemParaReprogramar?.produto}</span>
              <br />
              Selecione a nova data de programação.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 space-y-1.5">
            <label className="text-sm font-medium">Nova data</label>
            <input
              type="date"
              value={novaDataReprogramar}
              onChange={(e) => setNovaDataReprogramar(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOrdemParaReprogramar(null)} disabled={salvandoReprogramar}>
              Cancelar
            </Button>
            <Button
              disabled={!novaDataReprogramar || salvandoReprogramar}
              onClick={async () => {
                if (!ordemParaReprogramar) return;
                setSalvandoReprogramar(true);
                await handleReprogramar(ordemParaReprogramar.id, novaDataReprogramar);
                setSalvandoReprogramar(false);
                setOrdemParaReprogramar(null);
                setNovaDataReprogramar("");
              }}
            >
              {salvandoReprogramar && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!ordemEditandoEmissao}
        onOpenChange={(open) => { if (!open) { setOrdemEditandoEmissao(null); setNovaDataEmissao(""); } }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Editar Data de Emissão</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemEditandoEmissao?.produto}</span>
              <br />
              Altere a data em que a OP foi emitida.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 space-y-1.5">
            <label className="text-sm font-medium">Data de emissão</label>
            <input
              type="date"
              value={novaDataEmissao}
              onChange={(e) => setNovaDataEmissao(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOrdemEditandoEmissao(null)} disabled={salvandoEmissao}>
              Cancelar
            </Button>
            <Button disabled={salvandoEmissao} onClick={handleSalvarEmissao}>
              {salvandoEmissao && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FormulaDialog ordem={ordemFormula} onClose={() => setOrdemFormula(null)} onMoverLinha={handleMoverLinha} />
      <DetalheOrdemDialog ordem={ordemDetalhe} onClose={() => setOrdemDetalhe(null)} />
      <EditarOrdemDialog
        ordem={ordemEditando ? {
          id: ordemEditando.id,
          produto: ordemEditando.produto,
          lote: ordemEditando.lote,
          quantidade: ordemEditando.quantidade,
          status: ordemEditando.status,
          linha: ordemEditando.linha,
          balanca: ordemEditando.balanca,
          formula_id: ordemEditando.formula_id,
          tamanho_batelada: ordemEditando.tamanho_batelada,
          obs: ordemEditando.obs,
          marca: ordemEditando.marca,
          requer_mistura: ordemEditando.requer_mistura,
          data_programacao: ordemEditando.data_programacao,
          data_emissao: ordemEditando.data_emissao,
          tipo_op: ordemEditando.tipo_op,
        } : null}
        onClose={() => setOrdemEditando(null)}
        onSalvar={handleEditar}
      />
      {ordemLab && (
        <LabObsDialog
          ordem={ordemLab}
          onClose={() => setOrdemLab(null)}
          onSalvo={(id, obs) =>
            setOrdens((prev) => prev.map((o) => o.id === id ? { ...o, obs_laboratorio: obs } : o))
          }
        />
      )}

      <Dialog
        open={!!ordemParaForcar}
        onOpenChange={(open) => {
          if (!open) {
            setOrdemParaForcar(null);
            setForcarHoraInicio("");
            setForcarHoraFim("");
            setForcarProdItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
            setForcarQtdReal("");
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Forçar Conclusão</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemParaForcar?.produto}</span>
              <br />
              Registre os dados de produção para concluir esta OP manualmente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={forcarHoraInicio}
                  onChange={(e) => setForcarHoraInicio(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={forcarHoraFim}
                  onChange={(e) => setForcarHoraFim(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Registro de Produção</label>
              {forcarProdItems.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={row.qty}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "");
                      setForcarProdItems((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r));
                    }}
                    placeholder="0"
                    className="w-14 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="text-sm font-semibold text-muted-foreground shrink-0">×</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.peso}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9,]/g, "");
                      setForcarProdItems((prev) => prev.map((r, j) => j === i ? { ...r, peso: val } : r));
                    }}
                    placeholder="0,000 kg"
                    className="w-32 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Quantidade Real (kg)</label>
              <input
                type="text"
                inputMode="decimal"
                value={forcarQtdReal}
                onChange={(e) => setForcarQtdReal(e.target.value.replace(/[^0-9,]/g, ""))}
                placeholder="Opcional"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOrdemParaForcar(null)} disabled={forcando}>
              Cancelar
            </Button>
            <Button onClick={handleForcarConclusao} disabled={forcando} className="bg-green-600 hover:bg-green-700 text-white">
              {forcando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
              Enviar para Liberação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!ordemParaVoltarPesagem} onOpenChange={(open) => { if (!open) { setOrdemParaVoltarPesagem(null); setVoltarPesagemDados(null); setVoltarPesagemBatelada(''); setVoltarPesagemItens([]); setVoltarPesagemFormulaBase([]); setVoltarPesagemTipo('mesma'); setVoltarPesagemObsExtra([{ qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }]); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Voltar para pesagem</DialogTitle>
            <p className="text-sm text-muted-foreground truncate">{ordemParaVoltarPesagem?.produto}</p>
          </DialogHeader>

          {voltarPesagemCarregando && (
            <div className="flex justify-center py-4">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}

          {!voltarPesagemCarregando && voltarPesagemDados && (() => {
            const { jaProduzidoKg, faltaKg } = voltarPesagemDados;
            const cresceu = jaProduzidoKg > 0 && faltaKg > 0;
            const bat = parseFloat(voltarPesagemBatelada.replace(',', '.'));
            const batValida = !isNaN(bat) && bat > 0;
            const nBat = batValida && cresceu ? Math.round(faltaKg / bat) : 0;
            const naoDivide = batValida && cresceu && Math.abs((nBat * bat) - faltaKg) > 0.01;
            const somaItens = voltarPesagemItens.reduce((s, i) => s + (i.quantidade_kg || 0), 0);
            const updateItem = (idx: number, val: string) => {
              const num = parseFloat(val);
              setVoltarPesagemItens((prev) => prev.map((it, i) => i === idx ? { ...it, quantidade_kg: isNaN(num) ? 0 : num } : it));
            };

            if (!cresceu) {
              return (
                <p className="text-sm text-muted-foreground">A pesagem anterior será desfeita. O operador terá que pesar a OP inteira novamente. O estoque não será alterado.</p>
              );
            }

            return (
              <div className="space-y-4">
                {/* Toggle Mesma carga / Carga extra */}
                <div className="flex gap-2">
                  {(['mesma', 'extra'] as const).map((tipo) => (
                    <button
                      key={tipo}
                      type="button"
                      onClick={() => setVoltarPesagemTipo(tipo)}
                      className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                        voltarPesagemTipo === tipo
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-input hover:bg-muted'
                      }`}
                    >
                      {tipo === 'mesma' ? 'Mesma carga' : 'Carga extra'}
                    </button>
                  ))}
                </div>

                {/* Resumo */}
                <div className="rounded-lg bg-muted/50 border px-4 py-3 space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total da OP</span>
                    <span className="font-semibold tabular-nums">{formatKg(ordemParaVoltarPesagem!.quantidade)} kg</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Já pesado</span>
                    <span className="font-semibold tabular-nums text-green-600 dark:text-green-400">{formatKg(jaProduzidoKg)} kg</span>
                  </div>
                  <div className="flex justify-between border-t pt-1 mt-1">
                    <span className="font-medium">Falta pesar</span>
                    <span className="font-bold tabular-nums text-primary">{formatKg(faltaKg)} kg</span>
                  </div>
                </div>

                {voltarPesagemTipo === 'extra' && (
                  <>
                    {/* Batelada */}
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">Batelada (kg)</label>
                      <input
                        type="number"
                        min={0.001}
                        step="any"
                        value={voltarPesagemBatelada}
                        onChange={(e) => {
                          const val = e.target.value;
                          setVoltarPesagemBatelada(val);
                          const b = parseFloat(val.replace(',', '.'));
                          if (!isNaN(b) && b > 0 && voltarPesagemFormulaBase.length > 0) {
                            setVoltarPesagemItens(
                              voltarPesagemFormulaBase.map((row) => ({
                                sequencia: row.sequencia,
                                materia_prima: row.materia_prima,
                                quantidade_kg: parseFloat(((row.percentual / 100) * b).toFixed(3)),
                              }))
                            );
                          }
                        }}
                        placeholder="kg por batelada"
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                        autoFocus
                      />
                      {batValida && (
                        <p className={`text-xs font-medium ${naoDivide ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                          = {nBat} batelada{nBat !== 1 ? 's' : ''} de {formatKg(bat)} kg
                          {naoDivide && ' — não fecha certinho'}
                        </p>
                      )}
                    </div>

                    {/* Tabela de fórmula editável */}
                    {voltarPesagemItens.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium">Matéria-prima por batelada</label>
                        <div className="rounded-md border overflow-hidden">
                          <table className="w-full text-sm">
                            <thead className="bg-muted text-muted-foreground text-xs">
                              <tr>
                                <th className="text-left px-2 py-1.5">Seq</th>
                                <th className="text-left px-2 py-1.5">Matéria-Prima</th>
                                <th className="text-right px-2 py-1.5">Qtd (kg)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {voltarPesagemItens.map((item, idx) => (
                                <tr key={idx} className="border-t">
                                  <td className="px-2 py-1.5 text-muted-foreground">{item.sequencia ?? '-'}</td>
                                  <td className="px-2 py-1.5 font-medium">{item.materia_prima}</td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      step="0.001"
                                      value={item.quantidade_kg}
                                      onChange={(e) => updateItem(idx, e.target.value)}
                                      className="w-24 rounded border border-input bg-background px-2 py-1 text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring ml-auto block"
                                    />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="border-t">
                                <td colSpan={2} className="px-2 py-1.5 text-xs text-muted-foreground/60 text-right">total fórmula</td>
                                <td className="px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">
                                  {formatKg(somaItens)} kg
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Adições para Mistura — carga extra */}
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Adições para Mistura (carga extra)</label>
                      <div className="space-y-1.5">
                        {voltarPesagemObsExtra.map((row, i) => (
                          <div key={i} className="flex gap-2 items-center">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={row.qty}
                              onChange={(e) => {
                                const val = e.target.value.replace(/[^0-9]/g, '');
                                setVoltarPesagemObsExtra((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r));
                              }}
                              placeholder="0"
                              className="w-14 rounded-md border border-input bg-background px-3 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                            <span className="text-sm font-semibold text-muted-foreground shrink-0">x</span>
                            <input
                              type="text"
                              value={row.mp}
                              onChange={(e) =>
                                setVoltarPesagemObsExtra((prev) => prev.map((r, j) => j === i ? { ...r, mp: e.target.value.toUpperCase() } : r))
                              }
                              placeholder="Matéria-Prima"
                              className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setOrdemParaVoltarPesagem(null); setVoltarPesagemDados(null); setVoltarPesagemBatelada(''); setVoltarPesagemItens([]); setVoltarPesagemFormulaBase([]); setVoltarPesagemTipo('mesma'); setVoltarPesagemObsExtra([{ qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }]); }} disabled={voltandoPesagem}>
              Cancelar
            </Button>
            <Button
              onClick={handleVoltarParaPesagem}
              disabled={voltandoPesagem || voltarPesagemCarregando || (
                voltarPesagemTipo === 'extra' &&
                !!(voltarPesagemDados && voltarPesagemDados.jaProduzidoKg > 0 && voltarPesagemDados.faltaKg > 0) &&
                (() => { const b = parseFloat(voltarPesagemBatelada.replace(',', '.')); return isNaN(b) || b <= 0; })()
              )}
            >
              {voltandoPesagem && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirmEnviarMistura} onOpenChange={(open) => !open && setConfirmEnviarMistura(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shuffle className="h-4 w-4 text-teal-600" />
              Enviar para mistura?
            </DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{confirmEnviarMistura?.produto}</span>
              {" · "}Lote {confirmEnviarMistura?.lote}
              <br />
              Esta OP passa a ter mistura. Confirma?
              {confirmEnviarMistura?.status === "aguardando_linha" && (
                <span className="block mt-1 text-xs text-amber-600">
                  O status mudará de <strong>Aguardando Linha</strong> para <strong>Aguardando Mistura</strong>.
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmEnviarMistura(null)} disabled={enviandoMistura}>
              Cancelar
            </Button>
            <Button onClick={handleEnviarParaMistura} disabled={enviandoMistura}>
              {enviandoMistura && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!ordemParaVoltar} onOpenChange={(open) => !open && setOrdemParaVoltar(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Voltar para a fila?</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemParaVoltar?.produto}</span>
              <br />
              O status voltará de <strong>Em Linha</strong> para <strong>Aguardando Linha</strong>.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOrdemParaVoltar(null)} disabled={voltando}>
              Cancelar
            </Button>
            <Button onClick={handleVoltarFila} disabled={voltando}>
              {voltando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!ordemParaExcluir} onOpenChange={(open) => !open && setOrdemParaExcluir(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>O que deseja excluir?</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemParaExcluir?.produto}</span>
              {ordemParaExcluir?.lote && <span className="text-muted-foreground"> — Lote {ordemParaExcluir.lote}</span>}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 px-1 pb-2">
            <Button
              variant="outline"
              className="justify-start border-orange-300 text-orange-700 hover:bg-orange-50"
              onClick={handleExcluirDia}
              disabled={excluindo}
            >
              {excluindo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Excluir só o registro de {format(new Date(data + "T12:00:00"), "dd/MM", { locale: ptBR })}
            </Button>
            <Button
              variant="destructive"
              className="justify-start"
              onClick={handleExcluirOP}
              disabled={excluindo}
            >
              {excluindo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Excluir a OP inteira (todo o histórico)
            </Button>
            <Button variant="ghost" onClick={() => setOrdemParaExcluir(null)} disabled={excluindo} className="mt-1">
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editRegOrdem}
        onOpenChange={(open) => {
          if (!open) { setEditRegOrdem(null); setEditRegRegistro(null); }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Editar Registro do Dia</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{editRegOrdem?.produto}</span>
              {editRegRegistro?.data && (
                <span className="text-muted-foreground"> — {format(new Date(editRegRegistro.data + "T12:00:00"), "dd/MM/yyyy")}</span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Data</label>
              <input
                type="date"
                value={editRegData}
                onChange={(e) => setEditRegData(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={editRegHoraInicio}
                  onChange={(e) => setEditRegHoraInicio(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={editRegHoraFim}
                  onChange={(e) => setEditRegHoraFim(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Registro de Produção</label>
              {editRegItems.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={row.qty}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "");
                      setEditRegItems((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r));
                    }}
                    placeholder="0"
                    className="w-14 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="text-sm font-semibold text-muted-foreground shrink-0">×</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.peso}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9,]/g, "");
                      setEditRegItems((prev) => prev.map((r, j) => j === i ? { ...r, peso: val } : r));
                    }}
                    placeholder="0,000 kg"
                    className="w-32 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {editRegItems.length > 1 && (
                    <button
                      onClick={() => setEditRegItems((prev) => prev.filter((_, j) => j !== i))}
                      className="text-muted-foreground/50 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <button
                onClick={() => setEditRegItems((prev) => [...prev, { qty: "", peso: "" }])}
                className="text-xs text-blue-600 hover:underline mt-1"
              >
                + Adicionar linha
              </button>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditRegOrdem(null)} disabled={editandoRegistro}>
              Cancelar
            </Button>
            <Button onClick={handleSalvarEditarRegistro} disabled={editandoRegistro} className="bg-blue-600 hover:bg-blue-700 text-white">
              {editandoRegistro && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <CalendarCheck2 className="mr-1.5 h-4 w-4" />
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!ordemParaParada}
        onOpenChange={(open) => {
          if (!open) {
            setOrdemParaParada(null);
            setParadaMotivo("");
            setParadaData(todayStr);
            setParadaHoraInicio("");
            setParadaHoraFim("");
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Registrar Parada</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemParaParada?.produto}</span>
              <br />
              Linha {ordemParaParada?.linha} — registre a parada de produção.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Motivo</label>
              <Select value={paradaMotivo} onValueChange={setParadaMotivo}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione o motivo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manutencao">Manutenção</SelectItem>
                  <SelectItem value="sem_material">Sem Material</SelectItem>
                  <SelectItem value="problema_processo">Problema de Processo</SelectItem>
                  <SelectItem value="falta_energia">Falta de Energia</SelectItem>
                  <SelectItem value="reuniao">Reunião</SelectItem>
                  <SelectItem value="outros">Outros</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Data</label>
              <input
                type="date"
                value={paradaData}
                onChange={(e) => setParadaData(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={paradaHoraInicio}
                  onChange={(e) => setParadaHoraInicio(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={paradaHoraFim}
                  onChange={(e) => setParadaHoraFim(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOrdemParaParada(null)} disabled={salvandoParada}>
              Cancelar
            </Button>
            <Button
              onClick={handleSalvarParada}
              disabled={salvandoParada || !paradaMotivo || !paradaData || !paradaHoraInicio || !paradaHoraFim}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {salvandoParada && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <PauseCircle className="mr-1.5 h-4 w-4" />
              Salvar Parada
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Adicionar Parada Avulsa (Gestor) */}
      <Dialog
        open={modalParadaAvulsaAberto}
        onOpenChange={(open) => {
          if (!open) {
            setModalParadaAvulsaAberto(false);
            setParadaAvulsaLinha("1");
            setParadaAvulsaMotivo("");
            setParadaAvulsaData(todayStr);
            setParadaAvulsaHoraInicio("");
            setParadaAvulsaHoraFim("");
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Adicionar Parada</DialogTitle>
            <DialogDescription>
              Registre uma parada em qualquer linha e data.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Linha</label>
                <Select value={paradaAvulsaLinha} onValueChange={setParadaAvulsaLinha}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Linha" />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4, 5].map((l) => (
                      <SelectItem key={l} value={String(l)}>Linha {l}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Data</label>
                <input
                  type="date"
                  value={paradaAvulsaData}
                  onChange={(e) => setParadaAvulsaData(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Motivo</label>
              <Select value={paradaAvulsaMotivo} onValueChange={setParadaAvulsaMotivo}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione o motivo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manutencao">Manutenção</SelectItem>
                  <SelectItem value="sem_material">Sem Material</SelectItem>
                  <SelectItem value="problema_processo">Problema de Processo</SelectItem>
                  <SelectItem value="falta_energia">Falta de Energia</SelectItem>
                  <SelectItem value="reuniao">Reunião</SelectItem>
                  <SelectItem value="outros">Outros</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={paradaAvulsaHoraInicio}
                  onChange={(e) => setParadaAvulsaHoraInicio(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={paradaAvulsaHoraFim}
                  onChange={(e) => setParadaAvulsaHoraFim(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setModalParadaAvulsaAberto(false)} disabled={salvandoParadaAvulsa}>
              Cancelar
            </Button>
            <Button
              onClick={handleSalvarParadaAvulsa}
              disabled={salvandoParadaAvulsa || !paradaAvulsaMotivo || !paradaAvulsaData || !paradaAvulsaHoraInicio || !paradaAvulsaHoraFim}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {salvandoParadaAvulsa && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <PauseCircle className="mr-1.5 h-4 w-4" />
              Salvar Parada
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!ordemParaRegistrar}
        onOpenChange={(open) => {
          if (!open) {
            setOrdemParaRegistrar(null);
            setRegDia(todayStr);
            setRegHoraInicio("");
            setRegHoraFim("");
            setRegProdItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Registrar Dia</DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{ordemParaRegistrar?.produto}</span>
              <br />
              Insira o registro de produção para o dia.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Data</label>
              <input
                type="date"
                value={regDia}
                onChange={(e) => setRegDia(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={regHoraInicio}
                  onChange={(e) => setRegHoraInicio(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={regHoraFim}
                  onChange={(e) => setRegHoraFim(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Registro de Produção</label>
              {regProdItems.map((row, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={row.qty}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "");
                      setRegProdItems((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r));
                    }}
                    placeholder="0"
                    className="w-14 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="text-sm font-semibold text-muted-foreground shrink-0">×</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.peso}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9,]/g, "");
                      setRegProdItems((prev) => prev.map((r, j) => j === i ? { ...r, peso: val } : r));
                    }}
                    placeholder="0,000 kg"
                    className="w-32 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              ))}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOrdemParaRegistrar(null)} disabled={registrando}>
              Cancelar
            </Button>
            <Button onClick={handleRegistrarDia} disabled={registrando || !regDia} className="bg-blue-600 hover:bg-blue-700 text-white">
              {registrando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <CalendarCheck2 className="mr-1.5 h-4 w-4" />
              Salvar Registro
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: Etiquetas Antecipadas ── */}
      <Dialog
        open={!!confirmEtiquetasAntecipadas}
        onOpenChange={(open) => { if (!open) setConfirmEtiquetasAntecipadas(null); }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-orange-500" />
              Etiquetas antecipadas
            </DialogTitle>
            <DialogDescription>
              <span className="font-medium text-foreground">{confirmEtiquetasAntecipadas?.produto}</span>
              {' — '}Lote {confirmEtiquetasAntecipadas?.lote}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 space-y-3">
            {(() => {
              const pesoNum = parseFloat(etiqPeso.replace(',', '.'));
              const pesoValido = !isNaN(pesoNum) && pesoNum > 0;
              const pesoFmt = pesoValido ? pesoNum.toFixed(3).replace('.', ',') : '—';
              return (
                <>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Peso por etiqueta (kg)</label>
                    <input
                      type="text"
                      value={etiqPeso}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEtiqPeso(val);
                        const n = parseFloat(val.replace(',', '.'));
                        if (!isNaN(n) && n > 0 && !etiqQtdManual && confirmEtiquetasAntecipadas) {
                          setEtiqQtd(String(Math.floor(confirmEtiquetasAntecipadas.quantidade / n)));
                        }
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    {!pesoValido && etiqPeso !== '' && (
                      <p className="text-xs text-destructive">Peso deve ser maior que zero.</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Quantidade de etiquetas</label>
                    <input
                      type="number"
                      min={1}
                      value={etiqQtd}
                      onChange={(e) => { setEtiqQtd(e.target.value); setEtiqQtdManual(true); }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Data de fabricação</label>
                    <input
                      type="date"
                      value={etiqDataProd}
                      onChange={(e) => setEtiqDataProd(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  {getClasse(confirmEtiquetasAntecipadas?.produto) === 'ADT' && (
                    <div className="space-y-1">
                      <label className="text-sm font-medium">Data de validade <span className="text-destructive">*</span></label>
                      <input
                        type="date"
                        value={etiqValidade}
                        min={etiqDataProd || undefined}
                        onChange={(e) => setEtiqValidade(e.target.value)}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <p className="text-xs text-muted-foreground">Produto ADT — informe a data de validade a imprimir na etiqueta.</p>
                    </div>
                  )}
                  {etiqQtd && Number(etiqQtd) > 0 && pesoValido && (
                    <p className="text-sm text-muted-foreground rounded-md bg-muted px-3 py-2">
                      Serão impressas <span className="font-semibold text-foreground">{etiqQtd}</span> etiqueta{Number(etiqQtd) !== 1 ? 's' : ''} de <span className="font-semibold text-foreground">{pesoFmt} kg</span>.
                    </p>
                  )}
                </>
              );
            })()}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmEtiquetasAntecipadas(null)}>
              Cancelar
            </Button>
            <Button
              disabled={(() => {
                const pesoNum = parseFloat(etiqPeso.replace(',', '.'));
                const isAdt = getClasse(confirmEtiquetasAntecipadas?.produto) === 'ADT';
                const validadeOk = !isAdt || (!!etiqValidade && (!etiqDataProd || etiqValidade >= etiqDataProd));
                return !etiqQtd || Number(etiqQtd) <= 0 || !etiqDataProd || isNaN(pesoNum) || pesoNum <= 0 || !validadeOk;
              })()}
              onClick={async () => {
                if (!confirmEtiquetasAntecipadas) return;
                const pesoNum = parseFloat(etiqPeso.replace(',', '.'));
                const [y, m, d] = etiqDataProd.split('-');
                const dataProdFmt = `${d}/${m}/${y}`;
                const isAdt = getClasse(confirmEtiquetasAntecipadas.produto) === 'ADT';
                const validadeFmt = isAdt && etiqValidade
                  ? (() => { const [vy, vm, vd] = etiqValidade.split('-'); return `${vd}/${vm}/${vy}`; })()
                  : undefined;
                setConfirmEtiquetasAntecipadas(null);
                const { imprimirEtiquetasProducao } = await import('@/lib/printEtiqueta');
                await imprimirEtiquetasProducao(
                  {
                    produto: confirmEtiquetasAntecipadas.produto,
                    marca: confirmEtiquetasAntecipadas.marca,
                    lote: confirmEtiquetasAntecipadas.lote,
                    dataProd: dataProdFmt,
                    validade: validadeFmt,
                  },
                  [{ qty: Number(etiqQtd), peso: pesoNum }],
                );
              }}
            >
              <Tag className="h-4 w-4 mr-1.5" />
              Imprimir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
