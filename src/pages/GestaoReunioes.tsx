import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loader2, Plus, CalendarDays, ChevronDown, Lock, Unlock, Trash2, Printer, Users, X, Eye, PenLine, MoreVertical } from 'lucide-react';
import { AssinaturaReuniaoPanel } from './ReunioesOperador';

interface Reuniao { id: string; titulo: string; pauta: string | null; data: string; status: string; criado_em: string; criado_por: string | null; }
interface Presenca { id: string; operador_id: string | null; operador_nome: string; assinatura: string | null; assinou_em: string; }

function formatDataHora(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

type Aba = 'preparacao' | 'abertas' | 'concluidas';

export default function GestaoReunioes({ perfilNome }: { perfilNome: string }) {
  const [reunioes, setReunioes] = useState<Reuniao[]>([]);
  const [loading, setLoading] = useState(true);
  const [titulo, setTitulo] = useState('');
  const [data, setData] = useState(() => new Date().toISOString().split('T')[0]);
  const [assuntos, setAssuntos] = useState<{ texto: string; ok: boolean }[]>([{ texto: '', ok: false }]);
  const [criando, setCriando] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [expandId, setExpandId] = useState<string | null>(null);
  const [presencas, setPresencas] = useState<Record<string, Presenca[]>>({});
  const [loadingPres, setLoadingPres] = useState(false);
  const [opCodigoMap, setOpCodigoMap] = useState<Map<string, number | null>>(new Map());
  const [opSetorMap, setOpSetorMap] = useState<Map<string, string | null>>(new Map());
  const [testeReuniao, setTesteReuniao] = useState<Reuniao | null>(null);
  const [expandedPresencas, setExpandedPresencas] = useState<Set<string>>(new Set());
  const [coletandoReuniao, setColetandoReuniao] = useState<Reuniao | null>(null);
  const [aba, setAba] = useState<Aba>('abertas');

  /* ── Listas por aba ───────────────────────────────────────────────── */

  const rascunhos   = useMemo(() => reunioes.filter((r) => r.status === 'rascunho'), [reunioes]);
  const abertas     = useMemo(() => reunioes.filter((r) => r.status === 'aberta'),   [reunioes]);
  const concluidas  = useMemo(() =>
    reunioes.filter((r) => r.status === 'fechada').sort((a, b) => b.criado_em.localeCompare(a.criado_em)),
  [reunioes]);

  /* ── Aba padrão ao carregar ───────────────────────────────────────── */

  useEffect(() => {
    if (!loading) {
      setAba(abertas.length > 0 ? 'abertas' : 'preparacao');
    }
  }, [loading]); // só na primeira carga

  /* ── Fetch ────────────────────────────────────────────────────────── */

  const fetchReunioes = async () => {
    const { data: d } = await (supabase as any).from('reunioes')
      .select('id, titulo, pauta, data, status, criado_em, criado_por')
      .order('criado_em', { ascending: false });
    setReunioes((d ?? []) as Reuniao[]);
    setLoading(false);
  };

  useEffect(() => {
    fetchReunioes();
    (supabase as any).from('operadores').select('id, codigo, setor').then(({ data: d }: any) => {
      setOpCodigoMap(new Map((d ?? []).map((o: any) => [o.id, o.codigo ?? null])));
      setOpSetorMap(new Map((d ?? []).map((o: any) => [o.id, o.setor ?? null])));
    });
  }, []);

  /* ── Form ─────────────────────────────────────────────────────────── */

  const limparForm = () => {
    setEditandoId(null);
    setTitulo('');
    setAssuntos([{ texto: '', ok: false }]);
    setData(new Date().toISOString().split('T')[0]);
  };

  const salvarReuniao = async (abrir: boolean) => {
    if (!titulo.trim()) { toast({ title: 'Informe o título', variant: 'destructive' }); return; }
    setCriando(true);
    const dados: any = {
      titulo: titulo.trim(),
      data,
      pauta: assuntos
        .filter((a) => a.texto.trim())
        .map((a) => (a.ok ? '✔ ' : '') + a.texto.trim())
        .join('\n') || null,
    };
    const { error } = editandoId
      ? await (supabase as any).from('reunioes').update({ ...dados, ...(abrir ? { status: 'aberta' } : {}) }).eq('id', editandoId)
      : await (supabase as any).from('reunioes').insert({ ...dados, status: abrir ? 'aberta' : 'rascunho', criado_por: perfilNome });
    setCriando(false);
    if (error) { toast({ title: 'Erro ao salvar', description: error.message, variant: 'destructive' }); return; }
    toast({ title: abrir ? 'Reunião aberta para assinatura!' : 'Rascunho salvo' });
    if (abrir) setAba('abertas');
    limparForm();
    fetchReunioes();
  };

  const editar = (r: Reuniao) => {
    setEditandoId(r.id);
    setTitulo(r.titulo);
    setData(r.data);
    const linhas = (r.pauta ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
    setAssuntos(linhas.length
      ? linhas.map((l) => (l.startsWith('✔ ') ? { texto: l.slice(2), ok: true } : { texto: l, ok: false }))
      : [{ texto: '', ok: false }]);
    setAba('preparacao');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* ── Ações ────────────────────────────────────────────────────────── */

  const toggleStatus = async (r: Reuniao, novoStatus?: 'aberta' | 'fechada') => {
    const novo = novoStatus ?? (r.status === 'aberta' ? 'fechada' : 'aberta');
    const { error } = await (supabase as any).from('reunioes').update({ status: novo }).eq('id', r.id);
    if (error) { toast({ title: 'Erro', description: error.message, variant: 'destructive' }); return; }
    toast({ title: novo === 'aberta' ? (r.status === 'rascunho' ? 'Reunião aberta para assinatura!' : 'Reunião reaberta') : 'Reunião fechada' });
    setReunioes((prev) => prev.map((x) => x.id === r.id ? { ...x, status: novo } : x));
    // navega para a aba destino
    if (novo === 'aberta') setAba('abertas');
    else if (novo === 'fechada') setAba('concluidas');
  };

  const excluir = async (r: Reuniao) => {
    if (!confirm(`Excluir a reunião "${r.titulo}" e todas as assinaturas?`)) return;
    const { error } = await (supabase as any).from('reunioes').delete().eq('id', r.id);
    if (error) { toast({ title: 'Erro ao excluir', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Reunião excluída' });
    setReunioes((prev) => prev.filter((x) => x.id !== r.id));
  };

  const expandir = async (r: Reuniao) => {
    if (expandId === r.id) { setExpandId(null); return; }
    setExpandId(r.id);
    if (!presencas[r.id]) {
      setLoadingPres(true);
      const { data: d } = await (supabase as any).from('reuniao_presencas')
        .select('id, operador_id, operador_nome, assinatura, assinou_em')
        .eq('reuniao_id', r.id).order('assinou_em', { ascending: true });
      setPresencas((prev) => ({ ...prev, [r.id]: (d ?? []) as Presenca[] }));
      setLoadingPres(false);
    }
  };

  const recarregarPresencas = async (reuniaoId: string) => {
    const { data: d } = await (supabase as any).from('reuniao_presencas')
      .select('id, operador_id, operador_nome, assinatura, assinou_em')
      .eq('reuniao_id', reuniaoId).order('assinou_em', { ascending: true });
    setPresencas((prev) => ({ ...prev, [reuniaoId]: (d ?? []) as Presenca[] }));
  };

  /* ── PDFs ─────────────────────────────────────────────────────────── */

  const gerarPDF = async (r: Reuniao) => {
    const lista = presencas[r.id] ?? [];
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    let y = 15;
    doc.setFontSize(16); doc.text('Ata de Reunião', 14, y); y += 8;
    doc.setFontSize(12); doc.text(r.titulo, 14, y); y += 6;
    doc.setFontSize(10); doc.text(`Data: ${new Date(r.data + 'T12:00:00').toLocaleDateString('pt-BR')}`, 14, y); y += 8;
    if (r.pauta) {
      doc.setFontSize(11); doc.text('Pauta:', 14, y); y += 5;
      doc.setFontSize(10);
      const assuntosPDF = r.pauta.split('\n').filter(Boolean);
      for (const assunto of assuntosPDF) {
        if (y > 255) { doc.addPage(); y = 15; }
        const marcado = assunto.startsWith('✔ ');
        const texto = marcado ? assunto.slice(2) : assunto;
        doc.setDrawColor(80);
        doc.rect(14, y - 3.5, 4, 4);
        if (marcado) {
          doc.line(14.8, y - 1.5, 15.8, y - 0.3);
          doc.line(15.8, y - 0.3, 17.4, y - 3);
        }
        const linhas = doc.splitTextToSize(texto, 80);
        doc.text(linhas, 20, y);
        y += linhas.length * 5 + 2;
      }
      y += 2;
    }
    doc.setFontSize(11); doc.text(`Participantes (${lista.length}):`, 14, y); y += 7;
    doc.setFontSize(10);
    for (const p of lista) {
      if (y > 255) { doc.addPage(); y = 15; }
      const codigoStr = p.operador_id && opCodigoMap.has(p.operador_id) ? `${String(opCodigoMap.get(p.operador_id) ?? 0).padStart(3, '0')} — ` : '';
      doc.text(`${codigoStr}${p.operador_nome}  —  ${new Date(p.assinou_em).toLocaleString('pt-BR')}`, 14, y); y += 2;
      if (p.assinatura) { try { doc.addImage(p.assinatura, 'PNG', 14, y, 55, 20); } catch {} y += 24; }
      else { y += 6; }
      doc.setDrawColor(200); doc.line(14, y, 194, y); y += 5;
    }
    doc.save(`ata_${r.titulo.replace(/\s+/g, '_')}.pdf`);
  };

  const gerarPautaPDF = async (r: Reuniao) => {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    let y = 15;
    doc.setFontSize(16); doc.text('Pauta de Reunião', 14, y); y += 8;
    doc.setFontSize(12); doc.text(r.titulo, 14, y); y += 6;
    doc.setFontSize(10); doc.text(`Data: ${new Date(r.data + 'T12:00:00').toLocaleDateString('pt-BR')}`, 14, y); y += 5;
    if (r.criado_por) { doc.text(`Responsável: ${r.criado_por}`, 14, y); y += 5; }
    y += 4;
    if (r.pauta) {
      doc.setFontSize(11); doc.text('Pauta:', 14, y); y += 6;
      doc.setFontSize(10);
      const assuntosPDF = r.pauta.split('\n').filter(Boolean);
      for (const assunto of assuntosPDF) {
        if (y > 245) { doc.addPage(); y = 15; }
        const texto = assunto.startsWith('✔ ') ? assunto.slice(2) : assunto;
        doc.setDrawColor(80);
        doc.rect(14, y - 3.5, 4, 4);
        const linhas = doc.splitTextToSize(texto, 80);
        doc.text(linhas, 20, y);
        y += linhas.length * 5 + 2;
        doc.setDrawColor(180);
        doc.line(20, y, 194, y);
        y += 8;
      }
    }
    if (y > 220) { doc.addPage(); y = 15; }
    y += 4;
    doc.setFontSize(11); doc.text('Observações:', 14, y); y += 8;
    doc.setDrawColor(180);
    for (let i = 0; i < 5; i++) {
      if (y > 270) break;
      doc.line(14, y, 194, y);
      y += 10;
    }
    doc.save(`pauta_${r.titulo.replace(/\s+/g, '_')}.pdf`);
  };

  /* ── Renderização do card ─────────────────────────────────────────── */

  function renderCard(r: Reuniao) {
    const eAberta   = r.status === 'aberta';
    const eRascunho = r.status === 'rascunho';
    const lista = presencas[r.id] ?? [];

    // Ações desktop e mobile variam por status/aba
    const desktopBotoes = (
      <div className="hidden sm:flex items-center gap-2 shrink-0">
        {eRascunho && (
          <Button size="sm" variant="ghost" onClick={() => editar(r)}>Editar</Button>
        )}
        {eAberta && (
          <Button size="sm" variant="outline" className="gap-1.5 text-blue-600 border-blue-300 hover:bg-blue-50 dark:border-blue-700 dark:hover:bg-blue-950/20" onClick={() => setColetandoReuniao(r)}>
            <PenLine className="h-3.5 w-3.5" /> Coletar assinatura
          </Button>
        )}
        {(eRascunho || eAberta) && (
          <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-foreground" onClick={() => setTesteReuniao(r)}>
            <Eye className="h-3.5 w-3.5 mr-1" /> Testar
          </Button>
        )}
        {eRascunho && (
          <Button size="sm" variant="outline" onClick={() => toggleStatus(r, 'aberta')}>
            <Unlock className="h-3.5 w-3.5 mr-1" /> Abrir p/ assinatura
          </Button>
        )}
        {eAberta && (
          <Button size="sm" variant="outline" onClick={() => toggleStatus(r, 'fechada')}>
            <Lock className="h-3.5 w-3.5 mr-1" /> Fechar
          </Button>
        )}
        {r.status === 'fechada' && (
          <Button size="sm" variant="outline" onClick={() => toggleStatus(r, 'aberta')}>
            <Unlock className="h-3.5 w-3.5 mr-1" /> Reabrir
          </Button>
        )}
      </div>
    );

    const menuMobile = (
      <div className="sm:hidden shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {eRascunho && <DropdownMenuItem onClick={() => editar(r)}>Editar</DropdownMenuItem>}
            {(eRascunho || eAberta) && <DropdownMenuItem onClick={() => setTesteReuniao(r)}>Testar</DropdownMenuItem>}
            {eRascunho && <DropdownMenuItem onClick={() => toggleStatus(r, 'aberta')}>Abrir para assinatura</DropdownMenuItem>}
            {eAberta   && <DropdownMenuItem onClick={() => toggleStatus(r, 'fechada')}>Fechar</DropdownMenuItem>}
            {r.status === 'fechada' && <DropdownMenuItem onClick={() => toggleStatus(r, 'aberta')}>Reabrir</DropdownMenuItem>}
            {(eRascunho || eAberta) && <DropdownMenuItem onClick={() => gerarPautaPDF(r)}>Imprimir pauta</DropdownMenuItem>}
            <DropdownMenuItem onClick={() => gerarPDF(r)} disabled={eRascunho}>Imprimir ata</DropdownMenuItem>
            {eRascunho && (
              <DropdownMenuItem onClick={() => excluir(r)} className="text-destructive focus:text-destructive">Excluir</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );

    return (
      <div key={r.id} className="rounded-xl border overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center gap-2 p-3">
          <button onClick={() => expandir(r)} className="flex-1 min-w-0 text-left">
            <span className="font-semibold break-words">{r.titulo}</span>
            <p className="text-xs text-muted-foreground mt-0.5">{new Date(r.data + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
          </button>

          {desktopBotoes}
          {menuMobile}

          {/* Chevron — sempre visível */}
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0 shrink-0" onClick={() => expandir(r)}>
            <ChevronDown className={`h-4 w-4 transition-transform ${expandId === r.id ? 'rotate-180' : ''}`} />
          </Button>
        </div>

        {/* Mobile: ação principal */}
        {(eRascunho || eAberta) && (
          <div className="sm:hidden px-3 pb-3">
            {eRascunho && (
              <Button size="sm" variant="outline" className="w-full" onClick={() => toggleStatus(r, 'aberta')}>
                <Unlock className="h-3.5 w-3.5 mr-1.5" /> Abrir para assinatura
              </Button>
            )}
            {eAberta && (
              <Button size="sm" variant="outline" className="w-full gap-1.5 text-blue-600 border-blue-300 hover:bg-blue-50 dark:border-blue-700 dark:hover:bg-blue-950/20" onClick={() => setColetandoReuniao(r)}>
                <PenLine className="h-3.5 w-3.5" /> Coletar assinatura
              </Button>
            )}
          </div>
        )}

        {/* Conteúdo expandido */}
        {expandId === r.id && (
          <div className="border-t p-3 space-y-3 bg-muted/20">
            {r.pauta && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Pauta</p>
                <p className="text-sm whitespace-pre-wrap">{r.pauta}</p>
              </div>
            )}
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-sm font-semibold flex items-center gap-1.5"><Users className="h-4 w-4" /> Assinaturas ({lista.length})</p>
              {/* Desktop: botões de impressão/exclusão; mobile ficam no ⋮ */}
              <div className="hidden sm:flex gap-2">
                {(eRascunho || eAberta) && (
                  <Button size="sm" variant="outline" onClick={() => gerarPautaPDF(r)}><Printer className="h-3.5 w-3.5 mr-1" /> Imprimir pauta</Button>
                )}
                <Button size="sm" variant="outline" onClick={() => gerarPDF(r)} disabled={eRascunho} title={eRascunho ? 'Use Imprimir pauta enquanto em rascunho' : undefined}>
                  <Printer className="h-3.5 w-3.5 mr-1" /> Imprimir ata
                </Button>
                {eRascunho && (
                  <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => excluir(r)}>
                    <Trash2 className="h-3.5 w-3.5 mr-1" /> Excluir
                  </Button>
                )}
              </div>
            </div>

            {loadingPres && !presencas[r.id] ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
            ) : lista.length === 0 ? (
              <p className="text-sm text-muted-foreground">Ninguém assinou ainda.</p>
            ) : (
              <div className="space-y-1">
                {lista.map((p) => {
                  const aberto = expandedPresencas.has(p.id);
                  const setor = p.operador_id ? (opSetorMap.get(p.operador_id) ?? null) : null;
                  const toggle = () => setExpandedPresencas((prev) => {
                    const next = new Set(prev);
                    if (next.has(p.id)) next.delete(p.id); else next.add(p.id);
                    return next;
                  });
                  return (
                    <div key={p.id} className="rounded-md border bg-card overflow-hidden">
                      <button onClick={toggle} className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-accent/50 transition-colors">
                        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${aberto ? 'rotate-180' : ''}`} />
                        <span className="text-sm font-medium flex-1 truncate">{p.operador_nome}</span>
                        {setor && <span className="text-xs text-muted-foreground hidden sm:inline">{setor}</span>}
                        <span className="text-xs text-muted-foreground shrink-0">{formatDataHora(p.assinou_em)}</span>
                      </button>
                      {aberto && (
                        <div className="px-3 pb-3">
                          {p.assinatura
                            ? <img src={p.assinatura} alt="assinatura" className="h-16 w-full object-contain bg-white rounded border" />
                            : <p className="text-xs text-muted-foreground">Sem assinatura registrada.</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ── Render principal ─────────────────────────────────────────────── */

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <h1 className="text-xl font-bold flex items-center gap-2"><CalendarDays className="h-5 w-5 text-primary" /> Reuniões</h1>

      {/* Dialog modo teste */}
      <Dialog open={testeReuniao !== null} onOpenChange={(o) => { if (!o) setTesteReuniao(null); }}>
        <DialogContent className="max-w-xl flex flex-col p-0 gap-0 overflow-hidden max-h-[95vh]">
          <div className="sticky top-0 z-10 bg-yellow-100 border-b border-yellow-300 text-yellow-800 px-4 py-2.5 text-sm font-medium flex items-center justify-between gap-3">
            <span>⚠ MODO TESTE — nada será salvo e a reunião não aparece para os operadores.</span>
            <Button size="sm" variant="ghost" className="shrink-0 text-yellow-800 hover:bg-yellow-200" onClick={() => setTesteReuniao(null)}>
              <X className="h-4 w-4 mr-1" /> Sair do teste
            </Button>
          </div>
          <div className="overflow-y-auto p-4 space-y-3">
            {testeReuniao && (
              <>
                <div>
                  <p className="font-semibold">{testeReuniao.titulo}</p>
                  <p className="text-xs text-muted-foreground">{new Date(testeReuniao.data + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
                </div>
                <AssinaturaReuniaoPanel reuniao={testeReuniao} modoTeste />
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog coleta de assinatura */}
      <Dialog
        open={coletandoReuniao !== null}
        onOpenChange={(o) => {
          if (!o) {
            if (coletandoReuniao) recarregarPresencas(coletandoReuniao.id);
            setColetandoReuniao(null);
          }
        }}
      >
        <DialogContent className="max-w-xl flex flex-col p-0 gap-0 overflow-hidden max-h-[95vh]">
          <div className="sticky top-0 z-10 bg-background border-b px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold truncate">{coletandoReuniao?.titulo}</p>
              {coletandoReuniao && (
                <p className="text-xs text-muted-foreground">
                  {new Date(coletandoReuniao.data + 'T12:00:00').toLocaleDateString('pt-BR')}
                </p>
              )}
            </div>
            <Button size="sm" variant="outline" className="shrink-0" onClick={() => {
              if (coletandoReuniao) recarregarPresencas(coletandoReuniao.id);
              setColetandoReuniao(null);
            }}>
              <X className="h-4 w-4 mr-1" /> Fechar
            </Button>
          </div>
          <div className="overflow-y-auto p-4">
            {coletandoReuniao && (
              <AssinaturaReuniaoPanel
                reuniao={coletandoReuniao}
                modoTeste={false}
                onAssinatura={() => recarregarPresencas(coletandoReuniao.id)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Abas ── */}
      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
        <TabsList className="w-full">
          <TabsTrigger value="preparacao" className="flex-1">
            Em preparação{rascunhos.length > 0 ? ` (${rascunhos.length})` : ''}
          </TabsTrigger>
          <TabsTrigger value="abertas" className="flex-1">
            Abertas{abertas.length > 0 ? ` (${abertas.length})` : ''}
          </TabsTrigger>
          <TabsTrigger value="concluidas" className="flex-1">
            Concluídas{concluidas.length > 0 ? ` (${concluidas.length})` : ''}
          </TabsTrigger>
        </TabsList>

        {/* ── Em preparação ── */}
        <TabsContent value="preparacao" className="space-y-4 mt-4">
          {/* Formulário nova/editar reunião */}
          <div className="rounded-xl border p-4 space-y-3">
            <p className="font-semibold">{editandoId ? 'Editar rascunho' : 'Nova reunião'}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <Label>Título *</Label>
                <Input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex: Reunião de segurança — Novembro" />
              </div>
              <div className="space-y-1.5">
                <Label>Data</Label>
                <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Pauta / assuntos</Label>
              <div className="space-y-2">
                {assuntos.map((a, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={a.ok}
                      onChange={(e) => setAssuntos((prev) => prev.map((x, j) => j === i ? { ...x, ok: e.target.checked } : x))}
                      className="h-5 w-5 accent-primary shrink-0 cursor-pointer"
                    />
                    <input
                      value={a.texto}
                      onChange={(e) => setAssuntos((prev) => prev.map((x, j) => j === i ? { ...x, texto: e.target.value } : x))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setAssuntos((prev) => [...prev.slice(0, i + 1), { texto: '', ok: false }, ...prev.slice(i + 1)]);
                        }
                      }}
                      placeholder={`Assunto ${i + 1}`}
                      className="flex-1 bg-transparent border-0 border-b border-input px-1 py-1.5 text-sm focus:outline-none focus:border-primary"
                    />
                    {assuntos.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setAssuntos((prev) => prev.filter((_, j) => j !== i))}
                        className="text-muted-foreground hover:text-destructive shrink-0"
                        title="Remover assunto"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setAssuntos((prev) => [...prev, { texto: '', ok: false }])}>
                <Plus className="h-4 w-4 mr-1" /> Adicionar assunto
              </Button>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" onClick={() => salvarReuniao(false)} disabled={criando}>
                {criando ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Plus className="h-4 w-4 mr-2" />}
                Salvar rascunho
              </Button>
              <Button onClick={() => salvarReuniao(true)} disabled={criando}>
                <Unlock className="h-4 w-4 mr-2" />
                {editandoId ? 'Salvar e abrir para assinatura' : 'Criar e abrir para assinatura'}
              </Button>
              {editandoId && (
                <Button variant="ghost" onClick={limparForm} disabled={criando}>Cancelar edição</Button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {rascunhos.length === 0
              ? <p className="text-sm text-muted-foreground text-center py-6">Nenhum rascunho. Use o formulário acima para criar uma reunião.</p>
              : rascunhos.map(renderCard)}
          </div>
        </TabsContent>

        {/* ── Abertas ── */}
        <TabsContent value="abertas" className="space-y-2 mt-4">
          {abertas.length === 0
            ? <p className="text-sm text-muted-foreground text-center py-6">Nenhuma reunião aberta no momento.</p>
            : abertas.map(renderCard)}
        </TabsContent>

        {/* ── Concluídas ── */}
        <TabsContent value="concluidas" className="space-y-2 mt-4">
          {concluidas.length === 0
            ? <p className="text-sm text-muted-foreground text-center py-6">Nenhuma reunião concluída ainda.</p>
            : concluidas.map(renderCard)}
        </TabsContent>
      </Tabs>
    </div>
  );
}
