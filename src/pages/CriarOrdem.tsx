import { useState, useEffect, useCallback, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { toast } from '@/hooks/use-toast';
import { Save, Loader2, Search, AlertTriangle, PackageSearch, Copy, Info, Sparkles } from 'lucide-react';
import { useFormula } from '@/hooks/useFormula';
import { formatKg, cn } from '@/lib/utils';
import { compararFormulas, type ResultadoComparacao } from '@/lib/compararFormulas';
import { ComparatorPanel } from '@/components/ComparatorPanel';
import { verificarEstoqueOP, inferirMarcaFormula, type MpFaltante } from '@/lib/estoqueUtils';
import { isLoteBloqueado } from '@/lib/lotesBloqueados';
import { useAuth } from '@/hooks/useAuth';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface LoteDisponivel {
  lote: number;
  produto: string;
  quantidade: number;
  formula_id: string | null;
}

interface SdrAlerta {
  id: string;
  codigo: string;
  produto_origem: string | null;
  quantidade_material: number;
  quantidade_utilizada: number | null;
  percentual_reaproveitado: number | null;
  criado_em: string;
}

interface AcertoEnriquecido {
  id: string;
  cod_tid: string;
  materia_prima: string;
  quantidade_kg: number;
  observacao: string | null;
  acerto_lote: string | null;
  data_retirada: string;
  // enriquecimento calculado
  op_quantidade: number | null;
  na_formula: boolean;
  pct_base: number | null;
  kg_base: number | null;
  pct_real: number | null;
  kg_real: number | null;
}

function calcProducaoSdr(sdr: SdrAlerta): number | null {
  const qtd = sdr.quantidade_utilizada ?? sdr.quantidade_material;
  const pct = sdr.percentual_reaproveitado;
  if (!pct || pct <= 0 || !qtd || qtd <= 0) return null;
  return qtd / (pct / 100);
}

function diasParado(iso: string): number {
  const d = new Date(iso.includes('T') ? iso : iso + 'T00:00:00Z');
  return Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
}


const ordemSchema = z.object({
  lote: z.string().trim().min(1, 'Lote é obrigatório').max(50),
  produto: z.string().trim().min(1, 'Produto é obrigatório').max(200),
  quantidade: z.coerce.number().positive('Quantidade deve ser positiva').max(999999),
  marca: z.string().min(1, 'Selecione a marca'),
});

type OrdemFormValues = z.infer<typeof ordemSchema>;


interface CriarOrdemProps {
  prefillLote?: number;
  onPrefillConsumed?: () => void;
}

export default function CriarOrdem({ prefillLote, onPrefillConsumed }: CriarOrdemProps = {}) {
  const { perfil } = useAuth();
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false); // guard síncrono contra double-submit
  const comparatorRanForRef = useRef<string | null>(null);
  const acertosRanForRef = useRef<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [loteEncontrado, setLoteEncontrado] = useState<boolean | null>(null);
  const [loteJaTemOP, setLoteJaTemOP] = useState(false);
  const [semFormula, setSemFormula] = useState(false);
  const [formulaId, setFormulaId] = useState<string | null>(null);
  const [tamanhoBatelada, setTamanhoBatelada] = useState<number | null>(null);
  const [obsItems, setObsItems] = useState([
    { qty: '', mp: '' },
    { qty: '', mp: '' },
    { qty: '', mp: '' },
    { qty: '', mp: '' },
  ]);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [tipoOp, setTipoOp] = useState<'venda' | 'estoque'>('venda');
  const [requerMistura, setRequerMistura] = useState(true);
  const [controlaEstoque, setControlaEstoque] = useState(true);
  const [confirmSemBaixaOpen, setConfirmSemBaixaOpen] = useState(false);
  const [valuesSemBaixa, setValuesSemBaixa] = useState<OrdemFormValues | null>(null);
  const [orientacoes, setOrientacoes] = useState('');
  const [dataEmissao, setDataEmissao] = useState<string>(new Date().toISOString().split("T")[0]);
  const [lotesDisponiveis, setLotesDisponiveis] = useState<LoteDisponivel[]>([]);
  const [loadingLotes, setLoadingLotes] = useState(false);
  const [marcaPorFormula, setMarcaPorFormula] = useState<Map<string, 'Pigma' | 'Zan Collor' | null>>(new Map());
  const [buscaLote, setBuscaLote] = useState('');
  const [comparator, setComparator] = useState<ResultadoComparacao | null>(null);
  const [comparatorLoading, setComparatorLoading] = useState(false);
  const [sdrsAlerta, setSdrsAlerta] = useState<SdrAlerta[]>([]);
  const [acertosEnriquecidos, setAcertosEnriquecidos] = useState<AcertoEnriquecido[]>([]);
  const [mpsFaltantes, setMpsFaltantes] = useState<MpFaltante[] | null>(null);
  const [valuesParaForcar, setValuesParaForcar] = useState<OrdemFormValues | null>(null);

  const { itens, loading: loadingFormula, error: erroFormula, setQuantidade, setItens } = useFormula(formulaId, tamanhoBatelada);
  const [itensSdrId, setItensSdrId] = useState<string | null>(null);
  const [copiandoSdr, setCopiandoSdr] = useState(false);
  const marcaSugeridaRef = useRef(false);

  const form = useForm<OrdemFormValues>({
    resolver: zodResolver(ordemSchema),
    defaultValues: { lote: '', produto: '', quantidade: 0, marca: '' },
  });

  const fetchLotesDisponiveis = useCallback(async () => {
    setLoadingLotes(true);
    // 1) Busca apenas os lotes em aberto (inclui formula_id para inferir marca)
    const { data: lotes } = await (supabase as any)
      .from('cadastro_lotes')
      .select('lote, produto, quantidade, formula_id')
      .eq('status', 'Em Aberto')
      .order('lote', { ascending: true });

    if (!lotes || lotes.length === 0) {
      setLotesDisponiveis([]);
      setMarcaPorFormula(new Map());
      setLoadingLotes(false);
      return;
    }

    // 2) Busca ordens filtradas somente pelos lotes em aberto (query pequena)
    const loteStrs = (lotes as any[]).map((l) => String(l.lote));
    const { data: ordensExistentes } = await (supabase as any)
      .from('ordens')
      .select('lote')
      .in('lote', loteStrs);

    const lotesComOP = new Set((ordensExistentes ?? []).map((o: any) => String(o.lote)));
    const lotesFinais = (lotes as any[]).filter((l) => !lotesComOP.has(String(l.lote)) && !isLoteBloqueado(Number(l.lote)));
    setLotesDisponiveis(lotesFinais);

    // 3) Inferir marca de todos os lotes de uma vez (3 queries fixas, sem loop)
    const formulaIds = [...new Set(
      lotesFinais.map((l: any) => l.formula_id).filter(Boolean),
    )] as string[];

    if (formulaIds.length === 0) {
      setMarcaPorFormula(new Map());
      setLoadingLotes(false);
      return;
    }

    // Query 3: todos os cod_mp das fórmulas envolvidas de uma vez
    const { data: formulaItens } = await (supabase as any)
      .from('formulas')
      .select('formula_id, cod_mp')
      .in('formula_id', formulaIds);

    // Agrupa cod_mp por formula_id
    const codsPorFormula = new Map<string, string[]>();
    for (const row of (formulaItens ?? []) as any[]) {
      if (!row.formula_id || !row.cod_mp) continue;
      const arr = codsPorFormula.get(row.formula_id) ?? [];
      arr.push(String(row.cod_mp));
      codsPorFormula.set(row.formula_id, arr);
    }

    const todosCods = [...new Set([...codsPorFormula.values()].flat())];

    if (todosCods.length === 0) {
      setMarcaPorFormula(new Map());
      setLoadingLotes(false);
      return;
    }

    // Queries 4+5 em paralelo: descobre quais cods são ZC e quais são PG
    const [{ data: zcData }, { data: pgData }] = await Promise.all([
      (supabase as any).from('estoque_mp').select('cod_tid').in('cod_tid', todosCods),
      (supabase as any).from('estoque_mp_pg').select('cod_pg').in('cod_pg', todosCods),
    ]);

    const codsZC = new Set((zcData ?? []).map((r: any) => String(r.cod_tid)));
    const codsPG = new Set((pgData ?? []).map((r: any) => String(r.cod_pg)));

    // Classifica cada formula_id em memória
    const mapa = new Map<string, 'Pigma' | 'Zan Collor' | null>();
    for (const [fid, cods] of codsPorFormula.entries()) {
      let temZC = false;
      let temPG = false;
      for (const cod of cods) {
        if (codsZC.has(cod)) temZC = true;
        if (codsPG.has(cod)) temPG = true;
      }
      if (temZC && !temPG) mapa.set(fid, 'Zan Collor');
      else if (temPG && !temZC) mapa.set(fid, 'Pigma');
      else mapa.set(fid, null);
    }
    setMarcaPorFormula(mapa);
    setLoadingLotes(false);
  }, []);

  useEffect(() => { fetchLotesDisponiveis(); }, [fetchLotesDisponiveis]);

  const buscarLote = useCallback(async (loteOverride?: number) => {
    const loteStr = loteOverride !== undefined ? String(loteOverride) : form.getValues('lote').trim();
    const loteNum = Number(loteStr.replace(/\./g, ''));
    if (!loteStr || isNaN(loteNum) || loteNum <= 0) return;
    if (loteOverride !== undefined) form.setValue('lote', loteStr);

    marcaSugeridaRef.current = false;
    form.setValue('marca', '');

    setBuscando(true);
    setLoteEncontrado(null);
    setLoteJaTemOP(false);
    setSemFormula(false);
    setNomes({});
    setComparator(null);
    setComparatorLoading(false);
    setSdrsAlerta([]);
    setAcertosEnriquecidos([]);
    setItensSdrId(null);

    const [{ data, error }, { data: ordemExistente }] = await Promise.all([
      (supabase as any).from('cadastro_lotes').select('*').eq('lote', loteNum).maybeSingle(),
      supabase.from('ordens').select('id').eq('lote', loteStr).maybeSingle(),
    ]);

    setBuscando(false);

    if (ordemExistente) {
      setLoteEncontrado(false);
      setLoteJaTemOP(true);
      toast({ title: 'Este lote já possui uma OP criada.', variant: 'destructive' });
      return;
    }

    if (error || !data) {
      setLoteEncontrado(false);
toast({ title: 'Lote não encontrado no cadastro', variant: 'destructive' });
      return;
    }

    form.setValue('produto', data.produto);
    form.setValue('quantidade', data.quantidade);
    setFormulaId(data.formula_id ?? null);
    setTamanhoBatelada(data.tamanho_batelada ?? null);
    setSemFormula(!data.formula_id);
    setOrientacoes(''); // será preenchido pelo useEffect abaixo
    setLoteEncontrado(true);

    toast({ title: 'Lote encontrado!', description: data.produto });
    onPrefillConsumed?.();
  }, [form, onPrefillConsumed]);

  useEffect(() => {
    if (prefillLote) buscarLote(prefillLote);
  }, [prefillLote, buscarLote]);

  // ── Orientações: carrega em paralelo com os demais efeitos ───────────────
  useEffect(() => {
    if (!formulaId || loteEncontrado !== true) { setOrientacoes(''); return; }
    supabase
      .from('formulas')
      .select('orientacoes')
      .eq('id', formulaId)
      .single()
      .then(({ data }) => setOrientacoes((data as any)?.orientacoes ?? ''));
  }, [formulaId, loteEncontrado]);

  // ── Sugestão automática de marca ─────────────────────────────────────────
  useEffect(() => {
    if (!formulaId || loteEncontrado !== true) return;
    // Aguarda useFormula terminar quando tamanhoBatelada está definido
    if (tamanhoBatelada && itens.length === 0) return;
    if (marcaSugeridaRef.current) return; // já sugeriu para este lote — não sobrescreve
    inferirMarcaFormula(formulaId, itens.length > 0 ? itens : undefined).then((marca) => {
      if (!marca) return; // mista ou sem MPs no estoque — deixa em branco
      if (marcaSugeridaRef.current) return; // usuário definiu durante a query
      if (form.getValues('marca')) return; // usuário definiu durante a query (race condition)
      form.setValue('marca', marca);
      marcaSugeridaRef.current = true;
    });
  }, [formulaId, loteEncontrado, tamanhoBatelada, itens, form]);

  // ── Comparador TID × Excel ────────────────────────────────────────────────
  const runComparison = useCallback(async (
    fid: string,
    preloadedTidItens?: { cod_mp: string | null; materia_prima: string; percentual: number }[],
  ) => {
    setComparatorLoading(true);
    setComparator(null);
    try {
      const resultado = await compararFormulas(fid, preloadedTidItens);
      setComparator(resultado);
    } catch {
      // falha silenciosa — não bloqueia a OP
    } finally {
      setComparatorLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!formulaId || loteEncontrado !== true) {
      comparatorRanForRef.current = null;
      return;
    }
    // Aguarda useFormula terminar quando tamanhoBatelada está definido
    if (tamanhoBatelada && itens.length === 0) return;
    if (comparatorRanForRef.current === formulaId) return;
    comparatorRanForRef.current = formulaId;
    runComparison(formulaId, itens.length > 0 ? itens : undefined);
  }, [formulaId, loteEncontrado, tamanhoBatelada, itens, runComparison]);

  // ── Copiar fórmula do SDR ────────────────────────────────────────────────
  const copiarFormulaSdr = useCallback(async (sdr: SdrAlerta) => {
    if (itens.length > 0 && !window.confirm('Isso vai substituir a fórmula atual da OP. Continuar?')) return;

    setCopiandoSdr(true);
    console.log('[copiarFormulaSdr] buscando itens para reaproveitamento_id:', sdr.id, '| SDR:', sdr.codigo);
    const { data: itensData, error } = await (supabase as any)
      .from('reaproveitamentos_itens')
      .select('id, sequencia, materia_prima, cod_tid, percentual, eh_reaproveitado')
      .eq('reaproveitamento_id', sdr.id)
      .order('sequencia', { ascending: true });
    setCopiandoSdr(false);
    console.log('[copiarFormulaSdr] resultado — itens encontrados:', itensData?.length ?? 0, '| erro:', error?.message ?? null);

    if (error) {
      toast({ title: 'Erro ao buscar fórmula do SDR', description: error.message, variant: 'destructive' });
      return;
    }

    const batelada = tamanhoBatelada ?? 0;
    const novosItens: import('@/hooks/useFormula').FormulaItem[] = [];

    // Origens reaproveitadas — fonte da verdade: reaproveitamentos_materiais (suporta múltiplas origens)
    const { data: materiaisData } = await (supabase as any)
      .from('reaproveitamentos_materiais')
      .select('produto_origem, percentual_reaproveitado, sequencia')
      .eq('reaproveitamento_id', sdr.id)
      .order('sequencia', { ascending: true });

    for (const mat of (materiaisData ?? [])) {
      if (!mat.percentual_reaproveitado || mat.percentual_reaproveitado <= 0) continue;
      novosItens.push({
        id: `sdr-mat-${sdr.id}-${mat.sequencia}`,
        sequencia: 0,
        materia_prima: mat.produto_origem?.trim() || 'Material reaproveitado',
        fornecedor: null,
        unidade: null,
        percentual: mat.percentual_reaproveitado,
        quantidade_kg: parseFloat(((mat.percentual_reaproveitado / 100) * batelada).toFixed(3)),
      });
    }

    // Itens de MP nova (eh_reaproveitado=false)
    for (const item of (itensData ?? [])) {
      if (item.eh_reaproveitado) continue;
      novosItens.push({
        id: `sdr-item-${item.id}`,
        sequencia: item.sequencia,
        materia_prima: item.materia_prima,
        fornecedor: null,
        unidade: null,
        percentual: item.percentual,
        quantidade_kg: parseFloat(((item.percentual / 100) * batelada).toFixed(3)),
      });
    }

    if (novosItens.length === 0) {
      toast({ title: 'SDR sem fórmula cadastrada', description: `${sdr.codigo} não possui origens nem itens de MP.`, variant: 'destructive' });
      return;
    }

    setItens(novosItens);
    setNomes({});
    setItensSdrId(sdr.id);
    toast({ title: `Fórmula copiada`, description: `${novosItens.length} item(s) do ${sdr.codigo} aplicados à OP.` });
  }, [itens.length, tamanhoBatelada, setItens]);

  useEffect(() => {
    if (!formulaId || loteEncontrado !== true) { setSdrsAlerta([]); return; }
    (supabase as any)
      .from('reaproveitamentos')
      .select('id, codigo, produto_origem, quantidade_material, quantidade_utilizada, percentual_reaproveitado, criado_em')
      .eq('formula_id_destino', formulaId)
      .eq('status', 'pendente')
      .order('criado_em', { ascending: true })
      .then(({ data }: any) => setSdrsAlerta(data ?? []));
  }, [formulaId, loteEncontrado]);

  useEffect(() => {
    if (!formulaId || loteEncontrado !== true) {
      setAcertosEnriquecidos([]);
      acertosRanForRef.current = null;
      return;
    }
    // Aguarda useFormula terminar quando tamanhoBatelada está definido
    if (tamanhoBatelada && itens.length === 0) return;
    if (acertosRanForRef.current === formulaId) return;
    acertosRanForRef.current = formulaId;

    const formulaItensSnap = itens.length > 0 ? itens : null;
    let cancelled = false;
    (async () => {
      // 1. Acertos para esta fórmula
      const { data: acertosRaw } = await (supabase as any)
        .from('consumo_mp')
        .select('id, cod_tid, materia_prima, quantidade_kg, observacao, acerto_lote, data_retirada')
        .eq('eh_acerto', true)
        .eq('acerto_formula_id', formulaId)
        .order('data_retirada', { ascending: false })
        .limit(20);

      if (cancelled) return;
      if (!acertosRaw || acertosRaw.length === 0) { setAcertosEnriquecidos([]); return; }

      const lotes = [...new Set((acertosRaw as any[]).map((a: any) => a.acerto_lote).filter(Boolean))];

      const [formulaItensResult, ordensResult] = await Promise.all([
        // Usa itens já carregados em memória; só vai ao banco se useFormula não carregou
        formulaItensSnap
          ? Promise.resolve({ data: formulaItensSnap })
          : supabase.from('formulas').select('cod_mp, materia_prima, percentual').eq('formula_id', formulaId),
        lotes.length > 0
          ? supabase.from('ordens').select('lote, quantidade').in('lote', lotes)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      if (cancelled) return;

      const formulaItens = (formulaItensResult.data ?? []) as { cod_mp: string; materia_prima: string; percentual: number }[];

      const opQtdMap = new Map<string, number>();
      for (const o of (ordensResult.data ?? [])) opQtdMap.set(String(o.lote), (o as any).quantidade);

      // Enriquecer cada acerto
      const enriched: AcertoEnriquecido[] = (acertosRaw as any[]).map((ac) => {
        // Tentar casar por cod_mp (TID) diretamente, depois por nome
        let matched = ac.cod_tid ? formulaItens.find(i => i.cod_mp === ac.cod_tid) : undefined;
        if (!matched) {
          const desc = (ac.materia_prima as string).toLowerCase().trim();
          matched = formulaItens.find(i => i.materia_prima.toLowerCase().trim() === desc)
                 ?? formulaItens.find(i => {
                   const fm = i.materia_prima.toLowerCase().trim();
                   return fm.includes(desc.slice(0, 8)) || desc.includes(fm.slice(0, 8));
                 });
        }

        const op_quantidade = ac.acerto_lote ? opQtdMap.get(String(ac.acerto_lote)) ?? null : null;
        const podeCalc = matched && op_quantidade && op_quantidade > 0;

        if (!podeCalc) {
          return { ...ac, op_quantidade, na_formula: !!matched, pct_base: null, kg_base: null, pct_real: null, kg_real: null };
        }

        const pct_base = matched!.percentual;
        const kg_base = (pct_base / 100) * op_quantidade!;
        const kg_real = kg_base + ac.quantidade_kg;
        const pct_real = (kg_real / op_quantidade!) * 100;
        return { ...ac, op_quantidade, na_formula: true, pct_base, kg_base, pct_real, kg_real };
      });

      if (!cancelled) setAcertosEnriquecidos(enriched);
    })();
    return () => { cancelled = true; };
  }, [formulaId, loteEncontrado, tamanhoBatelada, itens]);

  const criarOrdem = async (values: OrdemFormValues) => {
    // saving já foi setado em onSubmit — não setar aqui para evitar duplicação
    const { data: novaOrdem, error } = await supabase
      .from('ordens')
      .insert({
        lote: values.lote,
        produto: values.produto,
        quantidade: values.quantidade,
        status: 'pre_programacao',
        formula_id: formulaId,
        tamanho_batelada: tamanhoBatelada,
        marca: values.marca || null,
        tipo_op: tipoOp,
        obs: (() => {
          const filled = obsItems
            .filter((r) => r.mp.trim() || r.qty.trim())
            .map((r) => ({ qty: parseInt(r.qty) || 0, mp: r.mp.trim() }));
          return filled.length > 0 ? JSON.stringify(filled) : null;
        })(),
        requer_mistura: requerMistura,
        orientacoes: orientacoes.trim() || null,
        data_emissao: dataEmissao || null,
        reaproveitamento_id: itensSdrId ?? null,
        controla_estoque: controlaEstoque,
      } as any)
      .select()
      .single();

    if (error || !novaOrdem) {
      toast({ title: 'Erro ao salvar', description: error?.message, variant: 'destructive' });
      return;
    }

    const ordemId = (novaOrdem as any).id;
    const loteNum = Number(values.lote.replace(/\./g, ''));

    // Tudo que não bloqueia o UX roda em paralelo após o insert
    await Promise.all([
      // Atualiza orientações na tabela formulas para futuras OPs
      formulaId
        ? supabase.from('formulas').update({ orientacoes: orientacoes.trim() || null } as any).eq('id', formulaId)
        : Promise.resolve(),

      // Salva itens customizados da fórmula (quando gestor ajustou quantidades)
      itens.length > 0
        ? supabase.from('ordens_formula').insert(
            itens.map((item) => ({
              ordem_id: ordemId,
              sequencia: item.sequencia,
              materia_prima: nomes[item.id] ?? item.materia_prima,
              quantidade_kg: item.quantidade_kg,
            }))
          )
        : Promise.resolve(),

      // Sincroniza data_emissao no cadastro_lotes
      loteNum > 0 && dataEmissao
        ? (supabase as any).from('cadastro_lotes').update({ data_emissao: dataEmissao }).eq('lote', loteNum)
        : Promise.resolve(),
    ]);

    toast({ title: 'Ordem criada com sucesso! Acesse Pré-Programação para datá-la.' });
    // Remove o lote da lista local — evita 5 queries de refresh
    if (loteNum > 0) setLotesDisponiveis((prev) => prev.filter((l) => l.lote !== loteNum));
    form.reset({ lote: '', produto: '', quantidade: 0, marca: '' });
    setLoteEncontrado(null);
    setFormulaId(null);
    setComparator(null);
    setComparatorLoading(false);
    setTamanhoBatelada(null);
    setSemFormula(false);
    setObsItems([{ qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }, { qty: '', mp: '' }]);
    setNomes({});
    setRequerMistura(true);
    setTipoOp('venda');
    setOrientacoes('');
    setDataEmissao(new Date().toISOString().split("T")[0]);
    setItensSdrId(null); // garante que itensSdrId não vaza para a próxima OP
    setAcertosEnriquecidos([]);
    setControlaEstoque(true);
  };

  const onSubmit = async (values: OrdemFormValues) => {
    if (submittingRef.current) return;
    // OP sem baixa: não verifica estoque e pede confirmação antes de criar
    if (!controlaEstoque) {
      setValuesSemBaixa(values);
      setConfirmSemBaixaOpen(true);
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    try {
      if (formulaId) {
        try {
          // Passa itens já carregados em memória — elimina re-fetch de formulas antes do INSERT
          const faltantes = await verificarEstoqueOP(formulaId, values.quantidade, undefined, itens.length > 0 ? itens : undefined);
          if (faltantes.length > 0) {
            setMpsFaltantes(faltantes);
            setValuesParaForcar(values);
            return; // não cria — abre o dialog (finally libera o guard)
          }
        } catch (e) {
          console.error('Falha ao verificar estoque', e); // fail-open
        }
      }
      await criarOrdem(values);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const confirmarSemBaixa = async () => {
    if (!valuesSemBaixa || submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setConfirmSemBaixaOpen(false);
    const v = valuesSemBaixa;
    setValuesSemBaixa(null);
    try {
      await criarOrdem(v);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const forcarCriacao = async () => {
    if (!valuesParaForcar || submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    const v = valuesParaForcar;
    setMpsFaltantes(null);
    setValuesParaForcar(null);
    try {
      await criarOrdem(v);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const sugerirMistura = () => {
    const novasMistura: { qty: string; mp: string }[] = [];
    const novosItens = itens.map((it) => {
      const kg = it.quantidade_kg ?? 0;
      if (kg >= 25) {
        const blocos = Math.floor(kg / 25);
        const resto = parseFloat((kg - blocos * 25).toFixed(3));
        novasMistura.push({ qty: String(blocos), mp: (it.materia_prima ?? '').toUpperCase() });
        return { ...it, quantidade_kg: resto };
      }
      return it;
    });
    // CARGA PESADA sempre no final
    novasMistura.push({ qty: '1', mp: 'CARGA PESADA' });
    const rows = [...novasMistura];
    while (rows.length < 4) rows.push({ qty: '', mp: '' });
    setItens(novosItens);
    setObsItems(rows);
    toast({ title: 'Mistura sugerida' });
  };

  const lotesFiltrados = lotesDisponiveis.filter((l) =>
    !buscaLote.trim() ||
    l.produto.toLowerCase().includes(buscaLote.toLowerCase()) ||
    String(l.lote).includes(buscaLote.trim())
  );

  return (
    <div className="max-w-full space-y-6">
      <h1 className="text-2xl font-bold">Criar Nova Ordem</h1>
      <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-800 px-3 py-2.5 text-xs text-blue-800 dark:text-blue-300">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>A OP criada vai para <strong>Pré-Programação</strong>. Data e linha são definidas lá, antes de entrar no kanban.</span>
      </div>

      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* ── Coluna esquerda: formulário ── */}
        <div className="flex-1 min-w-0 w-full bg-card rounded-lg border p-4">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-1.5">

            {/* Produto */}
            <FormField control={form.control} name="produto" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs">Produto</FormLabel>
                <FormControl><Input className="h-7 text-xs" placeholder="Nome do produto" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            {/* Lote + Qtd + Batelada (cond.) + Dt. Emissão */}
            <div className="flex gap-1.5 items-end flex-wrap">
              <FormField control={form.control} name="lote" render={({ field }) => (
                <FormItem className="w-36 shrink-0">
                  <FormLabel className="text-xs">Lote</FormLabel>
                  <div className="flex gap-1">
                    <FormControl>
                      <Input className="h-7 text-xs" placeholder="31706" {...field}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), buscarLote())} />
                    </FormControl>
                    <Button type="button" variant="outline" size="icon" className="h-7 w-7 shrink-0" onClick={() => buscarLote()} disabled={buscando}>
                      {buscando ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
                    </Button>
                  </div>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="quantidade" render={({ field }) => (
                <FormItem className="w-20 shrink-0">
                  <FormLabel className="text-xs">Qtd (kg)</FormLabel>
                  <FormControl><Input className="h-7 text-xs" type="number" inputMode="decimal" onWheel={(e) => e.currentTarget.blur()} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              {loteEncontrado === true && (
                <div className="w-22 shrink-0">
                  <label className="text-xs font-medium">Batelada (kg)</label>
                  <Input className="h-7 text-xs mt-0.5" type="number" inputMode="decimal" value={tamanhoBatelada ?? ''}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => { setTamanhoBatelada(e.target.value ? Number(e.target.value) : null); }} />
                </div>
              )}
              <div className="w-40 shrink-0">
                <label className="text-xs font-medium">Dt. Emissão</label>
                <Input className="h-7 text-xs mt-0.5" type="date" value={dataEmissao} onChange={(e) => setDataEmissao(e.target.value)} />
              </div>
            </div>

            {/* Feedback do lote */}
            {(loteEncontrado !== null || semFormula) && (
              <div className="space-y-1">
                {loteEncontrado === true && <p className="text-xs text-green-600">✓ Preenchido automaticamente</p>}
                {loteJaTemOP && <p className="text-xs text-destructive font-medium">⚠ Este lote já possui uma OP criada.</p>}
                {loteEncontrado === false && !loteJaTemOP && <p className="text-xs text-muted-foreground">Lote não encontrado — preencha manualmente</p>}
                {semFormula && (
                  <div className="flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <p className="text-xs text-amber-800">Sem fórmula cadastrada — OP será salva sem matérias-primas.</p>
                  </div>
                )}
              </div>
            )}

            {/* Marca + Tipo de OP + Mistura */}
            <div className="grid grid-cols-3 gap-1.5 items-end">
              <FormField control={form.control} name="marca" render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs">Marca</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger className="h-7 text-xs"><SelectValue placeholder="—" /></SelectTrigger></FormControl>
                    <SelectContent>
                      <SelectItem value="Pigma">Pigma</SelectItem>
                      <SelectItem value="Zan Collor">Zan Collor</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <div>
                <label className="text-xs font-medium">Tipo de OP</label>
                <div className="flex rounded-md border overflow-hidden text-xs mt-0.5 h-7">
                  <button type="button" onClick={() => setTipoOp('venda')}
                    className={`flex-1 transition-colors ${tipoOp === 'venda' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
                    Venda
                  </button>
                  <button type="button" onClick={() => setTipoOp('estoque')}
                    className={`flex-1 border-l transition-colors ${tipoOp === 'estoque' ? 'bg-primary text-primary-foreground font-semibold' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
                    Estoque
                  </button>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium">Mistura</label>
                <div className="flex items-center justify-between rounded-md border px-2 mt-0.5 h-7">
                  <span className="text-xs text-muted-foreground">Requer</span>
                  <button type="button" role="switch" aria-checked={requerMistura}
                    onClick={() => setRequerMistura((v) => !v)}
                    className={`relative inline-flex h-4 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${requerMistura ? 'bg-primary' : 'bg-input'}`}>
                    <span className={`pointer-events-none inline-block h-3 w-3 rounded-full bg-background shadow transition-transform ${requerMistura ? 'translate-x-4' : 'translate-x-0'}`} />
                  </button>
                </div>
              </div>
            </div>

            {/* Fórmula */}
            {loteEncontrado === true && (
              <div className="space-y-2">
                {/* ── Alerta: SDRs pendentes para esta fórmula ── */}
                {sdrsAlerta.length > 0 && (
                  <div className="rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 px-3 py-2.5 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                        Material reaproveitado pendente para este produto
                      </p>
                    </div>
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {sdrsAlerta.length === 1
                        ? 'Há 1 SDR pendente aguardando uso'
                        : `Há ${sdrsAlerta.length} SDRs pendentes aguardando uso`
                      } — considere reaproveitar antes de produzir do zero.
                    </p>
                    <div className="space-y-1.5">
                      {sdrsAlerta.map((sdr) => {
                        const prod = calcProducaoSdr(sdr);
                        const dias = diasParado(sdr.criado_em);
                        const jaCopiadoEste = itensSdrId === sdr.id;
                        return (
                          <div key={sdr.id} className="rounded border border-amber-300 dark:border-amber-700 bg-amber-100/70 dark:bg-amber-900/30 px-2 py-2 text-xs space-y-1.5">
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 items-baseline">
                              <span className="font-mono font-bold text-amber-900 dark:text-amber-200">{sdr.codigo}</span>
                              <span className="text-amber-700 dark:text-amber-400">{formatKg(sdr.quantidade_material)} kg disponíveis</span>
                              {prod !== null && (
                                <span className="text-amber-700 dark:text-amber-400">produção prevista {formatKg(prod)} kg</span>
                              )}
                              <span className={`font-semibold ${dias > 30 ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-500'}`}>
                                {dias}d parado
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => copiarFormulaSdr(sdr)}
                              disabled={copiandoSdr}
                              className="flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-semibold transition-colors disabled:opacity-50"
                              style={jaCopiadoEste
                                ? { background: '#d97706', borderColor: '#b45309', color: '#fff' }
                                : { background: '#fef3c7', borderColor: '#d97706', color: '#92400e' }
                              }
                            >
                              {copiandoSdr
                                ? <Loader2 className="h-3 w-3 animate-spin" />
                                : <Copy className="h-3 w-3" />
                              }
                              {jaCopiadoEste ? '✓ Fórmula copiada' : 'Copiar fórmula do reaproveitamento'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* ── Alerta: acertos de material registrados para esta fórmula ── */}
                {acertosEnriquecidos.length > 0 && (
                  <div className="rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 px-3 py-2.5 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                        {acertosEnriquecidos.length === 1
                          ? '1 acerto de material registrado para este produto'
                          : `${acertosEnriquecidos.length} acertos de material registrados para este produto`}
                      </p>
                    </div>
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Verifique se há saldo a descontar antes de incluir na fórmula desta OP.
                    </p>
                    <div className="space-y-1.5">
                      {acertosEnriquecidos.map((ac) => (
                        <div key={ac.id} className="rounded border border-amber-300 dark:border-amber-700 bg-amber-100/70 dark:bg-amber-900/30 px-2 py-2 text-xs space-y-1">
                          {/* Linha 1: material + acerto kg + data */}
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 items-baseline">
                            <span className="font-semibold text-amber-900 dark:text-amber-200">{ac.materia_prima}</span>
                            <span className="text-amber-700 dark:text-amber-400 font-medium">+{formatKg(ac.quantidade_kg)} kg (acerto)</span>
                            <span className="text-amber-500 dark:text-amber-600 ml-auto tabular-nums">
                              {ac.data_retirada.split('-').reverse().join('/')}
                            </span>
                          </div>
                          {/* Linha 2: lote da OP + quantidade + % a mais */}
                          {ac.acerto_lote && (
                            <div className="flex flex-wrap gap-x-2 gap-y-0.5 items-baseline text-amber-600 dark:text-amber-500">
                              <span>Lote {ac.acerto_lote}</span>
                              {ac.op_quantidade && (
                                <span>(OP de {formatKg(ac.op_quantidade)} kg)</span>
                              )}
                              {ac.kg_base !== null && ac.kg_base > 0 ? (
                                <span>
                                  · adicionado <strong className="text-amber-700 dark:text-amber-300">+{((ac.quantidade_kg / ac.kg_base) * 100).toFixed(2)}%</strong> a mais deste item
                                </span>
                              ) : !ac.na_formula && ac.op_quantidade ? (
                                <span className="italic text-muted-foreground">não consta na fórmula base</span>
                              ) : null}
                            </div>
                          )}
                          {ac.observacao && (
                            <p className="text-amber-600 dark:text-amber-500 italic">{ac.observacao}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {formulaId && <p className="text-xs text-muted-foreground">Fórmula: <span className="font-medium text-foreground">{formulaId}</span></p>}
                {loadingFormula && <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Carregando...</div>}
                {erroFormula && <p className="text-xs text-destructive">{erroFormula}</p>}

                {itens.length > 0 && (
                  <div className="rounded-md border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted text-muted-foreground">
                        <tr>
                          <th className="text-left px-2 py-1 w-px">#</th>
                          <th className="text-left px-2 py-1">Matéria-Prima</th>
                          <th className="text-left px-2 py-1 w-px">Un</th>
                          <th className="text-right px-2 py-1 w-px">%</th>
                          <th className="text-right px-2 py-1 w-px">kg</th>
                        </tr>
                      </thead>
                      <tbody>
                        {itens.map((item) => (
                          <tr key={item.id} className="border-t">
                            <td className="px-2 py-1 text-muted-foreground w-px">{item.sequencia ?? '-'}</td>
                            <td className="px-2 py-1">
                              <textarea value={nomes[item.id] ?? item.materia_prima}
                                onChange={(e) => { setNomes((prev) => ({ ...prev, [item.id]: e.target.value })); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }}
                                rows={1}
                                ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }}
                                className="w-full rounded border border-transparent bg-transparent px-1 py-0 text-xs resize-none overflow-hidden hover:border-input focus:border-input focus:outline-none focus:ring-1 focus:ring-ring" />
                            </td>
                            <td className="px-2 py-1 text-muted-foreground w-px">{item.unidade ?? '-'}</td>
                            <td className="px-2 py-1 text-right text-muted-foreground w-px">{item.percentual}%</td>
                            <td className="px-2 py-1 w-px">
                              <Input type="number" inputMode="decimal" value={item.quantidade_kg} onWheel={(e) => e.currentTarget.blur()}
                                onChange={(e) => setQuantidade(item.id, Number(e.target.value))}
                                className="h-6 w-20 text-right ml-auto text-xs" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t">
                          <td colSpan={4} className="px-2 py-1 text-xs text-muted-foreground/60 text-right">total</td>
                          <td className="px-2 py-1 text-right text-xs text-muted-foreground/60">{formatKg(itens.reduce((s, i) => s + (i.quantidade_kg || 0), 0))} kg</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}

                {/* ── Soma dos percentuais quando fórmula veio de SDR ── */}
                {itensSdrId && itens.length > 0 && (() => {
                  const soma = itens.reduce((s, i) => s + i.percentual, 0);
                  const ok = Math.abs(soma - 100) <= 0.1;
                  return (
                    <p className={`text-xs font-medium ${ok ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {ok ? '✓' : '⚠'} Soma dos percentuais: {soma.toFixed(2)}%
                      {!ok && ' — verifique a fórmula do SDR'}
                    </p>
                  );
                })()}

                {/* ── Comparador TID × Excel ── */}
                <ComparatorPanel resultado={comparator} loading={comparatorLoading} />

                <div>
                  <label className="text-xs font-medium">Orientações para Produção</label>
                  <textarea value={orientacoes} onChange={(e) => setOrientacoes(e.target.value)} rows={2}
                    placeholder="Instruções especiais (opcional)"
                    className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring resize-none" />
                </div>
              </div>
            )}

            {/* Adições para mistura */}
            <div>
              <label className="text-xs font-medium">Adições para Mistura</label>
              <div className="flex justify-end mb-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={sugerirMistura}
                  className="gap-1.5 rounded-full border-amber-300 text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-900/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Sugerir mistura
                </Button>
              </div>
              <div className="mt-0.5 space-y-px">
                {obsItems.map((row, i) => (
                  <div key={i} className="flex gap-1 items-center">
                    <input type="text" inputMode="numeric" value={row.qty}
                      onChange={(e) => { const val = e.target.value.replace(/[^0-9]/g, ''); setObsItems((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r)); }}
                      placeholder="0"
                      className="w-9 h-6 rounded border border-input bg-background px-1 text-xs text-center focus:outline-none focus:ring-1 focus:ring-ring" />
                    <span className="text-xs text-muted-foreground select-none">×</span>
                    <input type="text" value={row.mp}
                      onChange={(e) => setObsItems((prev) => prev.map((r, j) => j === i ? { ...r, mp: e.target.value.toUpperCase() } : r))}
                      placeholder="Matéria-Prima"
                      className="flex-1 h-6 rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring" />
                  </div>
                ))}
              </div>
            </div>

            <div className={`rounded-lg border-2 p-3 transition-colors ${!controlaEstoque ? 'border-amber-400 bg-amber-50 dark:bg-amber-900/20' : 'border-dashed border-input'}`}>
              <label htmlFor="controla-estoque" className="flex items-start gap-2.5 cursor-pointer">
                <input
                  id="controla-estoque"
                  type="checkbox"
                  checked={!controlaEstoque}
                  onChange={(e) => setControlaEstoque(!e.target.checked)}
                  className="h-4 w-4 mt-0.5 accent-amber-600"
                />
                <span className="text-sm">
                  <span className="font-medium">Não dar baixa no estoque</span>
                  <span className="block text-xs text-muted-foreground">Para amostra, teste, retrabalho ou material que veio de fora. A OP não consome MP (nem na liberação).</span>
                </span>
              </label>
            </div>

            <div className="flex justify-end">
              <Button type="submit" className="px-6 text-sm" disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Salvar Ordem
              </Button>
            </div>
          </form>
        </Form>
        </div>

        {/* ── Coluna direita: lotes disponíveis ── */}
        <div className="w-full lg:w-80 shrink-0 bg-card rounded-lg border overflow-hidden lg:sticky top-4">
          <div className="px-4 py-3 border-b bg-muted/40 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageSearch className="h-4 w-4 text-primary shrink-0" />
              <h3 className="font-semibold text-sm">Lotes sem OP</h3>
            </div>
            {!loadingLotes && (
              <span className="text-xs font-bold bg-primary text-primary-foreground rounded-full px-2 py-0.5 shrink-0">
                {lotesFiltrados.length}
              </span>
            )}
          </div>

          <div className="px-3 py-2 border-b">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                placeholder="Filtrar lote ou produto..."
                value={buscaLote}
                onChange={(e) => setBuscaLote(e.target.value)}
                className="w-full rounded-md border border-input bg-background pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div className="overflow-y-auto" style={{ maxHeight: 'calc(100vh - 260px)' }}>
            {loadingLotes ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : lotesFiltrados.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">
                {buscaLote ? 'Nenhum lote encontrado.' : 'Nenhum lote pendente.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-muted-foreground border-b sticky top-0 bg-card">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Lote</th>
                    <th className="text-left px-3 py-2 font-medium">Produto</th>
                    <th className="text-right px-3 py-2 font-medium">Qtd</th>
                  </tr>
                </thead>
                <tbody>
                  {lotesFiltrados.map((l) => {
                    const marcaLote = l.formula_id ? marcaPorFormula.get(l.formula_id) : null;
                    return (
                    <tr
                      key={l.lote}
                      onClick={() => {
                        form.setValue('lote', String(l.lote));
                        buscarLote(l.lote);
                      }}
                      className={cn(
                        'border-b last:border-0 hover:bg-primary/5 cursor-pointer transition-colors',
                        marcaLote === 'Pigma' && 'bg-red-50 dark:bg-red-950/20',
                      )}
                    >
                      <td className="px-3 py-2 font-mono font-semibold">{l.lote}</td>
                      <td className="px-3 py-2 max-w-[140px] truncate text-muted-foreground">{l.produto}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{l.quantidade.toLocaleString('pt-BR')} kg</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* ── Dialog: estoque insuficiente ── */}
      {mpsFaltantes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-lg mx-3 sm:mx-auto rounded-lg bg-background border shadow-lg p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h2 className="text-base font-semibold">Estoque insuficiente</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              As matérias-primas abaixo ficariam com saldo negativo após a baixa desta OP.
            </p>
            <div className="overflow-x-auto rounded border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-3 py-2 font-medium">Matéria-Prima</th>
                    <th className="px-3 py-2 text-right font-medium">Saldo atual (kg)</th>
                    <th className="px-3 py-2 text-right font-medium">Consumo (kg)</th>
                    <th className="px-3 py-2 text-right font-medium">Ficaria (kg)</th>
                  </tr>
                </thead>
                <tbody>
                  {mpsFaltantes.map((mp) => (
                    <tr key={mp.cod_tid} className="border-t">
                      <td className="px-3 py-1.5 font-medium">{mp.materia_prima}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatKg(mp.saldoAtual)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatKg(mp.consumo)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums font-semibold text-red-600 dark:text-red-400">
                        {formatKg(mp.saldoApos)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => { setMpsFaltantes(null); setValuesParaForcar(null); }}
              >
                Cancelar
              </Button>
              {perfil?.papel === 'gestor' && (
                <Button variant="destructive" onClick={forcarCriacao} disabled={saving}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Criar mesmo assim
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <AlertDialog open={confirmSemBaixaOpen} onOpenChange={(o) => { if (!o) { setConfirmSemBaixaOpen(false); setValuesSemBaixa(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Criar OP sem baixar estoque?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta OP está marcada como <strong>sem baixa</strong>. Nenhuma matéria-prima será consumida do estoque (nem na liberação). Tem certeza?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={async (e) => { e.preventDefault(); await confirmarSemBaixa(); }}>
              Sim, criar sem baixa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
