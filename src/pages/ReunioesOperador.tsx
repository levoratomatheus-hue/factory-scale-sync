import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, CheckCircle2, Eraser, CalendarDays } from 'lucide-react';

interface Reuniao { id: string; titulo: string; pauta: string | null; data: string; }
interface Operador { id: string; nome: string; setor: string | null; codigo: number | null; }

// ── Formulário de assinatura reutilizável ──────────────────────────────────────
// modoTeste=true: não grava em reuniao_presencas nem carrega jaAssinados

export function AssinaturaReuniaoPanel({
  reuniao,
  modoTeste = false,
}: {
  reuniao: { id: string; titulo: string; pauta: string | null; data: string };
  modoTeste?: boolean;
}) {
  const [operadores, setOperadores] = useState<Operador[]>([]);
  const [loadingOp, setLoadingOp] = useState(true);
  const [operadorId, setOperadorId] = useState('');
  const [jaAssinados, setJaAssinados] = useState<Set<string>>(new Set());
  const [salvando, setSalvando] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const desenhando = useRef(false);
  const temTraco = useRef(false);

  useEffect(() => {
    (supabase as any)
      .from('operadores')
      .select('id, nome, setor, codigo')
      .eq('ativo', true)
      .order('nome')
      .then(({ data }: any) => { setOperadores(data ?? []); setLoadingOp(false); });
  }, []);

  useEffect(() => {
    if (modoTeste) { setJaAssinados(new Set()); return; }
    (supabase as any)
      .from('reuniao_presencas')
      .select('operador_id')
      .eq('reuniao_id', reuniao.id)
      .then(({ data }: any) => setJaAssinados(new Set((data ?? []).map((p: any) => p.operador_id))));
  }, [reuniao.id, modoTeste]);

  const pos = (e: any) => {
    const c = canvasRef.current!; const rect = c.getBoundingClientRect();
    const p = e.touches ? e.touches[0] : e;
    return { x: (p.clientX - rect.left) * (c.width / rect.width), y: (p.clientY - rect.top) * (c.height / rect.height) };
  };
  const start = (e: any) => { e.preventDefault(); desenhando.current = true; const ctx = canvasRef.current!.getContext('2d')!; const { x, y } = pos(e); ctx.beginPath(); ctx.moveTo(x, y); };
  const move = (e: any) => { if (!desenhando.current) return; e.preventDefault(); const ctx = canvasRef.current!.getContext('2d')!; const { x, y } = pos(e); ctx.lineTo(x, y); ctx.strokeStyle = '#111'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.stroke(); temTraco.current = true; };
  const end = () => { desenhando.current = false; };
  const limpar = () => { const c = canvasRef.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); temTraco.current = false; };

  const confirmar = async () => {
    if (!operadorId) { toast({ title: 'Selecione seu nome', variant: 'destructive' }); return; }
    if (!temTraco.current) { toast({ title: 'Assine no quadro antes de confirmar', variant: 'destructive' }); return; }
    const op = operadores.find((o) => o.id === operadorId);

    if (modoTeste) {
      toast({ title: 'Presença confirmada!', description: `${op?.nome} — ${reuniao.titulo}` });
      setOperadorId('');
      limpar();
      return;
    }

    const assinatura = canvasRef.current!.toDataURL('image/png');
    setSalvando(true);
    const { error } = await (supabase as any).from('reuniao_presencas').insert({
      reuniao_id: reuniao.id, operador_id: operadorId, operador_nome: op?.nome ?? '', assinatura,
    });
    setSalvando(false);
    if (error) {
      const dup = (error as any).code === '23505';
      toast({ title: dup ? 'Você já assinou esta reunião' : 'Erro ao confirmar', description: dup ? undefined : error.message, variant: 'destructive' });
      if (dup) setJaAssinados((prev) => new Set([...prev, operadorId]));
      return;
    }
    toast({ title: 'Presença confirmada!', description: `${op?.nome} — ${reuniao.titulo}` });
    setJaAssinados((prev) => new Set([...prev, operadorId]));
    setOperadorId('');
    limpar();
  };

  const assuntos = reuniao.pauta
    ? reuniao.pauta.split('\n').map((l) => l.replace(/^✔\s*/, '').trim()).filter(Boolean)
    : [];

  if (loadingOp) return <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="flex flex-col sm:flex-row gap-4 h-full">

      {/* ── Coluna esquerda: Pauta ── */}
      {assuntos.length > 0 && (
        <div className="sm:w-[55%] rounded-xl border flex flex-col min-h-0">
          <div className="px-5 pt-4 pb-3 border-b">
            <p className="font-semibold text-[17px] leading-tight">{reuniao.titulo}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {new Date(reuniao.data + 'T12:00:00').toLocaleDateString('pt-BR')}
            </p>
          </div>
          <div className="px-5 py-3 overflow-y-auto flex-1">
            <p className="font-semibold text-sm text-muted-foreground uppercase tracking-wide mb-2">Pauta</p>
            <ul className="space-y-1.5">
              {assuntos.map((a, i) => (
                <li key={i} className="flex gap-2 items-start text-[15px] leading-snug">
                  <span className="shrink-0 text-muted-foreground mt-px">–</span>
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* ── Coluna direita: Assinatura ── */}
      <div className={`${assuntos.length > 0 ? 'sm:w-[45%]' : 'w-full'} rounded-xl border flex flex-col`}>
        <div className="px-5 pt-4 pb-2 border-b">
          <p className="font-semibold text-[17px]">Assinatura</p>
        </div>
        <div className="px-5 py-4 flex flex-col gap-4 flex-1">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Seu nome</label>
            <Select value={operadorId} onValueChange={setOperadorId}>
              <SelectTrigger><SelectValue placeholder="Selecione seu nome" /></SelectTrigger>
              <SelectContent>
                {operadores.map((o) => (
                  <SelectItem key={o.id} value={o.id} disabled={jaAssinados.has(o.id)}>
                    {o.codigo != null ? String(o.codigo).padStart(3, '0') + ' — ' : ''}{o.nome}{o.setor ? ` — ${o.setor}` : ''}{jaAssinados.has(o.id) ? ' (já assinou)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 flex-1 flex flex-col">
            <label className="text-sm font-medium">Quadro de assinatura</label>
            <canvas ref={canvasRef} width={600} height={200}
              className="w-full flex-1 min-h-[160px] max-h-[200px] rounded-lg border bg-white touch-none"
              onMouseDown={start} onMouseMove={move} onMouseUp={end} onMouseLeave={end}
              onTouchStart={start} onTouchMove={move} onTouchEnd={end} />
            <p className="text-center text-xs text-muted-foreground">Assine aqui</p>
          </div>

          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={limpar} className="flex-1">
              <Eraser className="h-4 w-4 mr-1" /> Limpar
            </Button>
            <Button onClick={confirmar} disabled={salvando} className="flex-1 bg-status-done hover:bg-status-done/90 text-primary-foreground">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
              Confirmar
            </Button>
          </div>
        </div>
      </div>

    </div>
  );
}

// ── Tela do totem ──────────────────────────────────────────────────────────────

export default function ReunioesOperador() {
  const [reunioes, setReunioes] = useState<Reuniao[]>([]);
  const [loading, setLoading] = useState(true);
  const [reuniaoSel, setReuniaoSel] = useState<Reuniao | null>(null);

  useEffect(() => {
    (supabase as any)
      .from('reunioes')
      .select('id, titulo, pauta, data')
      .eq('status', 'aberta')
      .order('data', { ascending: false })
      .then(({ data }: any) => { setReunioes(data ?? []); setLoading(false); });
  }, []);

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (reunioes.length === 0) return <div className="max-w-xl mx-auto text-center text-muted-foreground py-10">Nenhuma reunião aberta no momento.</div>;

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] max-w-5xl mx-auto gap-4">
      <h1 className="text-lg font-bold flex items-center gap-2 shrink-0">
        <CalendarDays className="h-5 w-5 text-primary" /> Reuniões abertas
      </h1>

      {!reuniaoSel ? (
        <div className="space-y-2">
          {reunioes.map((r) => (
            <button key={r.id} onClick={() => setReuniaoSel(r)}
              className="w-full text-left rounded-lg border p-3 transition-colors hover:bg-accent">
              <p className="font-semibold">{r.titulo}</p>
              <p className="text-xs text-muted-foreground">{new Date(r.data + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0 gap-3">
          <button onClick={() => setReuniaoSel(null)} className="self-start text-sm text-muted-foreground hover:text-foreground transition-colors">
            ← Voltar para a lista
          </button>
          <div className="flex-1 min-h-0">
            <AssinaturaReuniaoPanel reuniao={reuniaoSel} />
          </div>
        </div>
      )}
    </div>
  );
}
