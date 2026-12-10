import { useEffect, useState, useCallback, useMemo, memo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useOrdensRealtimeSubscription } from "@/hooks/useOrdensRealtime";
import { parseObsItems, formatObsLine } from "@/lib/obsUtils";
import { formatKg, sortOrdens, formatDataHora, LINHAS_COM_SEPARACAO, QTD_MINIMA_SEPARACAO_KG } from "@/lib/utils";
import { MarcaBadge } from "@/components/MarcaBadge";
import { useFormula } from "@/hooks/useFormula";
import { StatusBadge } from "@/components/StatusBadge";
import { CheckCircle2, Loader2, FlaskConical, Layers, Play, Printer, Droplet, Pencil, Truck, Undo2, ChevronDown, Eye, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";

interface FormulaRow {
  sequencia: number | null;
  materia_prima: string;
  unidade?: string | null;
  quantidade_kg: number;
}

interface OleoRecord {
  formula_id: string;
  oleo_litros: number;
  base_kg: number;
  atualizado_em: string;
  atualizado_por: string;
}

function fmtL(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function calcOleoOP(oleo_litros: number, base_kg: number, quantidade: number): string {
  if (!base_kg) return '—';
  return fmtL((oleo_litros * quantidade) / base_kg);
}

const SepararDialog = memo(function SepararDialog({
  ordem,
  oleoRec,
  onConcluir,
  onFechar,
}: {
  ordem: any | null;
  oleoRec: { oleo_litros: number; base_kg: number } | null;
  onConcluir: (ordem: any) => Promise<void>;
  onFechar: () => void;
}) {
  const [checados, setChecados] = useState<Set<number>>(new Set());
  const [salvando, setSalvando] = useState(false);

  useEffect(() => { setChecados(new Set()); }, [ordem?.id]);

  // Nº de bateladas exato (sem arredondar) para detectar batelada incompleta
  const nBateladas = useMemo(() => {
    if (!ordem?.tamanho_batelada || ordem.tamanho_batelada <= 0) return null;
    return ordem.quantidade / ordem.tamanho_batelada;
  }, [ordem?.quantidade, ordem?.tamanho_batelada]);

  const bateladaIncompleta = nBateladas !== null && !Number.isInteger(nBateladas);

  // Formata nº de bateladas: inteiro sem decimal, fracionário com 1 casa
  const fmtBat = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // Formata quantidade total (qty × nBat): inteiro sem decimal, fracionário com 1 casa
  const fmtQtyTotal = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const obsItems = useMemo(() => parseObsItems(ordem?.obs ?? null), [ordem?.obs]);

  // Linhas: itens parseados, raw text como único item (qty null), ou vazio
  const linhas = useMemo(() => {
    if (!ordem?.obs) return [] as { qty: number | null; mp: string }[];
    if (obsItems) return obsItems as { qty: number | null; mp: string }[];
    return [{ qty: null, mp: ordem.obs as string }];
  }, [ordem?.obs, obsItems]);

  const semObs = linhas.length === 0;
  const todosMarcados = semObs || checados.size === linhas.length;

  const toggleCheck = (idx: number) => {
    setChecados((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  const handleConcluir = async () => {
    if (!ordem) return;
    setSalvando(true);
    await onConcluir(ordem);
    setSalvando(false);
  };

  return (
    <Dialog open={!!ordem} onOpenChange={(open) => { if (!open) onFechar(); }}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{ordem?.produto}</DialogTitle>
          <DialogDescription asChild>
            <div className="text-left space-y-0.5 text-sm text-muted-foreground">
              <div>Lote {ordem?.lote} · Linha {ordem?.linha}</div>
              {nBateladas !== null && (
                <div className="font-medium text-foreground">
                  {fmtBat(nBateladas)} batelada{nBateladas !== 1 ? "s" : ""} de {formatKg(ordem.tamanho_batelada)} kg
                  {" = "}{formatKg(ordem.quantidade)} kg
                </div>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {/* Avisos no topo */}
        {bateladaIncompleta && (
          <div className="rounded-md border border-orange-200 bg-orange-50 dark:bg-orange-950/30 dark:border-orange-800 px-3 py-2 text-sm text-orange-800 dark:text-orange-300">
            ⚠ Atenção: OP com batelada incompleta ({fmtBat(nBateladas!)} bateladas).
          </div>
        )}
        <div className="flex-1 overflow-y-auto pr-1">
          {semObs ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              Sem orientação de separação nesta OP.
            </p>
          ) : (
            <div className="flex overflow-hidden rounded-lg border border-border">
              <div className="w-1 shrink-0 bg-amber-400 dark:bg-amber-500 rounded-l-lg" />
              <div className="flex-1 px-3 py-2 space-y-1.5">
                <p className="flex items-center gap-1 text-[11px] font-medium tracking-widest uppercase text-amber-600 dark:text-amber-400">
                  <FlaskConical className="h-3 w-3 shrink-0" />
                  Adições para Mistura
                </p>
                <ul className="space-y-0.5">
                  {linhas.map((item, idx) => {
                    const temQty = item.qty !== null;
                    const totalQty = temQty && nBateladas !== null ? item.qty! * nBateladas : null;
                    return (
                      <li key={idx}>
                        <label className={`flex items-start gap-2.5 cursor-pointer rounded-md px-1.5 py-1.5 transition-colors ${checados.has(idx) ? 'bg-green-50 dark:bg-green-950/30' : 'hover:bg-muted/50'}`}>
                          <input
                            type="checkbox"
                            checked={checados.has(idx)}
                            onChange={() => toggleCheck(idx)}
                            className="mt-0.5 h-4 w-4 rounded accent-green-600 shrink-0"
                          />
                          <div className={checados.has(idx) ? 'line-through text-muted-foreground' : ''}>
                            {/* Total em destaque */}
                            <div className="text-base font-semibold leading-snug">
                              {totalQty !== null && (
                                <span className="text-amber-500 dark:text-amber-400 mr-1">{fmtQtyTotal(totalQty)}×</span>
                              )}
                              {!temQty && item.qty === null && (
                                /* raw text sem número — exibe direto */
                                <span className="font-medium text-amber-500 dark:text-amber-400 mr-1" />
                              )}
                              <span>{item.mp}</span>
                            </div>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}

          {oleoRec && (
            <div className="mt-3 rounded-lg border-2 border-green-700 bg-green-600 px-3 py-2">
              <p className="text-xs font-bold text-white flex items-center gap-1.5">
                <Droplet className="h-3.5 w-3.5 shrink-0" />
                Óleo: {fmtL(oleoRec.oleo_litros)} L / {oleoRec.base_kg} kg → {calcOleoOP(oleoRec.oleo_litros, oleoRec.base_kg, ordem?.quantidade ?? 0)} L nesta OP
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2 border-t">
          <Button variant="outline" onClick={onFechar} disabled={salvando}>Fechar</Button>
          <Button
            disabled={!todosMarcados || salvando}
            onClick={handleConcluir}
            className="bg-status-done hover:bg-status-done/90 text-primary-foreground"
          >
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            <CheckCircle2 className="mr-2 h-4 w-4" />
            Concluir separação
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

const VerMisturaDialog = memo(function VerMisturaDialog({
  ordem,
  filaIdx,
  filaTotal,
  oleoRec,
  onFechar,
  onAnterior,
  onProxima,
}: {
  ordem: any | null;
  filaIdx: number;
  filaTotal: number;
  oleoRec: { oleo_litros: number; base_kg: number } | null;
  onFechar: () => void;
  onAnterior: () => void;
  onProxima: () => void;
}) {
  const nBateladas = useMemo(() => {
    if (!ordem?.tamanho_batelada || ordem.tamanho_batelada <= 0) return null;
    return ordem.quantidade / ordem.tamanho_batelada;
  }, [ordem?.quantidade, ordem?.tamanho_batelada]);

  const fmtBat = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const obsItems = useMemo(() => parseObsItems(ordem?.obs ?? null), [ordem?.obs]);

  const linhas = useMemo(() => {
    if (!ordem?.obs) return [] as { qty: number | null; mp: string }[];
    if (obsItems) return obsItems as { qty: number | null; mp: string }[];
    return [{ qty: null, mp: ordem.obs as string }];
  }, [ordem?.obs, obsItems]);

  return (
    <Dialog open={!!ordem} onOpenChange={(open) => { if (!open) onFechar(); }}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{ordem?.produto}</DialogTitle>
          <DialogDescription asChild>
            <div className="text-left space-y-0.5 text-sm text-muted-foreground">
              <div>Lote {ordem?.lote} · Linha {ordem?.linha}</div>
              {nBateladas !== null && (
                <div className="font-medium text-foreground">
                  {fmtBat(nBateladas)} batelada{nBateladas !== 1 ? "s" : ""} de {formatKg(ordem.tamanho_batelada)} kg
                  {" = "}{formatKg(ordem.quantidade)} kg
                </div>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-800 px-3 py-2 text-sm text-blue-800 dark:text-blue-300">
          👁 Visualização — OP ainda não iniciada · {filaIdx + 1}ª na fila
        </div>

        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {linhas.length > 0 && (
            <div className="flex overflow-hidden rounded-lg border border-border">
              <div className="w-1 shrink-0 bg-amber-400 dark:bg-amber-500 rounded-l-lg" />
              <div className="flex-1 px-3 py-2 space-y-1.5">
                <p className="flex items-center gap-1 text-[11px] font-medium tracking-widest uppercase text-amber-600 dark:text-amber-400">
                  <FlaskConical className="h-3 w-3 shrink-0" />
                  Adições para Mistura
                </p>
                {obsItems ? (
                  <ul className="space-y-0.5">
                    {linhas.map((item, idx) => (
                      <li key={idx} className="flex items-baseline gap-2 text-sm">
                        {item.qty !== null && (
                          <span className="font-medium text-amber-500 dark:text-amber-400">{item.qty}×</span>
                        )}
                        <span className="text-foreground">{item.mp}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-foreground whitespace-pre-wrap">{ordem?.obs}</p>
                )}
              </div>
            </div>
          )}

          {(ordem?.orientacoes || oleoRec) && (
            <div className="rounded-lg border-2 border-green-700 bg-green-600 px-3 py-2 space-y-1 shadow-md">
              <p className="text-xs font-extrabold text-white uppercase tracking-widest">📋 Orientações de Produção</p>
              {ordem?.orientacoes && (
                <p className="text-sm font-bold text-white whitespace-pre-wrap">{ordem.orientacoes}</p>
              )}
              {oleoRec && (
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Droplet className="h-3.5 w-3.5 shrink-0" />
                  Óleo: {fmtL(oleoRec.oleo_litros)} L / {oleoRec.base_kg} kg → {calcOleoOP(oleoRec.oleo_litros, oleoRec.base_kg, ordem?.quantidade ?? 0)} L nesta OP
                </p>
              )}
            </div>
          )}

          {!ordem?.obs && !ordem?.orientacoes && !oleoRec && (
            <p className="text-sm text-muted-foreground text-center py-4">
              Sem orientações registradas para esta OP.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2 border-t">
          <div className="flex-1 flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={onAnterior} disabled={filaIdx === 0} className="h-8 px-2">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-xs text-muted-foreground">{filaIdx + 1} / {filaTotal}</span>
            <Button variant="ghost" size="sm" onClick={onProxima} disabled={filaIdx >= filaTotal - 1} className="h-8 px-2">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button variant="outline" onClick={onFechar}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

export default function PainelMistura({ perfilNome = '' }: { perfilNome?: string }) {
  const [ordens, setOrdens] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [customItens, setCustomItens] = useState<FormulaRow[]>([]);
  const [hasCustom, setHasCustom] = useState(false);
  const [loadingOrdemFormula, setLoadingOrdemFormula] = useState(false);
  const [oleo, setOleo] = useState<Record<string, OleoRecord>>({});
  const [oleoDialog, setOleoDialog] = useState<{ formula_id: string; produto: string } | null>(null);
  const [oleoLitrosInput, setOleoLitrosInput] = useState('');
  const [oleoBaseKgInput, setOleoBaseKgInput] = useState('');
  const [oleoSaving, setOleoSaving] = useState(false);

  const [ordensSeparar, setOrdensSeparar] = useState<any[]>([]);
  const [ordensSeparadas, setOrdensSeparadas] = useState<any[]>([]);
  const [separarDialogOrdem, setSepararDialogOrdem] = useState<any | null>(null);
  const [posicoesFila, setPosicoesFila] = useState<Record<string, number>>({});
  const [separadasAberta, setSeparadasAberta] = useState(false);
  const [futurasAberta, setFuturasAberta] = useState<Record<string, boolean>>({});
  const [aba, setAba] = useState<'misturas' | 'separacao'>('misturas');
  const [verMisturaIdx, setVerMisturaIdx] = useState<number | null>(null);

  const sorted = useMemo(() => sortOrdens(ordens), [ordens]);
  const emMistura = useMemo(() => sorted.find((o) => o.status === "em_mistura") ?? null, [sorted]);
  const fila = useMemo(() => sorted.filter((o) => o.status !== "em_mistura"), [sorted]);

  const separarPorLinha = useMemo(() => {
    // A query já retorna na ordem correta (data_programacao, posicao) — igual ao PainelLinha.
    const groups: Record<string, any[]> = {};
    ordensSeparar.forEach((o) => {
      const key = String(o.linha ?? '0');
      if (!groups[key]) groups[key] = [];
      groups[key].push(o);
    });
    return Object.entries(groups).sort(([a], [b]) => Number(a) - Number(b));
  }, [ordensSeparar]);

  const { itens: formulaItens, loading: loadingFormula, error: formulaError } = useFormula(
    hasCustom ? null : (emMistura?.formula_id ?? null),
    hasCustom ? null : (emMistura?.tamanho_batelada ?? null)
  );

  const displayItens: FormulaRow[] = hasCustom ? customItens : formulaItens;
  const isLoadingFormula = loadingOrdemFormula || (!hasCustom && loadingFormula);
  const obsItemsMistura = useMemo(() => parseObsItems(emMistura?.obs ?? null), [emMistura?.obs]);
  const formulaNaoEncontrada =
    !isLoadingFormula &&
    !hasCustom &&
    !!(emMistura?.formula_id) &&
    !!(emMistura?.tamanho_batelada) &&
    displayItens.length === 0;

  useEffect(() => {
    if (!emMistura?.id) {
      setCustomItens([]);
      setHasCustom(false);
      setLoadingOrdemFormula(false);
      return;
    }

    // Limpa imediatamente para não exibir dados de outra OP
    setCustomItens([]);
    setHasCustom(false);
    setLoadingOrdemFormula(true);

    let cancelled = false;

    supabase
      .from("ordens_formula")
      .select("sequencia, materia_prima, quantidade_kg")
      .eq("ordem_id", emMistura.id)
      .order("sequencia", { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        if (data && data.length > 0) {
          setCustomItens(data as FormulaRow[]);
          setHasCustom(true);
        }
        setLoadingOrdemFormula(false);
      });

    return () => { cancelled = true; };
  }, [emMistura?.id]);

  const fetchOrdens = useCallback(async () => {
    const [q1, q2, q3, q4, q5] = await Promise.all([
      supabase
        .from("ordens")
        .select("id, produto, lote, quantidade, status, posicao, linha, formula_id, tamanho_batelada, obs, orientacoes, marca, requer_mistura, balanca, bateladas_feitas")
        .in("status", ["aguardando_mistura", "em_mistura"])
        .order("posicao", { ascending: true, nullsFirst: false }),
      supabase
        .from("ordens")
        .select("id, produto, lote, quantidade, status, posicao, linha, formula_id, tamanho_batelada, obs, orientacoes, marca, requer_mistura, balanca, bateladas_feitas")
        .in("status", ["pendente", "em_pesagem"])
        .eq("requer_mistura", true)
        .order("posicao", { ascending: true, nullsFirst: false }),
      (supabase as any)
        .from("ordens")
        .select("id, produto, lote, quantidade, status, posicao, linha, formula_id, tamanho_batelada, obs, marca, requer_mistura, separado_linha_em, linha_iniciada")
        .eq("status", "aguardando_linha")
        .eq("requer_mistura", false)
        .is("separado_linha_em", null)
        .in("linha", LINHAS_COM_SEPARACAO)
        .gt("quantidade", QTD_MINIMA_SEPARACAO_KG)
        .or("eh_acerto.is.null,eh_acerto.eq.false")
        .or("linha_iniciada.is.null,linha_iniciada.eq.false")
        .order("data_programacao", { ascending: true, nullsFirst: false })
        .order("posicao", { ascending: true, nullsFirst: false }),
      (supabase as any)
        .from("ordens")
        .select("id, produto, lote, quantidade, status, posicao, linha, formula_id, marca, requer_mistura, separado_linha_em, separado_linha_por")
        .in("status", ["pendente", "em_pesagem", "aguardando_linha", "em_linha"])
        .eq("requer_mistura", false)
        .not("separado_linha_em", "is", null)
        .in("linha", LINHAS_COM_SEPARACAO)
        .or("eh_acerto.is.null,eh_acerto.eq.false")
        .order("separado_linha_em", { ascending: false }),
      // q5: fila completa das linhas com separação — mesma lógica do PainelLinha
      (supabase as any)
        .from("ordens")
        .select("id, linha")
        .in("linha", LINHAS_COM_SEPARACAO)
        .or("status.eq.aguardando_linha,and(liberada_linha.eq.true,status.in.(pendente,em_pesagem))")
        .or("linha_iniciada.is.null,linha_iniciada.eq.false")
        .order("data_programacao", { ascending: true, nullsFirst: false })
        .order("posicao", { ascending: true, nullsFirst: false }),
    ]);
    const pesando = (q2.data ?? []).filter(
      (o: any) => o.status === "em_pesagem" || (o.bateladas_feitas ?? 0) > 0
    );
    const todasOrdens = [...(q1.data ?? []), ...pesando];
    setOrdens(todasOrdens);

    const separar = q3.data ?? [];
    const separadas = q4.data ?? [];
    setOrdensSeparar(separar);
    setOrdensSeparadas(separadas);

    // Calcular posição de cada OP na fila completa da linha (1-based, agrupado por linha)
    const posMap: Record<string, number> = {};
    const countPorLinha: Record<string, number> = {};
    (q5.data ?? []).forEach((o: any) => {
      const k = String(o.linha);
      countPorLinha[k] = (countPorLinha[k] ?? 0) + 1;
      posMap[o.id] = countPorLinha[k];
    });
    setPosicoesFila(posMap);

    // Buscar óleo para todos os formula_ids numa consulta só
    const allOrdens = [...todasOrdens, ...separar, ...separadas];
    const formulaIds = [...new Set(allOrdens.map((o: any) => o.formula_id).filter(Boolean))];
    if (formulaIds.length > 0) {
      const { data: oleoData } = await (supabase as any)
        .from('oleo_mistura')
        .select('formula_id, oleo_litros, base_kg, atualizado_em, atualizado_por')
        .in('formula_id', formulaIds);
      const oleoMap: Record<string, OleoRecord> = {};
      (oleoData ?? []).forEach((r: OleoRecord) => { oleoMap[r.formula_id] = r; });
      setOleo(oleoMap);
    } else {
      setOleo({});
    }

    setLoading(false);
  }, []);

  useEffect(() => { fetchOrdens(); }, [fetchOrdens]);

  const misturaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOrdensRealtimeSubscription((payload) => {
    if (payload.type === 'RESYNC') {
      if (misturaDebounceRef.current) clearTimeout(misturaDebounceRef.current);
      fetchOrdens();
      return;
    }
    if (misturaDebounceRef.current) clearTimeout(misturaDebounceRef.current);
    misturaDebounceRef.current = setTimeout(() => fetchOrdens(), 600);
  });

  const iniciarMistura = async (ordem: any) => {
    const { error } = await supabase.from("ordens").update({ status: "em_mistura" }).eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao iniciar mistura", description: error.message, variant: "destructive" });
      return;
    }
    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: "aguardando_mistura",
      status_novo: "em_mistura",
    });
    await fetchOrdens();
  };

  const concluirMistura = async (ordem: any) => {
    if (!ordem.linha) {
      toast({ title: "Linha de destino não definida", description: "Edite a ordem e defina a linha antes de concluir.", variant: "destructive" });
      return;
    }
    const { error } = await supabase
      .from("ordens")
      .update({ status: "aguardando_linha", linha: ordem.linha })
      .eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao concluir mistura", description: error.message, variant: "destructive" });
      return;
    }
    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: "em_mistura",
      status_novo: "aguardando_linha",
    });
    await fetchOrdens();
  };

  const openOleoDialog = (ordem: any) => {
    if (!ordem.formula_id) return;
    const existing = oleo[ordem.formula_id] ?? null;
    setOleoDialog({ formula_id: ordem.formula_id, produto: ordem.produto });
    setOleoLitrosInput(existing ? fmtL(existing.oleo_litros) : '');
    setOleoBaseKgInput(existing ? String(existing.base_kg) : '');
  };

  const handleSaveOleo = async () => {
    if (!oleoDialog) return;
    const litros = parseFloat(oleoLitrosInput.replace(',', '.'));
    const baseKg = parseFloat(oleoBaseKgInput.replace(',', '.'));
    if (isNaN(litros) || litros <= 0 || isNaN(baseKg) || baseKg <= 0) {
      toast({ title: 'Valores inválidos', description: 'Informe litros e kg maiores que zero.', variant: 'destructive' });
      return;
    }
    setOleoSaving(true);
    const agora = new Date().toISOString();
    const { error } = await (supabase as any).from('oleo_mistura').upsert(
      { formula_id: oleoDialog.formula_id, oleo_litros: litros, base_kg: baseKg, atualizado_em: agora, atualizado_por: perfilNome },
      { onConflict: 'formula_id' }
    );
    setOleoSaving(false);
    if (error) {
      toast({ title: 'Erro ao salvar', description: error.message, variant: 'destructive' });
    } else {
      setOleo((prev) => ({
        ...prev,
        [oleoDialog.formula_id]: { formula_id: oleoDialog.formula_id, oleo_litros: litros, base_kg: baseKg, atualizado_em: agora, atualizado_por: perfilNome },
      }));
      toast({ title: 'Óleo salvo!', description: `Vale para todas as OPs de ${oleoDialog.produto} daqui em diante.` });
      setOleoDialog(null);
    }
  };

  const separarOrdem = async (ordem: any) => {
    const agora = new Date().toISOString();
    const { error } = await (supabase as any).from("ordens").update({
      separado_linha_em: agora,
      separado_linha_por: perfilNome,
    }).eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao registrar separação", description: error.message, variant: "destructive" });
      return;
    }
    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: ordem.status,
      status_novo: "separado_linha",
    });
    setSepararDialogOrdem(null);
    await fetchOrdens();
    toast({ title: "Separado!", description: `${ordem.produto} marcado como separado para a linha ${ordem.linha}.` });
  };

  const desfazerSeparacao = async (ordem: any) => {
    const { error } = await (supabase as any).from("ordens").update({
      separado_linha_em: null,
      separado_linha_por: null,
    }).eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao desfazer", description: error.message, variant: "destructive" });
      return;
    }
    await fetchOrdens();
    toast({ title: "Desfeito", description: "OP voltou para a lista de separação." });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full pb-16">
      {/* Tabs */}
      <div className="max-w-2xl mx-auto w-full">
        <div className="flex border rounded-lg overflow-hidden">
          <button
            onClick={() => setAba('misturas')}
            className={`flex-1 py-2.5 px-4 text-sm font-medium transition-colors ${aba === 'misturas' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'}`}
          >
            Misturas
            {fila.length > 0 && <span className="ml-1.5 text-xs font-normal opacity-80">({fila.length})</span>}
          </button>
          <button
            onClick={() => setAba('separacao')}
            className={`flex-1 py-2.5 px-4 text-sm font-medium transition-colors border-l ${aba === 'separacao' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'}`}
          >
            Separação p/ linha
            {ordensSeparar.length > 0 && (
              <span className={`ml-1.5 text-xs font-semibold ${aba !== 'separacao' ? 'text-red-600 dark:text-red-400' : 'opacity-80'}`}>
                ({ordensSeparar.length})
              </span>
            )}
          </button>
        </div>
      </div>

      {aba === 'misturas' && <>
      {/* Ordem em mistura */}
      {emMistura ? (
        <>
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <FlaskConical className="h-4 w-4 text-primary shrink-0" />
              <span className="text-sm font-semibold text-muted-foreground shrink-0">Mistura</span>
              <span className="text-muted-foreground/40 shrink-0">·</span>
              <StatusBadge status="em_mistura" />
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                try {
                  const { imprimirEtiqueta } = await import("@/lib/printEtiqueta");
                  await imprimirEtiqueta({
                    ordemId: emMistura.id,
                    produto: emMistura.produto,
                    marca: emMistura.marca,
                    lote: emMistura.lote,
                    quantidade: emMistura.quantidade,
                    formulaId: emMistura.formula_id,
                    tamanhoBatelada: emMistura.tamanho_batelada,
                    itens: displayItens.map((i) => ({
                      sequencia: i.sequencia,
                      materia_prima: i.materia_prima,
                      quantidade_kg: i.quantidade_kg,
                    })),
                    obs: emMistura.obs,
                  });
                } catch {
                  toast({ title: "Erro ao gerar etiqueta", variant: "destructive" });
                }
              }}
            >
              <Printer className="h-3.5 w-3.5 mr-1" />
              Etiqueta
            </Button>
          </div>

          <div className="max-w-2xl mx-auto w-full bg-card rounded-xl border-2 border-status-mixing/40 p-3 sm:p-6 space-y-4">
            <div className="flex items-baseline gap-3 flex-wrap">
              <div className="text-xl font-bold leading-tight">{emMistura.produto}</div>
              <MarcaBadge marca={emMistura.marca} />
              <span className="text-sm text-muted-foreground ml-auto shrink-0">Lote {emMistura.lote}</span>
            </div>

            <div className="flex items-start gap-4">
              <div className="space-y-2 min-w-0">
                <div className="text-4xl font-extrabold text-primary">
                  {formatKg(emMistura.quantidade)} <span className="text-lg font-semibold text-muted-foreground">kg</span>
                </div>

                {emMistura.tamanho_batelada > 0 && (
                  <div className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                    <Layers className="h-4 w-4 shrink-0" />
                    <span>
                      <span className="text-foreground font-bold">
                        {Math.round(emMistura.quantidade / emMistura.tamanho_batelada)}
                      </span>{" "}
                      batelada{Math.round(emMistura.quantidade / emMistura.tamanho_batelada) !== 1 ? "s" : ""} de{" "}
                      <span className="text-foreground font-bold">{formatKg(emMistura.tamanho_batelada)} kg</span> cada
                    </span>
                  </div>
                )}

                <div className="text-sm text-muted-foreground">
                  Linha: <span className="font-semibold text-foreground">{emMistura.linha}</span>
                </div>
              </div>

              {emMistura.obs && (
                <div className="flex-1 flex overflow-hidden rounded-xl border border-border dark:border-border bg-card dark:bg-card shadow-sm">
                  {/* faixa lateral âmbar */}
                  <div className="w-1.5 shrink-0 bg-amber-400 dark:bg-amber-500 rounded-l-xl" />
                  <div className="flex-1 px-4 py-3 space-y-2.5">
                    {/* rótulo */}
                    <p className="flex items-center gap-1.5 text-[13px] font-medium tracking-widest uppercase text-amber-600 dark:text-amber-400">
                      <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                      Adições para Mistura
                    </p>
                    {/* itens */}
                    {obsItemsMistura ? (
                      <ul className="space-y-2">
                        {obsItemsMistura.map((item, i) => (
                          <li key={i} className="flex items-baseline gap-3">
                            <span className="text-2xl font-medium tabular-nums leading-none text-amber-500 dark:text-amber-400 shrink-0">
                              {item.qty}×
                            </span>
                            <span className="text-lg font-medium leading-snug text-foreground">{item.mp}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-base text-foreground whitespace-pre-wrap">{emMistura.obs}</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {(emMistura.orientacoes || (emMistura.formula_id && oleo[emMistura.formula_id])) && (
              <div className="rounded-lg border-2 border-green-700 bg-green-600 px-4 py-3 space-y-2 shadow-md">
                <p className="text-sm font-extrabold text-white uppercase tracking-widest">📋 ORIENTAÇÕES DE PRODUÇÃO</p>
                {emMistura.orientacoes && (
                  <p className="text-base font-bold text-white whitespace-pre-wrap">{emMistura.orientacoes}</p>
                )}
                {emMistura.formula_id && oleo[emMistura.formula_id] && (() => {
                  const rec = oleo[emMistura.formula_id];
                  return (
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-white flex items-center gap-1.5">
                          <Droplet className="h-3.5 w-3.5 shrink-0" />
                          Óleo: {fmtL(rec.oleo_litros)} L para cada {rec.base_kg} kg → nesta OP: {calcOleoOP(rec.oleo_litros, rec.base_kg, emMistura.quantidade)} L
                        </p>
                        <button onClick={() => openOleoDialog(emMistura)} className="flex items-center gap-1 text-white/80 hover:text-white text-xs underline underline-offset-2">
                          <Pencil className="h-3 w-3" />Editar óleo
                        </button>
                      </div>
                      <p className="text-xs text-white/60">por {rec.atualizado_por} · {formatDataHora(rec.atualizado_em)}</p>
                    </div>
                  );
                })()}
              </div>
            )}
            {emMistura.formula_id && !oleo[emMistura.formula_id] && (
              <button onClick={() => openOleoDialog(emMistura)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-teal-600 underline underline-offset-2">
                <Droplet className="h-3.5 w-3.5" />Definir óleo para este produto
              </button>
            )}

            {isLoadingFormula && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Carregando fórmula...
              </div>
            )}

            {formulaNaoEncontrada && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive font-medium">
                {formulaError ?? "Fórmula não encontrada"}
              </div>
            )}

            {!isLoadingFormula && displayItens.length > 0 && (
              <div className="space-y-2">
                <div className="rounded-md border overflow-x-auto">
                  <table className="w-full text-base">
                    <thead className="bg-muted text-muted-foreground text-sm">
                      <tr>
                        <th className="text-left px-3 py-2">Seq</th>
                        <th className="text-left px-3 py-2">Matéria-Prima</th>
                        {!hasCustom && <th className="text-left px-3 py-2">Un</th>}
                        <th className="text-right px-3 py-2">Qtd (kg)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayItens.map((item, idx) => (
                        <tr key={idx} className="border-t">
                          <td className="px-3 py-3 sm:py-2 text-muted-foreground">{item.sequencia ?? '-'}</td>
                          <td className={`px-3 py-3 sm:py-2 font-medium${item.quantidade_kg === 0 ? " line-through text-muted-foreground/50" : ""}`}>{item.materia_prima}</td>
                          {!hasCustom && <td className="px-3 py-3 sm:py-2 text-muted-foreground">{item.unidade ?? '-'}</td>}
                          <td className={`px-3 py-3 sm:py-2 text-right font-bold text-lg${item.quantidade_kg === 0 ? " line-through text-muted-foreground/50" : ""}`}>{formatKg(item.quantidade_kg)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t">
                        <td colSpan={hasCustom ? 2 : 3} className="px-3 py-1.5 text-xs text-muted-foreground/60 text-right">total fórmula</td>
                        <td className="px-3 py-1.5 text-right text-xs text-muted-foreground/60">
                          {formatKg(displayItens.reduce((s, i) => s + (i.quantidade_kg || 0), 0))} kg
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {!isLoadingFormula && (
              <div className="flex justify-end">
                <Button
                  className="bg-status-done hover:bg-status-done/90 text-primary-foreground w-full sm:w-auto min-h-[44px] sm:min-h-0 text-base sm:text-sm"
                  onClick={() => concluirMistura(emMistura)}
                >
                  <CheckCircle2 className="mr-2 h-5 w-5 sm:h-4 sm:w-4" />
                  Concluir → Linha {emMistura.linha}
                </Button>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="max-w-2xl mx-auto w-full bg-card rounded-xl border p-6 text-center text-muted-foreground">
          Nenhuma ordem em mistura
        </div>
      )}

      {/* Fila */}
      {fila.length > 0 && (
        <div className="max-w-2xl mx-auto w-full">
          <h2 className="text-sm font-semibold text-muted-foreground mb-3">
            Fila ({fila.length})
          </h2>
          <div className="space-y-2">
            {fila.map((ordem, i) => {
              const pesando = ordem.status === "pendente" || ordem.status === "em_pesagem";
              const obsItems = parseObsItems(ordem.obs ?? null);
              const hasObs = !!ordem.obs;
              return (
                <div
                  key={ordem.id}
                  className={`bg-card rounded-lg border p-3 space-y-2.5 ${pesando ? "border-amber-200 dark:border-amber-800/50" : ""}`}
                >
                  {/* Linha principal */}
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center h-8 w-8 rounded-full bg-status-mixing-bg text-status-mixing font-bold text-sm shrink-0">
                      {i + 1}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{ordem.produto}</span>
                        <MarcaBadge marca={ordem.marca} size="sm" />
                        {pesando ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 uppercase tracking-wide">
                            Pesando
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400 uppercase tracking-wide">
                            Carga completa pesada
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Lote {ordem.lote} · {formatKg(ordem.quantidade)} kg{ordem.linha ? ` · Linha ${ordem.linha}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setVerMisturaIdx(i)}
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                        title="Ver mistura"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {pesando ? (
                        <Button variant="outline" disabled className="shrink-0 h-8 px-2 text-xs text-muted-foreground">
                          Aguardando pesagem
                        </Button>
                      ) : !emMistura ? (
                        <Button
                          variant="outline"
                          onClick={() => iniciarMistura(ordem)}
                          className="shrink-0 min-h-[44px] sm:min-h-0 sm:h-8 px-3 text-sm"
                        >
                          <Play className="h-4 w-4 sm:h-3 sm:w-3 mr-1.5 sm:mr-1" />
                          Iniciar
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {/* Adições para mistura */}
                  {hasObs && (
                    <div className="ml-11 flex overflow-hidden rounded-lg border border-border">
                      <div className="w-1 shrink-0 bg-amber-400 dark:bg-amber-500 rounded-l-lg" />
                      <div className="px-3 py-2 space-y-1.5">
                        <p className="flex items-center gap-1 text-[11px] font-medium tracking-widest uppercase text-amber-600 dark:text-amber-400">
                          <FlaskConical className="h-3 w-3 shrink-0" />
                          Adições para Mistura
                        </p>
                        {obsItems ? (
                          <ul className="space-y-0.5">
                            {obsItems.map((item, j) => (
                              <li key={j} className="flex items-baseline gap-2 text-sm">
                                <span className="font-medium text-amber-500 dark:text-amber-400">{item.qty}×</span>
                                <span className="text-foreground">{item.mp}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-foreground whitespace-pre-wrap">{ordem.obs}</p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Orientações + óleo */}
                  {(ordem.orientacoes || (ordem.formula_id && oleo[ordem.formula_id])) && (
                    <div className="ml-11 rounded-lg border-2 border-green-700 bg-green-600 px-3 py-2 space-y-1 shadow-md">
                      <p className="text-xs font-extrabold text-white uppercase tracking-widest">📋 Orientações</p>
                      {ordem.orientacoes && (
                        <p className="text-sm font-bold text-white whitespace-pre-wrap">{ordem.orientacoes}</p>
                      )}
                      {ordem.formula_id && oleo[ordem.formula_id] && (() => {
                        const rec = oleo[ordem.formula_id];
                        return (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-xs font-bold text-white flex items-center gap-1">
                                <Droplet className="h-3 w-3 shrink-0" />
                                Óleo: {fmtL(rec.oleo_litros)} L / {rec.base_kg} kg → {calcOleoOP(rec.oleo_litros, rec.base_kg, ordem.quantidade)} L
                              </p>
                              <button onClick={() => openOleoDialog(ordem)} className="flex items-center gap-1 text-white/70 hover:text-white text-[11px] underline underline-offset-2">
                                <Pencil className="h-2.5 w-2.5" />Editar
                              </button>
                            </div>
                            <p className="text-[10px] text-white/50">por {rec.atualizado_por} · {formatDataHora(rec.atualizado_em)}</p>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  {ordem.formula_id && !oleo[ordem.formula_id] && (
                    <div className="ml-11">
                      <button onClick={() => openOleoDialog(ordem)} className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-teal-600 underline underline-offset-2">
                        <Droplet className="h-3 w-3" />Definir óleo
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {ordens.length === 0 && (
        <div className="max-w-2xl mx-auto w-full bg-card rounded-xl border p-6 text-center text-muted-foreground">
          Nenhuma ordem aguardando mistura
        </div>
      )}
      </>}

      {/* Separar para a linha */}
      {aba === 'separacao' && (
        <div className="max-w-2xl mx-auto w-full">
          {separarPorLinha.length === 0 && ordensSeparadas.length === 0 && (
            <div className="bg-card rounded-xl border p-6 text-center text-muted-foreground">
              Nenhuma OP aguardando separação
            </div>
          )}

          {separarPorLinha.map(([linhaKey, ops]) => {
            // Classificar pela posição REAL na fila da linha (posicoesFila), não pelo índice da lista de separação
            const prioridade = ops.filter((o) => {
              const pos = posicoesFila[o.id];
              return pos === 1 || pos === 2;
            });
            const futuras = ops.filter((o) => {
              const pos = posicoesFila[o.id];
              return !pos || pos >= 3;
            });
            const futurasOpen = futurasAberta[linhaKey] !== false; // aberta por padrão

            return (
              <div key={linhaKey} className="mb-6">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 px-1">
                  Linha {linhaKey} · {ops.length} OP{ops.length !== 1 ? 's' : ''}
                </p>

                {/* Prioridade */}
                <div className="space-y-2 mb-3">
                  {prioridade.length === 0 && (
                    <p className="text-xs text-muted-foreground px-1">Nenhuma separação urgente</p>
                  )}
                  {prioridade.map((ordem) => {
                    const pos = posicoesFila[ordem.id];
                    const isUrgente = pos === 1;
                    const isEmSeguida = pos === 2;
                    return (
                      <div
                        key={ordem.id}
                        className={`bg-card rounded-lg border p-3 space-y-2 ${
                          isUrgente
                            ? 'border-red-400 dark:border-red-700'
                            : 'border-orange-400 dark:border-orange-700'
                        }`}
                      >
                        {isUrgente && (
                          <p className="text-xs font-bold text-red-600 dark:text-red-400 uppercase tracking-wide">
                            PRÓXIMO – LINHA {linhaKey} – URGENTE
                          </p>
                        )}
                        {isEmSeguida && (
                          <p className="text-xs font-bold text-orange-600 dark:text-orange-400 uppercase tracking-wide">
                            EM SEGUIDA
                          </p>
                        )}
                        <div className="flex items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium">{ordem.produto}</span>
                              <MarcaBadge marca={ordem.marca} size="sm" />
                              <StatusBadge status={ordem.status} />
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5">
                              Lote {ordem.lote} · {formatKg(ordem.quantidade)} kg
                            </div>
                            {pos && (
                              <div className="text-xs font-medium text-primary mt-0.5">
                                {pos}ª na fila da Linha {ordem.linha}
                              </div>
                            )}
                            {ordem.formula_id && oleo[ordem.formula_id] && (() => {
                              const rec = oleo[ordem.formula_id];
                              return (
                                <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                                  <Droplet className="h-3 w-3 shrink-0" />
                                  Óleo: {calcOleoOP(rec.oleo_litros, rec.base_kg, ordem.quantidade)} L
                                </div>
                              );
                            })()}
                          </div>
                          <Button
                            variant={isUrgente ? "default" : "outline"}
                            size="sm"
                            className={`shrink-0 min-h-[44px] sm:min-h-0 sm:h-8 px-3 ${
                              isUrgente
                                ? 'bg-red-600 hover:bg-red-700 text-white border-red-600'
                                : 'border-orange-400 dark:border-orange-700 text-orange-600 dark:text-orange-400'
                            }`}
                            onClick={() => setSepararDialogOrdem(ordem)}
                          >
                            <Truck className="mr-1.5 h-3.5 w-3.5" />
                            Separar
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Separações futuras */}
                {futuras.length > 0 && (
                  <div>
                    <button
                      onClick={() => setFuturasAberta((prev) => ({ ...prev, [linhaKey]: !futurasOpen }))}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors px-1 py-1 mb-1"
                    >
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${futurasOpen ? 'rotate-180' : ''}`} />
                      Separações futuras ({futuras.length})
                    </button>
                    {futurasOpen && (
                      <div className="space-y-1.5">
                        {futuras.map((ordem) => {
                          const pos = posicoesFila[ordem.id];
                          return (
                            <div
                              key={ordem.id}
                              className="bg-muted/40 rounded-lg border border-blue-200 dark:border-blue-900/50 px-3 py-2 flex items-center gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-medium text-muted-foreground">{ordem.produto}</span>
                                  {pos && (
                                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                      Separação futura – {pos}ª na fila
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-muted-foreground/70">
                                  Lote {ordem.lote} · {formatKg(ordem.quantidade)} kg
                                </div>
                              </div>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="shrink-0 h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                                onClick={() => setSepararDialogOrdem(ordem)}
                              >
                                <Truck className="mr-1 h-3 w-3" />
                                Separar
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {ordensSeparadas.length > 0 && (
            <div className="mt-1">
              <button
                onClick={() => setSeparadasAberta((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors px-1 py-1"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${separadasAberta ? 'rotate-180' : ''}`} />
                Já separadas ({ordensSeparadas.length})
              </button>
              {separadasAberta && (
                <div className="mt-2 space-y-2">
                  {ordensSeparadas.map((ordem) => (
                    <div key={ordem.id} className="bg-card rounded-lg border border-green-200 dark:border-green-800/40 p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium">{ordem.produto}</span>
                          <span className="text-xs text-green-600 dark:text-green-400 font-semibold">✓ Separado</span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Lote {ordem.lote} · {formatKg(ordem.quantidade)} kg · Linha {ordem.linha}
                        </div>
                        {ordem.separado_linha_por && (
                          <div className="text-xs text-muted-foreground">por {ordem.separado_linha_por}</div>
                        )}
                      </div>
                      <button
                        onClick={() => desfazerSeparacao(ordem)}
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive transition-colors shrink-0"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        Desfazer
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Dialog: Ver Mistura (read-only) ──────────────────────────────── */}
      <VerMisturaDialog
        ordem={verMisturaIdx !== null ? (fila[verMisturaIdx] ?? null) : null}
        filaIdx={verMisturaIdx ?? 0}
        filaTotal={fila.length}
        oleoRec={verMisturaIdx !== null && fila[verMisturaIdx]?.formula_id ? (oleo[fila[verMisturaIdx].formula_id] ?? null) : null}
        onFechar={() => setVerMisturaIdx(null)}
        onAnterior={() => setVerMisturaIdx((i) => Math.max(0, (i ?? 0) - 1))}
        onProxima={() => setVerMisturaIdx((i) => Math.min(fila.length - 1, (i ?? 0) + 1))}
      />

      {/* ── Dialog: Separar para a linha ──────────────────────────────────── */}
      <SepararDialog
        ordem={separarDialogOrdem}
        oleoRec={separarDialogOrdem?.formula_id ? (oleo[separarDialogOrdem.formula_id] ?? null) : null}
        onConcluir={separarOrdem}
        onFechar={() => setSepararDialogOrdem(null)}
      />

      {/* ── Dialog: Definir / Editar Óleo ─────────────────────────────────── */}
      <Dialog open={!!oleoDialog} onOpenChange={(open) => !open && setOleoDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Droplet className="h-4 w-4 text-teal-600" />
              {oleoDialog?.formula_id && oleo[oleoDialog.formula_id] ? 'Editar óleo' : 'Definir óleo'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {oleoDialog?.produto}
              <br />
              A referência vale para todas as OPs deste produto.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Litros de óleo</label>
              <Input
                type="text"
                inputMode="decimal"
                placeholder="ex: 2 ou 1,5"
                value={oleoLitrosInput}
                onChange={(e) => setOleoLitrosInput(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Para quantos kg (base)</label>
              <Input
                type="text"
                inputMode="decimal"
                placeholder="ex: 100"
                value={oleoBaseKgInput}
                onChange={(e) => setOleoBaseKgInput(e.target.value)}
              />
            </div>
            {oleoLitrosInput && oleoBaseKgInput && (() => {
              const l = parseFloat(oleoLitrosInput.replace(',', '.'));
              const b = parseFloat(oleoBaseKgInput.replace(',', '.'));
              if (isNaN(l) || isNaN(b) || b <= 0) return null;
              return (
                <p className="text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
                  Proporção: <span className="font-semibold text-foreground">{fmtL(l)} L</span> para cada <span className="font-semibold text-foreground">{b} kg</span>
                </p>
              );
            })()}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOleoDialog(null)} disabled={oleoSaving}>Cancelar</Button>
            <Button onClick={handleSaveOleo} disabled={oleoSaving}>
              {oleoSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
