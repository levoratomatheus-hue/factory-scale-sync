import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Users, ChevronUp, ChevronDown } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { diasUteis, subDias } from '@/lib/diasUteis';

// ── Interfaces ────────────────────────────────────────────────────────────────

interface Operador { id: string; nome: string; setor: string | null; codigo: number | null; }
interface Falta { id: string; operador_id: string; data: string; com_atestado: boolean; justificada: boolean; observacao: string | null; }
interface FaltaRow { faltou: boolean; com_atestado: boolean; justificada: boolean; observacao: string; }

// ── Helpers ───────────────────────────────────────────────────────────────────

function today() { return new Date().toISOString().split('T')[0]; }

function tresAtras() {
  const d = new Date();
  d.setMonth(d.getMonth() - 3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtDate(iso: string) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function fmtMes(yyyymm: string) {
  const [y, m] = yyyymm.split('-');
  const nomes = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return `${nomes[Number(m) - 1]}/${y.slice(2)}`;
}

function calcBradford(dates: string[]) {
  if (dates.length === 0) return { S: 0, D: 0, bradford: 0 };
  const sorted = [...dates].sort();
  let S = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + 'T12:00:00');
    const curr = new Date(sorted[i] + 'T12:00:00');
    const diff = Math.round((curr.getTime() - prev.getTime()) / 86_400_000);
    if (diff > 1) S++;
  }
  const D = sorted.length;
  return { S, D, bradford: S * S * D };
}

function bradfordColor(b: number) {
  if (b >= 400) return 'text-red-600 dark:text-red-400';
  if (b >= 100) return 'text-amber-600 dark:text-amber-400';
  return 'text-green-700 dark:text-green-400';
}

// ── Lançar Faltas ─────────────────────────────────────────────────────────────

