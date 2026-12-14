import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrdensRealtimeSubscription } from '@/hooks/useOrdensRealtime';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import { MarcaBadge } from '@/components/MarcaBadge';
import { formatDataHora, calcEmbalagens } from '@/lib/utils';
import { Loader2, Search, Truck, RefreshCw, AlertTriangle, CheckCircle2, RotateCcw, Undo2, Clock, ClipboardCheck } from 'lucide-react';
import GeradorEtiqueta from '@/pages/GeradorEtiqueta';

const EXPEDICAO_INICIO = '2026-12-02';

type Aba = 'zc' | 'pigma' | 'baixadas' | 'etiqueta';
type FiltroBaixadas = 'todas' | 'zc' | 'pigma';

interface OrdemExp {
  id: string;
  produto: string;
  marca: string | null;
  lote: string;
  data_conclusao: string | null;
  quantidade: number | null;
  quantidade_real: number | null;
  motivo_reprovacao: string | null;
  pigma_conferido_em: string | null;
  pigma_conferido_por: string | null;
  pigma_concluido_em: string | null;
  pigma_concluido_por: string | null;
}

interface OrdemBaixada extends OrdemExp {
  expedicao_baixada_em: string;
  expedicao_baixada_por: string | null;
}

interface Props {
  perfilNome: string;
  papel: string;
}


const fmtData = formatDataHora;

// ── Componente ────────────────────────────────────────────────────────────────

