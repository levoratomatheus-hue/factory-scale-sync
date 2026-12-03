import { useEffect, useState, useCallback, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { parseObsItems, formatObsLine } from "@/lib/obsUtils";
import { formatKg, sortOrdens, formatDataHora } from "@/lib/utils";
import { MarcaBadge } from "@/components/MarcaBadge";
import { useFormula } from "@/hooks/useFormula";
import { StatusBadge } from "@/components/StatusBadge";
import { CheckCircle2, Loader2, FlaskConical, Layers, Play, Printer, Droplet, Pencil } from "lucide-react";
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

  const sorted = useMemo(() => sortOrdens(ordens), [ordens]);
  const emMistura = useMemo(() => sorted.find((o) => o.status === "em_mistura") ?? null, [sorted]);
  const fila = useMemo(() => sorted.filter((o) => o.status !== "em_mistura"), [sorted]);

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
    const [q1, q2] = await Promise.all([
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
    ]);
    const pesando = (q2.data ?? []).filter(
      (o: any) => o.status === "em_pesagem" || (o.bateladas_feitas ?? 0) > 0
    );
    const todasOrdens = [...(q1.data ?? []), ...pesando];
    setOrdens(todasOrdens);

    // Buscar óleo para todos os formula_ids numa consulta só
    const formulaIds = [...new Set(todasOrdens.map((o: any) => o.formula_id).filter(Boolean))];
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

  useEffect(() => {
    fetchOrdens();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("mistura-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "ordens" }, () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchOrdens(), 600);
      })
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [fetchOrdens]);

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

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full pb-16">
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