function LancarFaltas({ operadores, perfilNome }: { operadores: Operador[]; perfilNome: string }) {
  const [data, setData] = useState(today);
  const [setorFiltro, setSetorFiltro] = useState('');
  const [rows, setRows] = useState<Record<string, FaltaRow>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const setores = useMemo(
    () => [...new Set(operadores.map(o => o.setor).filter(Boolean))].sort() as string[],
    [operadores],
  );

  const opsFiltrados = useMemo(
    () => operadores.filter(o => !setorFiltro || o.setor === setorFiltro),
    [operadores, setorFiltro],
  );

  useEffect(() => {
    setLoading(true);
    (supabase as any)
      .from('faltas')
      .select('operador_id, com_atestado, justificada, observacao')
      .eq('data', data)
      .then(({ data: d }: any) => {
        const next: Record<string, FaltaRow> = {};
        operadores.forEach(o => { next[o.id] = { faltou: false, com_atestado: false, justificada: false, observacao: '' }; });
        (d ?? []).forEach((f: any) => {
          if (next[f.operador_id]) {
            next[f.operador_id] = { faltou: true, com_atestado: f.com_atestado, justificada: f.justificada, observacao: f.observacao ?? '' };
          }
        });
        setRows(next);
        setLoading(false);
      });
  }, [data, operadores]);

  const updateRow = (id: string, field: keyof FaltaRow, value: boolean | string) => {
    setRows(prev => {
      const row = prev[id] ?? { faltou: false, com_atestado: false, justificada: false, observacao: '' };
      const updated = { ...row, [field]: value };
      if (field === 'faltou' && !value) { updated.com_atestado = false; updated.justificada = false; updated.observacao = ''; }
      return { ...prev, [id]: updated };
    });
  };

  const salvar = async () => {
    setSaving(true);
    const upsertData = operadores
      .filter(o => rows[o.id]?.faltou)
      .map(o => ({
        operador_id: o.id, data,
        com_atestado: rows[o.id].com_atestado,
        justificada: rows[o.id].justificada,
        observacao: rows[o.id].observacao.trim() || null,
        criado_por: perfilNome,
      }));
    const deletarIds = operadores.filter(o => !rows[o.id]?.faltou).map(o => o.id);

    const erros: string[] = [];
    if (upsertData.length > 0) {
      const { error } = await (supabase as any).from('faltas').upsert(upsertData, { onConflict: 'operador_id,data' });
      if (error) erros.push(error.message);
    }
    if (deletarIds.length > 0) {
      const { error } = await (supabase as any).from('faltas').delete().eq('data', data).in('operador_id', deletarIds);
      if (error) erros.push(error.message);
    }
    setSaving(false);
    if (erros.length) { toast({ title: 'Erro ao salvar', description: erros[0], variant: 'destructive' }); return; }
    toast({ title: 'Faltas salvas!' });
  };

  const grupos = useMemo(() => {
    const ss = [...new Set(opsFiltrados.map(o => o.setor ?? 'Sem setor'))].sort();
    return ss.map(s => ({ setor: s, ops: opsFiltrados.filter(o => (o.setor ?? 'Sem setor') === s) }));
  }, [opsFiltrados]);

  const totalFaltas = Object.values(rows).filter(r => r.faltou).length;

  return (
    <div className="space-y-4">
      <div className="flex gap-3 flex-wrap items-end">
        <div className="space-y-1">
          <label className="text-sm font-medium">Data</label>
          <Input type="date" value={data} onChange={e => setData(e.target.value)} className="w-44" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Setor</label>
          <Select value={setorFiltro || '__todos__'} onValueChange={v => setSetorFiltro(v === '__todos__' ? '' : v)}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Todos os setores" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__todos__">Todos os setores</SelectItem>
              {setores.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={salvar} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          Salvar{totalFaltas > 0 ? ` (${totalFaltas} falta${totalFaltas !== 1 ? 's' : ''})` : ''}
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="space-y-6">
          {grupos.map(({ setor, ops }) => (
            <div key={setor}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{setor}</p>
              <div className="rounded-xl border overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/40 text-xs text-muted-foreground">
                      <th className="text-left px-3 py-2 font-medium">Funcionário</th>
                      <th className="px-3 py-2 font-medium text-center w-20">Faltou</th>
                      <th className="px-3 py-2 font-medium text-center w-24">Atestado</th>
                      <th className="px-3 py-2 font-medium text-center w-24">Justificada</th>
                      <th className="px-3 py-2 font-medium text-left">Observação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ops.map((op, i) => {
                      const row = rows[op.id] ?? { faltou: false, com_atestado: false, justificada: false, observacao: '' };
                      return (
                        <tr key={op.id} className={`border-t ${row.faltou ? 'bg-red-50 dark:bg-red-950/20' : i % 2 === 0 ? '' : 'bg-muted/20'}`}>
                          <td className="px-3 py-2">
                            <span className="font-medium">{op.nome}</span>
                            {op.codigo != null && <span className="ml-2 text-xs text-muted-foreground font-mono">{String(op.codigo).padStart(3, '0')}</span>}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <input type="checkbox" checked={row.faltou}
                              onChange={e => updateRow(op.id, 'faltou', e.target.checked)}
                              className="h-4 w-4 accent-red-500 cursor-pointer" />
                          </td>
                          <td className="px-3 py-2 text-center">
                            <input type="checkbox" checked={row.com_atestado} disabled={!row.faltou}
                              onChange={e => updateRow(op.id, 'com_atestado', e.target.checked)}
                              className="h-4 w-4 accent-primary cursor-pointer disabled:opacity-40 disabled:cursor-default" />
                          </td>
                          <td className="px-3 py-2 text-center">
                            <input type="checkbox" checked={row.justificada} disabled={!row.faltou}
                              onChange={e => updateRow(op.id, 'justificada', e.target.checked)}
                              className="h-4 w-4 accent-primary cursor-pointer disabled:opacity-40 disabled:cursor-default" />
                          </td>
                          <td className="px-3 py-2 min-w-[180px]">
                            {row.faltou ? (
                              <div className="space-y-0.5">
                                <input value={row.observacao}
                                  onChange={e => updateRow(op.id, 'observacao', e.target.value)}
                                  placeholder="Observação opcional"
                                  maxLength={200}
                                  className="w-full bg-transparent text-sm border-0 border-b border-input focus:outline-none focus:border-primary px-1 py-0.5"
                                />
                                <p className="text-[10px] text-muted-foreground">Não registre informações de saúde (doença, CID).</p>
                              </div>
                            ) : (
                              <span className="text-muted-foreground/40 text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Análise ───────────────────────────────────────────────────────────────────

function AnaliseFaltas({ operadores }: { operadores: Operador[] }) {
  const [de, setDe] = useState(tresAtras);
  const [ate, setAte] = useState(today);
  const [setorFiltro, setSetorFiltro] = useState('');
  const [opFiltro, setOpFiltro] = useState('');
  const [faltas, setFaltas] = useState<Falta[]>([]);
  const [loading, setLoading] = useState(false);
  const [sortCol, setSortCol] = useState('total');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [histOp, setHistOp] = useState<Operador | null>(null);

  const loadFaltas = useCallback(async () => {
    setLoading(true);
    const { data } = await (supabase as any)
      .from('faltas')
      .select('id, operador_id, data, com_atestado, justificada, observacao')
      .gte('data', de).lte('data', ate).order('data');
    setFaltas(data ?? []);
    setLoading(false);
  }, [de, ate]);

  useEffect(() => { loadFaltas(); }, [loadFaltas]);

  const opMap = useMemo(() => new Map(operadores.map(o => [o.id, o])), [operadores]);

  const faltasFiltradas = useMemo(() => faltas.filter(f => {
    const op = opMap.get(f.operador_id);
    if (!op) return false;
    if (setorFiltro && op.setor !== setorFiltro) return false;
    if (opFiltro && f.operador_id !== opFiltro) return false;
    return true;
  }), [faltas, opMap, setorFiltro, opFiltro]);

  const kpis = useMemo(() => {
    const total = faltasFiltradas.length;
    const comAtestado = faltasFiltradas.filter(f => f.com_atestado).length;
    const justificadas = faltasFiltradas.filter(f => f.justificada).length;
    const opsAtivos = setorFiltro ? operadores.filter(o => o.setor === setorFiltro).length : operadores.length;
    const du = diasUteis(subDias(de, 1), ate);
    const taxa = opsAtivos > 0 && du > 0 ? (total / (opsAtivos * du)) * 100 : 0;
    return { total, comAtestado, semAtestado: total - comAtestado, justificadas, injustificadas: total - justificadas, taxa, du };
  }, [faltasFiltradas, operadores, de, ate, setorFiltro]);

  const ranking = useMemo(() => {
    const byOp = new Map<string, Falta[]>();
    faltasFiltradas.forEach(f => {
      if (!byOp.has(f.operador_id)) byOp.set(f.operador_id, []);
      byOp.get(f.operador_id)!.push(f);
    });
    const rows = [...byOp.entries()].map(([opId, fs]) => {
      const op = opMap.get(opId);
      const { S, D, bradford } = calcBradford(fs.map(f => f.data));
      const ultima = [...fs].sort((a, b) => b.data.localeCompare(a.data))[0]?.data ?? '';
      return {
        opId, nome: op?.nome ?? '?', setor: op?.setor ?? '',
        total: fs.length,
        comAtestado: fs.filter(f => f.com_atestado).length,
        semAtestado: fs.filter(f => !f.com_atestado).length,
        injustificadas: fs.filter(f => !f.justificada).length,
        ultimaFalta: ultima, S, D, bradford,
      };
    });
    return rows.sort((a, b) => {
      const v = (r: typeof rows[0]): number | string => {
        switch (sortCol) {
          case 'nome': return r.nome;
          case 'comAtestado': return r.comAtestado;
          case 'semAtestado': return r.semAtestado;
          case 'injustificadas': return r.injustificadas;
          case 'ultimaFalta': return r.ultimaFalta;
          case 'bradford': return r.bradford;
          default: return r.total;
        }
      };
      const va = v(a), vb = v(b);
      if (typeof va === 'string') return sortDir === 'asc' ? va.localeCompare(vb as string) : (vb as string).localeCompare(va);
      return sortDir === 'asc' ? (va as number) - (vb as number) : (vb as number) - (va as number);
    });
  }, [faltasFiltradas, opMap, sortCol, sortDir]);

  const chartMes = useMemo(() => {
    const m = new Map<string, { ca: number; sa: number }>();
    faltasFiltradas.forEach(f => {
      const k = f.data.slice(0, 7);
      if (!m.has(k)) m.set(k, { ca: 0, sa: 0 });
      const e = m.get(k)!;
      if (f.com_atestado) e.ca++; else e.sa++;
    });
    return [...m.entries()].sort().map(([k, v]) => ({ mes: fmtMes(k), 'Com atestado': v.ca, 'Sem atestado': v.sa }));
  }, [faltasFiltradas]);

  const chartDia = useMemo(() => {
    const c = [0, 0, 0, 0, 0, 0, 0];
    faltasFiltradas.forEach(f => { c[new Date(f.data + 'T12:00:00').getDay()]++; });
    return ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d, i) => ({ dia: d, Faltas: c[i] }));
  }, [faltasFiltradas]);

  const chartSetor = useMemo(() => {
    const m = new Map<string, number>();
    faltasFiltradas.forEach(f => {
      const s = opMap.get(f.operador_id)?.setor ?? 'Sem setor';
      m.set(s, (m.get(s) ?? 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([setor, Faltas]) => ({ setor, Faltas }));
  }, [faltasFiltradas, opMap]);

  const setores = useMemo(() => [...new Set(operadores.map(o => o.setor).filter(Boolean))].sort() as string[], [operadores]);
  const opsParaFiltro = useMemo(
    () => (setorFiltro ? operadores.filter(o => o.setor === setorFiltro) : operadores).sort((a, b) => a.nome.localeCompare(b.nome)),
    [operadores, setorFiltro],
  );

  const histFaltas = useMemo(() =>
    histOp ? faltas.filter(f => f.operador_id === histOp.id).sort((a, b) => b.data.localeCompare(a.data)) : [],
    [histOp, faltas],
  );

  const toggleSort = (col: string) => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('desc'); }
  };
  const SortIco = ({ col }: { col: string }) => sortCol === col
    ? (sortDir === 'desc' ? <ChevronDown className="inline h-3 w-3 ml-0.5" /> : <ChevronUp className="inline h-3 w-3 ml-0.5" />)
    : <ChevronDown className="inline h-3 w-3 ml-0.5 opacity-20" />;

  const kpiCard = (label: string, val: string | number, sub?: string) => (
    <div className="rounded-xl border p-4 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold">{val}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Filtros */}
      <div className="flex gap-3 flex-wrap items-end">
        <div className="space-y-1">
          <label className="text-sm font-medium">De</label>
          <Input type="date" value={de} onChange={e => setDe(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Até</label>
          <Input type="date" value={ate} onChange={e => setAte(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Setor</label>
          <Select value={setorFiltro || '__todos__'} onValueChange={v => { setSetorFiltro(v === '__todos__' ? '' : v); setOpFiltro(''); }}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Todos" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__todos__">Todos os setores</SelectItem>
              {setores.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Funcionário</label>
          <Select value={opFiltro || '__todos__'} onValueChange={v => setOpFiltro(v === '__todos__' ? '' : v)}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Todos" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__todos__">Todos</SelectItem>
              {opsParaFiltro.map(o => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {kpiCard('Total de faltas', kpis.total)}
            {kpiCard('Com atestado', kpis.comAtestado)}
            {kpiCard('Sem atestado', kpis.semAtestado)}
            {kpiCard('Justificadas', kpis.justificadas)}
            {kpiCard('Injustificadas', kpis.injustificadas)}
            {kpiCard('Absenteísmo', `${kpis.taxa.toFixed(2).replace('.', ',')}%`, `${kpis.du} dias úteis`)}
          </div>

          {/* Gráficos */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Por mês */}
            <div className="rounded-xl border p-4 md:col-span-2">
              <p className="text-sm font-semibold mb-3">Faltas por mês</p>
              {chartMes.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">Sem dados</p>
              ) : (
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={chartMes} margin={{ top: 0, right: 8, left: -20, bottom: 0 }}>
                    <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Com atestado" stackId="a" fill="#3b82f6" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="Sem atestado" stackId="a" fill="#ef4444" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Por dia da semana */}
            <div className="rounded-xl border p-4">
              <p className="text-sm font-semibold mb-3">Por dia da semana</p>
              {faltasFiltradas.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">Sem dados</p>
              ) : (
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={chartDia} margin={{ top: 0, right: 8, left: -20, bottom: 0 }}>
                    <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="Faltas" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Por setor */}
            <div className="rounded-xl border p-4 md:col-span-3">
              <p className="text-sm font-semibold mb-3">Por setor</p>
              {chartSetor.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">Sem dados</p>
              ) : (
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={chartSetor} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="setor" tick={{ fontSize: 11 }} width={130} />
                    <Tooltip />
                    <Bar dataKey="Faltas" fill="#8b5cf6" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Ranking */}
          {ranking.length > 0 && (
            <div className="rounded-xl border overflow-hidden">
              <p className="text-sm font-semibold px-4 py-3 border-b">Ranking por funcionário</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/40 text-xs text-muted-foreground">
                      {[
                        ['nome', 'Funcionário'], ['total', 'Total'], ['comAtestado', 'C/ atestado'],
                        ['semAtestado', 'S/ atestado'], ['injustificadas', 'Injustificadas'],
                        ['ultimaFalta', 'Última falta'], ['bradford', 'Bradford (S²×D)'],
                      ].map(([col, label]) => (
                        <th key={col} onClick={() => toggleSort(col)}
                          className="px-3 py-2 font-medium text-left cursor-pointer hover:text-foreground select-none whitespace-nowrap">
                          {label}<SortIco col={col} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ranking.map((r, i) => (
                      <tr key={r.opId}
                        onClick={() => setHistOp(opMap.get(r.opId) ?? null)}
                        className={`border-t cursor-pointer hover:bg-accent/50 transition-colors ${i % 2 === 0 ? '' : 'bg-muted/20'}`}>
                        <td className="px-3 py-2 font-medium">{r.nome}<span className="ml-1.5 text-xs text-muted-foreground">{r.setor}</span></td>
                        <td className="px-3 py-2 text-center font-semibold">{r.total}</td>
                        <td className="px-3 py-2 text-center">{r.comAtestado}</td>
                        <td className="px-3 py-2 text-center">{r.semAtestado}</td>
                        <td className="px-3 py-2 text-center">{r.injustificadas}</td>
                        <td className="px-3 py-2 text-center">{r.ultimaFalta ? fmtDate(r.ultimaFalta) : '—'}</td>
                        <td className={`px-3 py-2 text-center font-mono font-semibold ${bradfordColor(r.bradford)}`}>
                          {r.bradford}<span className="ml-1 text-[10px] font-normal text-muted-foreground">S={r.S} D={r.D}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {faltasFiltradas.length === 0 && !loading && (
            <p className="text-sm text-muted-foreground text-center py-8">Nenhuma falta registrada no período.</p>
          )}
        </>
      )}

      {/* Histórico individual */}
      <Dialog open={histOp !== null} onOpenChange={o => { if (!o) setHistOp(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Histórico — {histOp?.nome}</DialogTitle>
          </DialogHeader>
          {histFaltas.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">Nenhuma falta no período carregado.</p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto space-y-1 pr-1">
              {histFaltas.map(f => (
                <div key={f.id} className="flex items-start gap-3 rounded-md border px-3 py-2 text-sm">
                  <span className="font-mono font-medium shrink-0">{fmtDate(f.data)}</span>
                  <div className="flex flex-wrap gap-1.5 flex-1">
                    {f.com_atestado && <span className="text-[11px] bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 px-1.5 py-0.5 rounded-full">Atestado</span>}
                    {f.justificada && <span className="text-[11px] bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300 px-1.5 py-0.5 rounded-full">Justificada</span>}
                    {!f.justificada && !f.com_atestado && <span className="text-[11px] bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 px-1.5 py-0.5 rounded-full">Injustificada</span>}
                    {f.observacao && <span className="text-muted-foreground">{f.observacao}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function Faltas({ perfilNome }: { perfilNome: string }) {
  const [tab, setTab] = useState<'lancar' | 'analise'>('lancar');
  const [operadores, setOperadores] = useState<Operador[]>([]);
  const [loadingOp, setLoadingOp] = useState(true);

  useEffect(() => {
    (supabase as any)
      .from('operadores')
      .select('id, nome, setor, codigo')
      .eq('ativo', true)
      .order('setor').order('nome')
      .then(({ data }: any) => { setOperadores(data ?? []); setLoadingOp(false); });
  }, []);

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <h1 className="text-xl font-bold flex items-center gap-2">
        <Users className="h-5 w-5 text-primary" /> Faltas
      </h1>

      <div className="flex gap-0 border-b">
        {(['lancar', 'analise'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {t === 'lancar' ? 'Lançar faltas' : 'Análise'}
          </button>
        ))}
      </div>

      {loadingOp ? (
        <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : tab === 'lancar' ? (
        <LancarFaltas operadores={operadores} perfilNome={perfilNome} />
      ) : (
        <AnaliseFaltas operadores={operadores} />
      )}
    </div>
  );
}
