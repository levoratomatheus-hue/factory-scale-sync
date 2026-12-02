import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { Loader2, Search, Hash, RefreshCw, CheckCircle2 } from 'lucide-react';

interface MP {
  id: string;
  cod_tid: string;
  materia_prima: string;
  cod_zc: string | null;
  fornecedor: string | null;
}

export default function CodigosInternosMP() {
  const [lista, setLista] = useState<MP[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<'todos' | 'com_codigo' | 'sem_codigo'>('todos');
  const [editados, setEditados] = useState<Record<string, { cod_zc?: string; fornecedor?: string }>>({});
  const [salvando, setSalvando] = useState<Record<string, boolean>>({});

  const fetchLista = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from('estoque_mp')
      .select('id, cod_tid, materia_prima, cod_zc, fornecedor')
      .order('materia_prima', { ascending: true });
    if (error) {
      toast({ title: 'Erro ao carregar matérias-primas', description: error.message, variant: 'destructive' });
    } else {
      setLista(data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchLista(); }, [fetchLista]);

  const valorCodZc = (mp: MP) =>
    editados[mp.id]?.cod_zc !== undefined ? editados[mp.id].cod_zc! : (mp.cod_zc ?? '');

  const valorFornecedor = (mp: MP) =>
    editados[mp.id]?.fornecedor !== undefined ? editados[mp.id].fornecedor! : (mp.fornecedor ?? '');

  const foiAlterado = (mp: MP) => {
    const e = editados[mp.id];
    if (!e) return false;
    if (e.cod_zc !== undefined && e.cod_zc !== (mp.cod_zc ?? '')) return true;
    if (e.fornecedor !== undefined && e.fornecedor !== (mp.fornecedor ?? '')) return true;
    return false;
  };

  function setCampo(id: string, campo: 'cod_zc' | 'fornecedor', valor: string) {
    setEditados(prev => ({ ...prev, [id]: { ...prev[id], [campo]: valor } }));
  }

  async function salvar(mp: MP) {
    const novoCodZc = (editados[mp.id]?.cod_zc ?? mp.cod_zc ?? '').trim();
    const novoFornecedor = (editados[mp.id]?.fornecedor ?? mp.fornecedor ?? '').trim();
    setSalvando(prev => ({ ...prev, [mp.id]: true }));
    const { error } = await (supabase as any)
      .from('estoque_mp')
      .update({ cod_zc: novoCodZc || null, fornecedor: novoFornecedor || null })
      .eq('id', mp.id);
    setSalvando(prev => ({ ...prev, [mp.id]: false }));
    if (error) {
      toast({ title: 'Erro ao salvar', description: error.message, variant: 'destructive' });
      return;
    }
    setLista(prev => prev.map(m =>
      m.id === mp.id ? { ...m, cod_zc: novoCodZc || null, fornecedor: novoFornecedor || null } : m
    ));
    setEditados(prev => { const n = { ...prev }; delete n[mp.id]; return n; });
    toast({ title: 'Salvo' });
  }

  const listaBusca = lista.filter(mp => {
    if (filtro === 'com_codigo' && !mp.cod_zc) return false;
    if (filtro === 'sem_codigo' && !!mp.cod_zc) return false;
    if (!busca.trim()) return true;
    const q = busca.toLowerCase();
    return (
      mp.materia_prima.toLowerCase().includes(q) ||
      mp.cod_tid.toLowerCase().includes(q) ||
      (mp.cod_zc ?? '').toLowerCase().includes(q) ||
      (mp.fornecedor ?? '').toLowerCase().includes(q)
    );
  });

  const semCodigo = lista.filter(mp => !mp.cod_zc).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Hash className="h-6 w-6 text-primary" />
          <div>
            <h2 className="text-xl font-bold">Códigos Internos MP</h2>
            <p className="text-sm text-muted-foreground">
              {lista.length} matéria{lista.length !== 1 ? 's-primas' : '-prima'}
              {semCodigo > 0 && (
                <span className="ml-2 text-amber-600 dark:text-amber-400 font-medium">
                  · {semCodigo} sem código ZC
                </span>
              )}
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={fetchLista} className="gap-1.5">
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </Button>
      </div>

      {/* Busca + Filtros */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={busca}
            onChange={e => setBusca(e.target.value)}
            placeholder="Buscar por nome, cód. TID ou cód. ZC..."
            className="pl-9 w-72"
          />
        </div>
        <div className="flex gap-1.5">
          {([
            { id: 'todos',      label: 'Todos' },
            { id: 'com_codigo', label: 'Com código ZC' },
            { id: 'sem_codigo', label: 'Sem código ZC' },
          ] as const).map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setFiltro(id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                filtro === id
                  ? id === 'sem_codigo'
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'bg-primary text-primary-foreground border-primary'
                  : 'border-border bg-background text-muted-foreground hover:border-foreground/40'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Legenda */}
      <p className="text-xs text-muted-foreground">
        O <span className="font-semibold">Cód. TID</span> é o código já cadastrado no sistema.
        O <span className="font-semibold">Cód. Interno ZC</span> é definido por você.
        Clique no campo e pressione Enter ou o botão <span className="font-semibold">Salvar</span> para confirmar.
      </p>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
        </div>
      ) : listaBusca.length === 0 ? (
        <div className="rounded-lg border bg-card py-12 text-center text-muted-foreground text-sm">
          {busca ? 'Nenhuma matéria-prima encontrada.' : 'Nenhuma matéria-prima cadastrada no estoque ZC.'}
        </div>
      ) : (
        <div className="rounded-xl border overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50 border-b">
                <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground">Matéria-Prima</th>
                <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-36">Cód. TID</th>
                <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-52">Cód. Interno ZC</th>
                <th className="text-left px-4 py-2.5 font-semibold text-xs uppercase tracking-wide text-muted-foreground w-52">Fornecedor</th>
                <th className="px-4 py-2.5 w-20"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {listaBusca.map(mp => {
                const alterado = foiAlterado(mp);
                const salvandoThis = salvando[mp.id] ?? false;
                return (
                  <tr key={mp.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-2.5 font-medium">{mp.materia_prima}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{mp.cod_tid}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        {!alterado && mp.cod_zc && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                        )}
                        <Input
                          value={valorCodZc(mp)}
                          onChange={e => setCampo(mp.id, 'cod_zc', e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter' && alterado) salvar(mp); }}
                          placeholder="Ex: ZC-001"
                          className="h-8 text-sm w-36"
                          disabled={salvandoThis}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <Input
                        value={valorFornecedor(mp)}
                        onChange={e => setCampo(mp.id, 'fornecedor', e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && alterado) salvar(mp); }}
                        placeholder="Nome do fornecedor..."
                        className="h-8 text-sm w-44"
                        disabled={salvandoThis}
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      {alterado && (
                        <Button
                          size="sm"
                          onClick={() => salvar(mp)}
                          disabled={salvandoThis}
                          className="h-8 px-3 text-xs"
                        >
                          {salvandoThis ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Salvar'}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
