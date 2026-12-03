import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/hooks/use-toast';
import { MarcaBadge } from '@/components/MarcaBadge';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  Loader2, Search, RefreshCw, CheckCircle2, RotateCcw,
  ChevronDown, ChevronRight, Package, Undo2,
} from 'lucide-react';

interface OrdemPendente {
  id: string;
  produto: string;
  marca: string | null;
  lote: string;
  data_conclusao: string | null;
  quantidade: number | null;
  quantidade_real: number | null;
  formula_id: string | null;
  tamanho_batelada: number | null;
  pigma_conferido_em: string;
  pigma_conferido_por: string | null;
}

interface OrdemConcluida {
  id: string;
  produto: string;
  marca: string | null;
  lote: string;
  data_conclusao: string | null;
  pigma_concluido_em: string;
  pigma_concluido_por: string | null;
  expedicao_baixada_em: string | null;
}

interface FormulaItemDisplay {
  sequencia: number | null;
  materia_prima: string;
  cod_mp: string | null;
  percentual: number;
  quantidade_kg: number;
}

interface EmbalagemLinha { peso: number; qty: number; }

interface Props {
  perfilNome: string;
  papel: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function calcEmbalagens(registros: any[]): EmbalagemLinha[] {
  const totais = new Map<number, number>();
  for (const reg of registros) {
    const items: { qty: number; peso: number }[] = Array.isArray(reg.registro_producao) ? reg.registro_producao : [];
    for (const item of items) {
      const qty = Number(item.qty) || 0;
      const peso = Number(item.peso) || 0;
      if (qty > 0 && peso > 0) totais.set(peso, (totais.get(peso) ?? 0) + qty);
    }
  }
  return [...totais.entries()].sort((a, b) => b[0] - a[0]).map(([peso, qty]) => ({ peso, qty }));
}

function calcPesoFinal(op: OrdemPendente, registros: any[]): string {
  if (op.quantidade_real != null && op.quantidade_real > 0) return `${op.quantidade_real} kg`;
  if (registros?.length > 0) {
    let total = 0;
    for (const reg of registros) {
      const items: { qty: number; peso: number }[] = Array.isArray(reg.registro_producao) ? reg.registro_producao : [];
      for (const item of items) total += (Number(item.qty) || 0) * (Number(item.peso) || 0);
    }
    if (total > 0) return `${total} kg`;
  }
  return '—';
}

function fmtData(iso: string | null) {
  if (!iso) return '—';
  try { return format(new Date(iso), 'dd/MM HH:mm', { locale: ptBR }); } catch { return '—'; }
}

function fmtDataLonga(iso: string | null) {
  if (!iso) return '—';
  try { return format(new Date(iso), 'dd/MM/yyyy HH:mm', { locale: ptBR }); } catch { return '—'; }
}

// ── Componente ────────────────────────────────────────────────────────────────

export default function PainelPigma({ perfilNome, papel }: Props) {
  const [aba, setAba] = useState<'pendentes' | 'concluidas'>('pendentes');
  const [ordens, setOrdens] = useState<OrdemPendente[]>([]);
  const [ordensConcluidas, setOrdensConcluidas] = useState<OrdemConcluida[]>([]);
  const [registros, setRegistros] = useState<Record<string, any[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadingConcluidas, setLoadingConcluidas] = useState(false);
  const [buscaConcluidas, setBuscaConcluidas] = useState('');
  const [confirmConcluir, setConfirmConcluir] = useState<OrdemPendente | null>(null);
  const [concluindo, setConcluindo] = useState<Set<string>>(new Set());
  const [confirmDesfazer, setConfirmDesfazer] = useState<OrdemConcluida | null>(null);
  const [desfazendo, setDesfazendo] = useState<Set<string>>(new Set());
  const [confirmDevolverExp, setConfirmDevolverExp] = useState<OrdemPendente | null>(null);
  const [devolvendoExp, setDevolvendoExp] = useState<Set<string>>(new Set());

  // Fórmula lazy
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [formulaData, setFormulaData] = useState<Record<string, FormulaItemDisplay[]>>({});
  const [formulaLoading, setFormulaLoading] = useState<Set<string>>(new Set());

  const instanceId = useRef(`pigma-${Math.random().toString(36).slice(2)}`);
  const abaRef = useRef(aba);
  useEffect(() => { abaRef.current = aba; }, [aba]);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchPendentes = useCallback(async () => {
    const { data, error } = await (supabase as any)
      .from('ordens')
      .select('id, produto, marca, lote, data_conclusao, quantidade, quantidade_real, formula_id, tamanho_batelada, pigma_conferido_em, pigma_conferido_por')
      .eq('marca', 'Pigma')
      .not('pigma_conferido_em', 'is', null)
      .is('pigma_concluido_em', null)
      .order('pigma_conferido_em', { ascending: true });

    if (error) {
      toast({ title: 'Erro ao carregar pendentes', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }

    const ops: OrdemPendente[] = data ?? [];
    setOrdens(ops);

    if (ops.length > 0) {
      const ids = ops.map(o => o.id);
      const { data: regData } = await (supabase as any)
        .from('registros_diarios')
        .select('id, ordem_id, registro_producao')
        .in('ordem_id', ids);
      const regMap: Record<string, any[]> = {};
      (regData ?? []).forEach((r: any) => {
        if (!regMap[r.ordem_id]) regMap[r.ordem_id] = [];
        regMap[r.ordem_id].push(r);
      });
      setRegistros(regMap);
    } else {
      setRegistros({});
    }

    setLoading(false);
  }, []);

  const fetchConcluidas = useCallback(async () => {
    setLoadingConcluidas(true);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const { data, error } = await (supabase as any)
      .from('ordens')
      .select('id, produto, marca, lote, data_conclusao, pigma_concluido_em, pigma_concluido_por, expedicao_baixada_em')
      .eq('marca', 'Pigma')
      .not('pigma_concluido_em', 'is', null)
      .gte('pigma_concluido_em', thirtyDaysAgo.toISOString())
      .order('pigma_concluido_em', { ascending: false });

    setLoadingConcluidas(false);
    if (error) {
      toast({ title: 'Erro ao carregar concluídas', description: error.message, variant: 'destructive' });
      return;
    }
    setOrdensConcluidas(data ?? []);
  }, []);

  useEffect(() => { fetchPendentes(); }, [fetchPendentes]);

  useEffect(() => {
    if (aba === 'concluidas') fetchConcluidas();
  }, [aba, fetchConcluidas]);

  // Realtime com debounce 1500 ms
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = (supabase as any)
      .channel(`pigma-realtime-${instanceId.current}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'ordens',
        filter: 'marca=eq.Pigma',
      }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          fetchPendentes();
          if (abaRef.current === 'concluidas') fetchConcluidas();
        }, 1500);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      (supabase as any).removeChannel(channel);
    };
  }, [fetchPendentes, fetchConcluidas]);

  // ── Fórmula lazy ──────────────────────────────────────────────────────────

  async function toggleFormula(op: OrdemPendente) {
    const { id } = op;
    if (expanded.has(id)) {
      setExpanded(prev => { const s = new Set(prev); s.delete(id); return s; });
      return;
    }
    setExpanded(prev => new Set([...prev, id]));
    if (formulaData[id] || !op.formula_id) return;

    setFormulaLoading(prev => new Set([...prev, id]));
    const { data, error } = await (supabase as any)
      .from('formulas')
      .select('sequencia, materia_prima, cod_mp, percentual')
      .eq('formula_id', op.formula_id)
      .order('sequencia', { ascending: true });
    setFormulaLoading(prev => { const s = new Set(prev); s.delete(id); return s; });

    if (error || !data) return;

    const base = op.tamanho_batelada ?? op.quantidade ?? 0;
    setFormulaData(prev => ({
      ...prev,
      [id]: (data as any[]).map(row => ({
        sequencia: row.sequencia,
        materia_prima: row.materia_prima,
        cod_mp: row.cod_mp ?? null,
        percentual: row.percentual,
        quantidade_kg: parseFloat(((row.percentual / 100) * base).toFixed(3)),
      })),
    }));
  }

  // ── Ações ─────────────────────────────────────────────────────────────────

  async function concluir(op: OrdemPendente) {
    setConcluindo(prev => new Set(prev).add(op.id));
    const { error } = await (supabase as any)
      .from('ordens')
      .update({
        pigma_concluido_em: new Date().toISOString(),
        pigma_concluido_por: perfilNome,
      })
      .eq('id', op.id);
    setConcluindo(prev => { const s = new Set(prev); s.delete(op.id); return s; });
    if (error) {
      toast({ title: 'Erro ao concluir', description: error.message, variant: 'destructive' });
      return;
    }
    setOrdens(prev => prev.filter(o => o.id !== op.id));
    toast({ title: `OP Lote ${op.lote} concluída pela Pigma` });
    setConfirmConcluir(null);
  }

  async function desfazer(op: OrdemConcluida) {
    setDesfazendo(prev => new Set(prev).add(op.id));
    const { error } = await (supabase as any)
      .from('ordens')
      .update({ pigma_concluido_em: null, pigma_concluido_por: null })
      .eq('id', op.id);
    setDesfazendo(prev => { const s = new Set(prev); s.delete(op.id); return s; });
    if (error) {
      toast({ title: 'Erro ao desfazer', description: error.message, variant: 'destructive' });
      return;
    }
    setOrdensConcluidas(prev => prev.filter(o => o.id !== op.id));
    toast({ title: `Conclusão da OP Lote ${op.lote} desfeita` });
    setConfirmDesfazer(null);
  }

  async function devolverParaExpedicao(op: OrdemPendente) {
    setDevolvendoExp(prev => new Set(prev).add(op.id));
    const { error } = await (supabase as any)
      .from('ordens')
      .update({ pigma_conferido_em: null, pigma_conferido_por: null })
      .eq('id', op.id);
    setDevolvendoExp(prev => { const s = new Set(prev); s.delete(op.id); return s; });
    if (error) {
      toast({ title: 'Erro ao devolver', description: error.message, variant: 'destructive' });
      return;
    }
    setOrdens(prev => prev.filter(o => o.id !== op.id));
    toast({ title: `OP Lote ${op.lote} devolvida para a Expedição` });
    setConfirmDevolverExp(null);
  }

  // ── Filtros ───────────────────────────────────────────────────────────────

  const concluidasFiltradas = ordensConcluidas.filter(op => {
    if (!buscaConcluidas.trim()) return true;
    return op.lote.toLowerCase().includes(buscaConcluidas.toLowerCase());
  });

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Package className="h-6 w-6 text-primary" />
          <div>
            <h2 className="text-xl font-bold">Pigma</h2>
            <p className="text-sm text-muted-foreground">
              {aba === 'pendentes'
                ? `${ordens.length} OP${ordens.length !== 1 ? 's' : ''} aguardando conclusão`
                : `Concluídas nos últimos 30 dias`}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => aba === 'pendentes' ? fetchPendentes() : fetchConcluidas()}
          className="gap-1.5"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </Button>
      </div>

      {/* Abas */}
      <div className="flex gap-1 border-b border-border">
        {(['pendentes', 'concluidas'] as const).map(t => (
          <button
            key={t}
            onClick={() => setAba(t)}
            className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px ${
              aba === t
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-foreground/30'
            }`}
          >
            {t === 'pendentes' ? 'Pendentes' : 'Concluídas'}
            {t === 'pendentes' && ordens.length > 0 && (
              <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-bold text-primary tabular-nums">
                {ordens.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── ABA: PENDENTES ── */}
      {aba === 'pendentes' && (
        <div className="space-y-4">
          {loading ? (
            <div className="flex items-center justify-center h-48">
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
            </div>
          ) : ordens.length === 0 ? (
            <div className="rounded-lg border bg-card py-14 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 text-green-500 mx-auto" />
              <p className="text-muted-foreground text-sm font-medium">Nenhuma OP aguardando conclusão da Pigma.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {ordens.map(op => {
                const regs = registros[op.id] ?? [];
                const linhas = calcEmbalagens(regs);
                const totalKg = linhas.reduce((s, l) => s + l.qty * l.peso, 0);
                const totalUnid = linhas.reduce((s, l) => s + l.qty, 0);
                const pesoFinal = calcPesoFinal(op, regs);
                const isExpanded = expanded.has(op.id);
                const fItems = formulaData[op.id] ?? [];
                const fLoading = formulaLoading.has(op.id);
                const totalPerc = fItems.reduce((s, i) => s + i.percentual, 0);
                const totalKgFormula = fItems.reduce((s, i) => s + i.quantidade_kg, 0);

                return (
                  <div key={op.id} className="rounded-xl border bg-card shadow-sm overflow-hidden">
                    <div className="p-4 space-y-3">

                      {/* Dados principais */}
                      <div className="flex items-start justify-between gap-4 flex-wrap">
                        <div className="space-y-2 min-w-0 flex-1">

                          {/* Lote + produto */}
                          <div className="flex items-center gap-3 flex-wrap">
                            <div className="flex flex-col items-center leading-none bg-primary/10 border border-primary/20 rounded-lg px-3 py-1.5 shrink-0">
                              <span className="text-[10px] font-semibold uppercase tracking-widest text-primary/70">Lote</span>
                              <span className="text-2xl font-black tracking-tight text-primary tabular-nums">{op.lote}</span>
                            </div>
                            <div className="space-y-0.5 min-w-0">
                              {op.marca && <MarcaBadge marca={op.marca} />}
                              <p className="font-bold text-base leading-tight">{op.produto}</p>
                              <p className="text-xs text-muted-foreground">
                                Liberada em{' '}
                                <span className="font-medium text-foreground">{fmtDataLonga(op.data_conclusao)}</span>
                              </p>
                            </div>
                          </div>

                          {/* Embalagens */}
                          {linhas.length > 0 ? (
                            <div className="text-xs space-y-0.5">
                              <p className="text-muted-foreground font-medium mb-1">Embalagens:</p>
                              {linhas.map(l => (
                                <p key={l.peso} className="font-mono pl-2">
                                  <span className="font-bold text-foreground">{l.qty}</span>
                                  <span className="text-muted-foreground"> × </span>
                                  <span className="font-bold text-foreground">{l.peso} kg</span>
                                </p>
                              ))}
                              <p className="pl-2 pt-1 mt-1 border-t border-green-200 dark:border-green-900 font-bold text-green-700 dark:text-green-400">
                                Total: {totalKg} kg
                                <span className="ml-2 font-normal text-muted-foreground">· {totalUnid} un.</span>
                              </p>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground italic">Sem registro de embalagens · {pesoFinal}</p>
                          )}

                          {/* Conferência */}
                          <p className="text-xs text-muted-foreground">
                            Conferido em{' '}
                            <span className="font-medium text-foreground">{fmtDataLonga(op.pigma_conferido_em)}</span>
                            {op.pigma_conferido_por && (
                              <> por <span className="font-medium text-foreground">{op.pigma_conferido_por}</span></>
                            )}
                          </p>
                        </div>

                        {/* Botões de ação */}
                        <div className="flex flex-col gap-2 shrink-0">
                          <Button
                            size="sm"
                            onClick={() => setConfirmConcluir(op)}
                            disabled={concluindo.has(op.id)}
                            className="gap-1.5 bg-green-600 hover:bg-green-700 text-white"
                          >
                            {concluindo.has(op.id)
                              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              : <CheckCircle2 className="h-3.5 w-3.5" />}
                            Concluído
                          </Button>
                          {papel === 'gestor' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmDevolverExp(op)}
                              disabled={devolvendoExp.has(op.id)}
                              className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                            >
                              {devolvendoExp.has(op.id)
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : <Undo2 className="h-3.5 w-3.5" />}
                              Devolver
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Toggle Fórmula */}
                      {op.formula_id && (
                        <button
                          onClick={() => toggleFormula(op)}
                          className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {isExpanded
                            ? <ChevronDown className="h-3.5 w-3.5" />
                            : <ChevronRight className="h-3.5 w-3.5" />}
                          Fórmula
                          {fLoading && <Loader2 className="h-3 w-3 animate-spin ml-1" />}
                        </button>
                      )}
                    </div>

                    {/* Seção Fórmula expandida */}
                    {isExpanded && op.formula_id && (
                      <div className="border-t bg-muted/30 px-4 py-3">
                        {fLoading ? (
                          <div className="flex items-center justify-center py-4">
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                          </div>
                        ) : fItems.length === 0 ? (
                          <p className="text-xs text-muted-foreground italic">Fórmula não encontrada.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b border-border/60">
                                  <th className="text-left pb-1.5 pr-3 font-semibold text-muted-foreground uppercase tracking-wide">Matéria-prima</th>
                                  <th className="text-left pb-1.5 pr-3 font-semibold text-muted-foreground uppercase tracking-wide">Código</th>
                                  <th className="text-right pb-1.5 pr-3 font-semibold text-muted-foreground uppercase tracking-wide">%</th>
                                  <th className="text-right pb-1.5 font-semibold text-muted-foreground uppercase tracking-wide">kg na OP</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/40">
                                {fItems.map((item, idx) => (
                                  <tr key={idx}>
                                    <td className="py-1 pr-3 font-medium">{item.materia_prima}</td>
                                    <td className="py-1 pr-3 font-mono text-muted-foreground">{item.cod_mp ?? '—'}</td>
                                    <td className="py-1 pr-3 text-right tabular-nums">{item.percentual.toFixed(2)}</td>
                                    <td className="py-1 text-right tabular-nums font-medium">{item.quantidade_kg.toFixed(3)}</td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="border-t border-border font-bold">
                                  <td className="pt-1.5 pr-3">Total</td>
                                  <td />
                                  <td className="pt-1.5 pr-3 text-right tabular-nums">{totalPerc.toFixed(2)}</td>
                                  <td className="pt-1.5 text-right tabular-nums text-green-700 dark:text-green-400">{totalKgFormula.toFixed(3)}</td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── ABA: CONCLUÍDAS ── */}
      {aba === 'concluidas' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={buscaConcluidas}
              onChange={e => setBuscaConcluidas(e.target.value)}
              placeholder="Buscar por lote..."
              className="pl-9"
            />
          </div>

          {loadingConcluidas ? (
            <div className="flex items-center justify-center h-48">
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
            </div>
          ) : concluidasFiltradas.length === 0 ? (
            <div className="rounded-lg border bg-card py-12 text-center text-muted-foreground text-sm">
              {buscaConcluidas ? 'Nenhuma OP encontrada.' : 'Nenhuma OP concluída nos últimos 30 dias.'}
            </div>
          ) : (
            <div className="rounded-xl border overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/50 border-b">
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground">Produto</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-24">Lote</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-40">Concluído em</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-36">Por</th>
                    {papel === 'gestor' && <th className="px-4 py-2.5 w-28" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {concluidasFiltradas.map(op => (
                    <tr key={op.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {op.marca && <MarcaBadge marca={op.marca} />}
                          <span className="font-medium">{op.produto}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-muted-foreground">{op.lote}</td>
                      <td className="px-4 py-2.5 text-muted-foreground tabular-nums">{fmtDataLonga(op.pigma_concluido_em)}</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{op.pigma_concluido_por ?? '—'}</td>
                      {papel === 'gestor' && (
                        <td className="px-4 py-2.5">
                          {!op.expedicao_baixada_em && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDesfazer(op)}
                              disabled={desfazendo.has(op.id)}
                              className="h-7 text-xs text-muted-foreground hover:text-destructive gap-1"
                            >
                              {desfazendo.has(op.id)
                                ? <Loader2 className="h-3 w-3 animate-spin" />
                                : <RotateCcw className="h-3 w-3" />}
                              Desfazer
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Dialog: Devolver para Expedição ── */}
      <AlertDialog open={!!confirmDevolverExp} onOpenChange={o => { if (!o) setConfirmDevolverExp(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Devolver para Expedição</AlertDialogTitle>
            <AlertDialogDescription>
              A OP <strong>Lote {confirmDevolverExp?.lote}</strong> voltará para a lista de pendentes da Expedição, aguardando nova conferência.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmDevolverExp) devolverParaExpedicao(confirmDevolverExp); }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            >
              Devolver
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Dialog: Confirmar Concluído ── */}
      <AlertDialog open={!!confirmConcluir} onOpenChange={o => { if (!o) setConfirmConcluir(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar conclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Confirma que a OP <strong>Lote {confirmConcluir?.lote}</strong> — {confirmConcluir?.produto} foi concluída pela Pigma?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmConcluir) concluir(confirmConcluir); }}
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              Confirmar Conclusão
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Dialog: Confirmar Desfazer ── */}
      <AlertDialog open={!!confirmDesfazer} onOpenChange={o => { if (!o) setConfirmDesfazer(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desfazer conclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Desfazer a conclusão da OP <strong>Lote {confirmDesfazer?.lote}</strong>? Ela voltará para a lista de pendentes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmDesfazer) desfazer(confirmDesfazer); }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            >
              Desfazer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