export default function PainelExpedicao({ perfilNome, papel }: Props) {
  const [aba, setAba] = useState<Aba>('zc');
  const [ordens, setOrdens] = useState<OrdemExp[]>([]);
  const [ordensBaixadas, setOrdensBaixadas] = useState<OrdemBaixada[]>([]);
  const [registros, setRegistros] = useState<Record<string, any[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadingBaixadas, setLoadingBaixadas] = useState(false);
  const [busca, setBusca] = useState('');
  const [buscaBaixadas, setBuscaBaixadas] = useState('');
  const [filtroBaixadas, setFiltroBaixadas] = useState<FiltroBaixadas>('todas');
  const [confirmBaixar, setConfirmBaixar] = useState<OrdemExp | null>(null);
  const [baixando, setBaixando] = useState<Set<string>>(new Set());
  const [confirmDesfazer, setConfirmDesfazer] = useState<OrdemBaixada | null>(null);
  const [desfazendo, setDesfazendo] = useState<Set<string>>(new Set());
  const [confirmDevolver, setConfirmDevolver] = useState<OrdemExp | null>(null);
  const [motivoDevolver, setMotivoDevolver] = useState('');
  const [devolvendo, setDevolvendo] = useState(false);
  const [confirmConferido, setConfirmConferido] = useState<OrdemExp | null>(null);
  const [conferindo, setConferindo] = useState<Set<string>>(new Set());
  const [confirmDevolverPigma, setConfirmDevolverPigma] = useState<{ op: OrdemExp | OrdemBaixada; isBaixada: boolean } | null>(null);
  const [devolvendoPigma, setDevolvendoPigma] = useState(false);

  const instanceId = useRef(`exp-${Math.random().toString(36).slice(2)}`);
  const abaRef = useRef(aba);
  useEffect(() => { abaRef.current = aba; }, [aba]);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchPendentes = useCallback(async () => {
    const { data, error } = await (supabase as any)
      .from('ordens')
      .select('id, produto, marca, lote, data_conclusao, quantidade, quantidade_real, motivo_reprovacao, pigma_conferido_em, pigma_conferido_por, pigma_concluido_em, pigma_concluido_por')
      .eq('status', 'concluido')
      .is('expedicao_baixada_em', null)
      .or('eh_acerto.is.null,eh_acerto.eq.false')
      .or('controla_estoque.is.null,controla_estoque.eq.true')
      .gte('data_conclusao', EXPEDICAO_INICIO)
      .order('data_conclusao', { ascending: true });

    if (error) {
      toast({ title: 'Erro ao carregar expedições pendentes', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }

    const ops: OrdemExp[] = data ?? [];
    setOrdens(ops);

    if (ops.length > 0) {
      const ids = ops.map(o => o.id);
      const { data: regData } = await (supabase as any)
        .from('registros_diarios')
        .select('id, ordem_id, registro_producao')
        .in('ordem_id', ids)
        .eq('reprovado', false);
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

  const fetchBaixadas = useCallback(async () => {
    setLoadingBaixadas(true);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const { data, error } = await (supabase as any)
      .from('ordens')
      .select('id, produto, marca, lote, data_conclusao, quantidade, quantidade_real, motivo_reprovacao, expedicao_baixada_em, expedicao_baixada_por')
      .not('expedicao_baixada_em', 'is', null)
      .gte('expedicao_baixada_em', thirtyDaysAgo.toISOString())
      .order('expedicao_baixada_em', { ascending: false });
    setLoadingBaixadas(false);
    if (error) {
      toast({ title: 'Erro ao carregar baixadas', description: error.message, variant: 'destructive' });
      return;
    }
    setOrdensBaixadas(data ?? []);
  }, []);

  useEffect(() => { fetchPendentes(); }, [fetchPendentes]);

  useEffect(() => {
    if (aba === 'baixadas') fetchBaixadas();
  }, [aba, fetchBaixadas]);

  const fetchPendentesRef = useRef(fetchPendentes);
  fetchPendentesRef.current = fetchPendentes;
  const fetchBaixadasRef = useRef(fetchBaixadas);
  fetchBaixadasRef.current = fetchBaixadas;

  const expIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    expIdsRef.current = new Set(ordens.map((o: any) => o.id));
  }, [ordens]);

  const expDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOrdensRealtimeSubscription(
    (payload) => {
      if (payload.type === 'RESYNC') {
        if (expDebounceRef.current) clearTimeout(expDebounceRef.current);
        fetchPendentesRef.current();
        if (abaRef.current === 'baixadas') fetchBaixadasRef.current();
        return;
      }
      if (expDebounceRef.current) clearTimeout(expDebounceRef.current);
      expDebounceRef.current = setTimeout(() => {
        fetchPendentesRef.current();
        if (abaRef.current === 'baixadas') fetchBaixadasRef.current();
      }, 1500);
    },
    (payload) => {
      if (payload.eventType === 'DELETE') return true;
      const id = payload.new?.id ?? payload.old?.id;
      return payload.new?.status === 'concluido' || expIdsRef.current.has(id);
    },
  );

  // ── Ações ─────────────────────────────────────────────────────────────────

  async function baixar(op: OrdemExp) {
    setBaixando(prev => new Set(prev).add(op.id));
    const { error } = await (supabase as any).from('ordens')
      .update({ expedicao_baixada_em: new Date().toISOString(), expedicao_baixada_por: perfilNome })
      .eq('id', op.id);
    setBaixando(prev => { const s = new Set(prev); s.delete(op.id); return s; });
    if (error) { toast({ title: 'Erro ao baixar OP', description: error.message, variant: 'destructive' }); return; }
    setOrdens(prev => prev.filter(o => o.id !== op.id));
    toast({ title: `OP Lote ${op.lote} baixada com sucesso` });
  }

  async function conferir(op: OrdemExp) {
    setConferindo(prev => new Set(prev).add(op.id));
    const { error } = await (supabase as any).from('ordens')
      .update({ pigma_conferido_em: new Date().toISOString(), pigma_conferido_por: perfilNome })
      .eq('id', op.id);
    setConferindo(prev => { const s = new Set(prev); s.delete(op.id); return s; });
    if (error) { toast({ title: 'Erro ao registrar conferência', description: error.message, variant: 'destructive' }); return; }
    setOrdens(prev => prev.map(o => o.id === op.id
      ? { ...o, pigma_conferido_em: new Date().toISOString(), pigma_conferido_por: perfilNome } : o
    ));
    toast({ title: `OP Lote ${op.lote} conferida e enviada para a Pigma` });
    setConfirmConferido(null);
  }

  async function desfazer(op: OrdemBaixada) {
    setDesfazendo(prev => new Set(prev).add(op.id));
    const { error } = await (supabase as any).from('ordens')
      .update({ expedicao_baixada_em: null, expedicao_baixada_por: null })
      .eq('id', op.id);
    setDesfazendo(prev => { const s = new Set(prev); s.delete(op.id); return s; });
    if (error) { toast({ title: 'Erro ao desfazer baixa', description: error.message, variant: 'destructive' }); return; }
    setOrdensBaixadas(prev => prev.filter(o => o.id !== op.id));
    toast({ title: `Baixa da OP Lote ${op.lote} desfeita` });
    fetchPendentes();
  }

  async function devolverParaPigma(op: OrdemExp | OrdemBaixada, isBaixada: boolean) {
    setDevolvendoPigma(true);
    const updateData: Record<string, null> = { pigma_concluido_em: null, pigma_concluido_por: null };
    if (isBaixada) { updateData.expedicao_baixada_em = null; updateData.expedicao_baixada_por = null; }
    const { error } = await (supabase as any).from('ordens').update(updateData).eq('id', op.id);
    if (error) {
      toast({ title: 'Erro ao devolver para a Pigma', description: error.message, variant: 'destructive' });
      setDevolvendoPigma(false);
      return;
    }
    await (supabase as any).from('historico').insert({
      ordem_id: op.id, obs: `Devolvida para a Pigma por ${perfilNome}`, criado_por: perfilNome,
    });
    if (isBaixada) {
      setOrdensBaixadas(prev => prev.filter(o => o.id !== op.id));
      fetchPendentes();
    } else {
      setOrdens(prev => prev.map(o => o.id === op.id
        ? { ...o, pigma_concluido_em: null, pigma_concluido_por: null } : o
      ));
    }
    toast({ title: `OP Lote ${op.lote} devolvida para a Pigma` });
    setConfirmDevolverPigma(null);
    setDevolvendoPigma(false);
  }

  async function devolverParaLiberacao(op: OrdemExp) {
    setDevolvendo(true);
    try {
      const { estornarEstoqueOP } = await import('@/lib/estoqueUtils');
      await estornarEstoqueOP(op.id, perfilNome, motivoDevolver);
    } catch (err) {
      toast({ title: 'Erro no estorno', description: String(err), variant: 'destructive' });
      setDevolvendo(false);
      return;
    }
    const { error } = await (supabase as any).from('ordens')
      .update({ status: 'aguardando_liberacao', data_conclusao: null, expedicao_baixada_em: null, expedicao_baixada_por: null, pigma_conferido_em: null, pigma_conferido_por: null, pigma_concluido_em: null, pigma_concluido_por: null })
      .eq('id', op.id);
    if (error) { toast({ title: 'Erro ao atualizar status', description: error.message, variant: 'destructive' }); setDevolvendo(false); return; }
    await (supabase as any).from('historico').insert({
      ordem_id: op.id, status_anterior: 'concluido', status_novo: 'aguardando_liberacao',
      obs: `Devolvida pela expedição: ${motivoDevolver}`, criado_por: perfilNome,
    });
    setOrdens(prev => prev.filter(o => o.id !== op.id));
    toast({ title: `OP Lote ${op.lote} devolvida para liberação e matéria-prima estornada` });
    setConfirmDevolver(null);
    setMotivoDevolver('');
    setDevolvendo(false);
  }

  // ── Derivados ─────────────────────────────────────────────────────────────

  const ordensZC     = ordens.filter(o => o.marca !== 'Pigma');
  const ordensPigma  = ordens.filter(o => o.marca === 'Pigma');

  const q = busca.toLowerCase();
  const ordensZCFiltradas    = ordensZC.filter(o => !busca.trim() || o.lote.toLowerCase().includes(q) || o.produto.toLowerCase().includes(q));
  const ordensPigmaFiltradas = ordensPigma.filter(o => !busca.trim() || o.lote.toLowerCase().includes(q) || o.produto.toLowerCase().includes(q));

  const qB = buscaBaixadas.toLowerCase();
  const baixadasFiltradas = ordensBaixadas.filter(op => {
    if (filtroBaixadas === 'zc'    && op.marca === 'Pigma')  return false;
    if (filtroBaixadas === 'pigma' && op.marca !== 'Pigma')  return false;
    return !buscaBaixadas.trim() || op.lote.toLowerCase().includes(qB) || op.produto.toLowerCase().includes(qB);
  });

  // ── Render helpers ────────────────────────────────────────────────────────

  // Faixa lateral colorida via inset box-shadow (não desloca conteúdo)
  const stripeZC    = { boxShadow: 'inset 4px 0 0 0 #3b82f6' } as React.CSSProperties;
  const stripePigma = { boxShadow: 'inset 4px 0 0 0 #ec4899' } as React.CSSProperties;

  function renderCard(op: OrdemExp, stripe: React.CSSProperties) {
    const regs = registros[op.id] ?? [];
    const reprovada = !!op.motivo_reprovacao;
    const isPigma = op.marca === 'Pigma';
    const aguardandoPigma = isPigma && !!op.pigma_conferido_em && !op.pigma_concluido_em;
    const concluidoPigma  = isPigma && !!op.pigma_concluido_em;
    const semConferencia  = isPigma && !op.pigma_conferido_em;

    const linhas   = calcEmbalagens(regs);
    const totalKg  = linhas.reduce((s, l) => s + l.qty * l.peso, 0);
    const totalUnid = linhas.reduce((s, l) => s + l.qty, 0);

    return (
      <div
        key={op.id}
        style={stripe}
        className={`rounded-xl border bg-card p-4 space-y-3 shadow-sm ${
          aguardandoPigma
            ? 'border-amber-300 dark:border-amber-700 bg-amber-50/30 dark:bg-amber-950/10'
            : reprovada ? 'border-amber-300 dark:border-amber-700' : 'border-border'
        }`}
      >
        {/* Aviso reprovada */}
        {reprovada && (
          <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-amber-700 dark:text-amber-400">Questionar qualidade sobre entrar no semiacabado</p>
              <p className="text-xs text-amber-600 dark:text-amber-500">{op.motivo_reprovacao}</p>
            </div>
          </div>
        )}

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
                  Liberada em <span className="font-medium text-foreground">{fmtData(op.data_conclusao)}</span>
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
              <p className="text-xs text-muted-foreground italic">Sem registro de embalagens</p>
            )}

            {/* Pigma concluído: info */}
            {concluidoPigma && (
              <div className="flex items-center gap-1.5 text-xs text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900 rounded-md px-2 py-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Concluído pela Pigma em <span className="font-semibold">{fmtData(op.pigma_concluido_em)}</span>
                  {op.pigma_concluido_por && <> por <span className="font-semibold">{op.pigma_concluido_por}</span></>}
                </span>
              </div>
            )}
          </div>

          {/* Botões */}
          <div className="flex flex-col gap-2 shrink-0">

            {/* Aguardando Pigma */}
            {aguardandoPigma && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                Aguardando Pigma
              </div>
            )}
            {aguardandoPigma && papel === 'gestor' && (
              <Button size="sm" variant="outline"
                onClick={() => { setConfirmDevolver(op); setMotivoDevolver(''); }}
                className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              >
                <Undo2 className="h-3.5 w-3.5" />Devolver
              </Button>
            )}

            {/* Pigma: aguarda conferência */}
            {semConferencia && (
              <Button size="sm" onClick={() => setConfirmConferido(op)} disabled={conferindo.has(op.id)}
                className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
              >
                {conferindo.has(op.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardCheck className="h-3.5 w-3.5" />}
                Conferido
              </Button>
            )}
            {semConferencia && papel === 'gestor' && (
              <Button size="sm" variant="outline"
                onClick={() => { setConfirmDevolver(op); setMotivoDevolver(''); }}
                className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              >
                <Undo2 className="h-3.5 w-3.5" />Devolver
              </Button>
            )}

            {/* Pigma concluída: Baixar */}
            {concluidoPigma && (
              <Button size="sm" onClick={() => setConfirmBaixar(op)} disabled={baixando.has(op.id)}
                className="gap-1.5 bg-green-600 hover:bg-green-700 text-white"
              >
                {baixando.has(op.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Baixar
              </Button>
            )}
            {concluidoPigma && papel === 'gestor' && (
              <Button size="sm" variant="outline"
                onClick={() => setConfirmDevolverPigma({ op, isBaixada: false })}
                className="gap-1.5 text-pink-600 border-pink-300 hover:bg-pink-50 dark:border-pink-700 dark:hover:bg-pink-950/20"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Devolver para a Pigma
              </Button>
            )}
            {concluidoPigma && papel === 'gestor' && (
              <Button size="sm" variant="outline"
                onClick={() => { setConfirmDevolver(op); setMotivoDevolver(''); }}
                className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              >
                <Undo2 className="h-3.5 w-3.5" />Devolver
              </Button>
            )}

            {/* Não-Pigma: Baixar */}
            {!isPigma && (
              <Button size="sm" onClick={() => setConfirmBaixar(op)} disabled={baixando.has(op.id)}
                className="gap-1.5 bg-green-600 hover:bg-green-700 text-white"
              >
                {baixando.has(op.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Baixar
              </Button>
            )}
            {!isPigma && papel === 'gestor' && (
              <Button size="sm" variant="outline"
                onClick={() => { setConfirmDevolver(op); setMotivoDevolver(''); }}
                className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              >
                <Undo2 className="h-3.5 w-3.5" />Devolver
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── JSX ───────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Truck className="h-6 w-6 text-primary" />
          <div>
            <h2 className="text-xl font-bold">Expedição</h2>
            <p className="text-sm text-muted-foreground">
              {aba === 'zc'
                ? `${ordensZC.length} OP${ordensZC.length !== 1 ? 's' : ''} Zan Collor pendente${ordensZC.length !== 1 ? 's' : ''}`
                : aba === 'pigma'
                ? `${ordensPigma.length} OP${ordensPigma.length !== 1 ? 's' : ''} Pigma pendente${ordensPigma.length !== 1 ? 's' : ''}`
                : aba === 'baixadas'
                ? `${ordensBaixadas.length} OP${ordensBaixadas.length !== 1 ? 's' : ''} baixada${ordensBaixadas.length !== 1 ? 's' : ''} nos últimos 30 dias`
                : 'Gerador de etiqueta manual'}
            </p>
          </div>
        </div>
        {aba !== 'etiqueta' && (
          <Button variant="outline" size="sm"
            onClick={() => aba === 'baixadas' ? fetchBaixadas() : fetchPendentes()}
            className="gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" />Atualizar
          </Button>
        )}
      </div>

      {/* ── Abas ── */}
      <div className="flex gap-0 border-b border-border overflow-x-auto">

        {/* Zan Collor */}
        <button
          onClick={() => setAba('zc')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px whitespace-nowrap ${
            aba === 'zc'
              ? 'border-blue-600 text-blue-700 dark:text-blue-400'
              : 'border-transparent text-muted-foreground hover:text-blue-600 dark:hover:text-blue-400 hover:border-blue-300'
          }`}
        >
          Zan Collor
          {ordensZC.length > 0 && (
            <span className={`ml-1.5 inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${
              aba === 'zc'
                ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400'
                : 'bg-muted text-muted-foreground'
            }`}>
              {ordensZC.length}
            </span>
          )}
        </button>

        {/* Pigma */}
        <button
          onClick={() => setAba('pigma')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px whitespace-nowrap ${
            aba === 'pigma'
              ? 'border-pink-500 text-pink-600 dark:text-pink-400'
              : 'border-transparent text-muted-foreground hover:text-pink-500 dark:hover:text-pink-400 hover:border-pink-300'
          }`}
        >
          Pigma
          {ordensPigma.length > 0 && (
            <span className={`ml-1.5 inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${
              aba === 'pigma'
                ? 'bg-pink-100 dark:bg-pink-900/40 text-pink-600 dark:text-pink-400'
                : 'bg-muted text-muted-foreground'
            }`}>
              {ordensPigma.length}
            </span>
          )}
        </button>

        {/* Baixadas */}
        <button
          onClick={() => setAba('baixadas')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px whitespace-nowrap ${
            aba === 'baixadas'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground hover:border-foreground/30'
          }`}
        >
          Baixadas
        </button>

        {/* Gerador de Etiqueta */}
        <button
          onClick={() => setAba('etiqueta')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px whitespace-nowrap ${
            aba === 'etiqueta'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground hover:border-foreground/30'
          }`}
        >
          Gerador de Etiqueta
        </button>
      </div>

      {/* ── ABA: ZAN COLLOR ── */}
      {aba === 'zc' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={busca} onChange={e => setBusca(e.target.value)}
              placeholder="Buscar por lote ou produto..." className="pl-9" />
          </div>
          {loading ? (
            <div className="flex items-center justify-center h-48"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
          ) : ordensZCFiltradas.length === 0 ? (
            <div className="rounded-lg border bg-card py-14 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 text-green-500 mx-auto" />
              <p className="text-muted-foreground text-sm font-medium">
                {busca ? 'Nenhuma OP encontrada.' : 'Tudo certo — nenhuma OP Zan Collor pendente.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {ordensZCFiltradas.map(op => renderCard(op, stripeZC))}
            </div>
          )}
        </div>
      )}

      {/* ── ABA: PIGMA ── */}
      {aba === 'pigma' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={busca} onChange={e => setBusca(e.target.value)}
              placeholder="Buscar por lote ou produto..." className="pl-9" />
          </div>
          {loading ? (
            <div className="flex items-center justify-center h-48"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
          ) : ordensPigmaFiltradas.length === 0 ? (
            <div className="rounded-lg border bg-card py-14 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 text-green-500 mx-auto" />
              <p className="text-muted-foreground text-sm font-medium">
                {busca ? 'Nenhuma OP encontrada.' : 'Tudo certo — nenhuma OP Pigma pendente.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {ordensPigmaFiltradas.map(op => renderCard(op, stripePigma))}
            </div>
          )}
        </div>
      )}

      {/* ── ABA: BAIXADAS ── */}
      {aba === 'baixadas' && (
        <div className="space-y-4">

          {/* Busca + filtro de marca */}
          <div className="flex flex-wrap gap-3 items-center">
            <div className="relative max-w-sm flex-1 min-w-48">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={buscaBaixadas} onChange={e => setBuscaBaixadas(e.target.value)}
                placeholder="Buscar por lote ou produto..." className="pl-9" />
            </div>
            <div className="flex gap-1 rounded-lg border border-border p-0.5 bg-muted/40 text-xs font-semibold">
              {(['todas', 'zc', 'pigma'] as FiltroBaixadas[]).map(f => (
                <button
                  key={f}
                  onClick={() => setFiltroBaixadas(f)}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    filtroBaixadas === f
                      ? f === 'zc'    ? 'bg-white dark:bg-zinc-800 text-blue-700 dark:text-blue-400 shadow-sm'
                      : f === 'pigma' ? 'bg-white dark:bg-zinc-800 text-pink-600 dark:text-pink-400 shadow-sm'
                      :                 'bg-white dark:bg-zinc-800 text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {f === 'todas' ? 'Todas' : f === 'zc' ? 'Zan Collor' : 'Pigma'}
                </button>
              ))}
            </div>
          </div>

          {loadingBaixadas ? (
            <div className="flex items-center justify-center h-48"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
          ) : baixadasFiltradas.length === 0 ? (
            <div className="rounded-lg border bg-card py-12 text-center text-muted-foreground text-sm">
              {buscaBaixadas ? 'Nenhuma OP encontrada.' : 'Nenhuma OP baixada nos últimos 30 dias.'}
            </div>
          ) : (
            <div className="rounded-xl border overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/50 border-b">
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground">Produto</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-24">Lote</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-40">Baixada em</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-36">Por</th>
                    {papel === 'gestor' && <th className="px-4 py-2.5 w-24" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {baixadasFiltradas.map(op => {
                    const isRowPigma = op.marca === 'Pigma';
                    return (
                      <tr key={op.id} className="hover:bg-muted/30 transition-colors"
                        style={{ boxShadow: isRowPigma ? 'inset 3px 0 0 0 #ec4899' : 'inset 3px 0 0 0 #3b82f6' }}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            {op.marca && <MarcaBadge marca={op.marca} />}
                            <span className="font-medium">{op.produto}</span>
                            {op.motivo_reprovacao && (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" title={`Reprovada: ${op.motivo_reprovacao}`} />
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-muted-foreground">{op.lote}</td>
                        <td className="px-4 py-2.5 text-muted-foreground tabular-nums">{fmtData(op.expedicao_baixada_em)}</td>
                        <td className="px-4 py-2.5 text-muted-foreground">{op.expedicao_baixada_por ?? '—'}</td>
                        {papel === 'gestor' && (
                          <td className="px-4 py-2.5">
                            {isRowPigma ? (
                              <Button size="sm" variant="ghost"
                                onClick={() => setConfirmDevolverPigma({ op, isBaixada: true })}
                                className="h-7 text-xs text-muted-foreground hover:text-pink-600 gap-1 whitespace-nowrap"
                              >
                                <RotateCcw className="h-3 w-3" /> Dev. Pigma
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost"
                                onClick={() => setConfirmDesfazer(op)}
                                disabled={desfazendo.has(op.id)}
                                className="h-7 text-xs text-muted-foreground hover:text-destructive gap-1"
                              >
                                {desfazendo.has(op.id) ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                                Desfazer
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── ABA: GERADOR DE ETIQUETA ── */}
      {aba === 'etiqueta' && <GeradorEtiqueta />}

      {/* ── Dialog: Confirmar Conferido (Pigma) ── */}
      <AlertDialog open={!!confirmConferido} onOpenChange={o => { if (!o) setConfirmConferido(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar conferência</AlertDialogTitle>
            <AlertDialogDescription>
              Confirma que a OP <strong>Lote {confirmConferido?.lote}</strong> — {confirmConferido?.produto} foi conferida e será enviada para o painel da Pigma?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmConferido) conferir(confirmConferido); }}
              className="bg-blue-600 hover:bg-blue-700 text-white">
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Dialog: Confirmar Baixa ── */}
      <AlertDialog open={!!confirmBaixar} onOpenChange={o => { if (!o) setConfirmBaixar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar baixa no TID</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                {confirmBaixar?.motivo_reprovacao && (
                  <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2.5">
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-amber-700 dark:text-amber-400">Questionar qualidade sobre entrar no semiacabado</p>
                      <p className="text-xs text-amber-600 dark:text-amber-500">{confirmBaixar.motivo_reprovacao}</p>
                    </div>
                  </div>
                )}
                <p className="text-sm">
                  Confirma que a OP <strong>Lote {confirmBaixar?.lote}</strong> — {confirmBaixar?.produto} foi baixada no TID?
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmBaixar) baixar(confirmBaixar); setConfirmBaixar(null); }}
              className="bg-green-600 hover:bg-green-700 text-white">
              Confirmar Baixa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Dialog: Confirmar Desfazer ── */}
      <AlertDialog open={!!confirmDesfazer} onOpenChange={o => { if (!o) setConfirmDesfazer(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desfazer baixa</AlertDialogTitle>
            <AlertDialogDescription>
              Desfazer a baixa da OP <strong>Lote {confirmDesfazer?.lote}</strong>? Ela voltará para a lista de pendentes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmDesfazer) desfazer(confirmDesfazer); setConfirmDesfazer(null); }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground">
              Desfazer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Dialog: Devolver para a Pigma ── */}
      <AlertDialog open={!!confirmDevolverPigma} onOpenChange={o => { if (!o) setConfirmDevolverPigma(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Devolver para a Pigma</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  Devolver o lote <strong>{confirmDevolverPigma?.op.lote}</strong> para a Pigma? A conclusão da Pigma será desfeita.
                </p>
                {confirmDevolverPigma?.isBaixada && (
                  <div className="rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 px-3 py-2">
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      A baixa da Expedição também será desfeita. Lembre de estornar no TID, se já foi baixado lá.
                    </p>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmDevolverPigma) devolverParaPigma(confirmDevolverPigma.op, confirmDevolverPigma.isBaixada); }}
              className="bg-pink-600 hover:bg-pink-700 text-white"
            >
              {devolvendoPigma && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Devolver
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Dialog: Devolver para liberação ── */}
      <Dialog open={!!confirmDevolver} onOpenChange={o => { if (!o) { setConfirmDevolver(null); setMotivoDevolver(''); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Devolver para liberação</DialogTitle>
            <DialogDescription>
              A OP <strong>Lote {confirmDevolver?.lote}</strong> voltará para a Liberação e a matéria-prima baixada será estornada no estoque. Informe o motivo para confirmar.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Textarea value={motivoDevolver} onChange={e => setMotivoDevolver(e.target.value)}
              placeholder="Motivo da devolução..." className="resize-none" rows={3} autoFocus />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setConfirmDevolver(null); setMotivoDevolver(''); }}>Cancelar</Button>
            <Button variant="destructive" disabled={!motivoDevolver.trim() || devolvendo}
              onClick={() => { if (confirmDevolver) devolverParaLiberacao(confirmDevolver); }}>
              {devolvendo ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Confirmar devolução
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
