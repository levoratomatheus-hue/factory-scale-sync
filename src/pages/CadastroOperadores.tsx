import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Users, Pencil, Check, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const SETORES = ['Pesagem', 'Operadores de Linha', 'Mistura', 'Laboratório', 'Qualidade', 'Gestor da Produção', 'Técnico de Manutenção'] as const;
type Setor = typeof SETORES[number];

interface Operador {
  id: string;
  nome: string;
  ativo: boolean;
  setor: string;
  codigo: number | null;
}

function fmtCodigo(codigo: number | null | undefined) {
  return codigo != null ? String(codigo).padStart(3, '0') : '—';
}

function OperadorRow({
  op,
  editingId,
  editSetor,
  savingEdit,
  togglingId,
  onStartEdit,
  onChangeSetor,
  onSaveSetor,
  onCancelEdit,
  onToggle,
}: {
  op: Operador;
  editingId: string | null;
  editSetor: string;
  savingEdit: boolean;
  togglingId: string | null;
  onStartEdit: (op: Operador) => void;
  onChangeSetor: (s: string) => void;
  onSaveSetor: (id: string) => void;
  onCancelEdit: () => void;
  onToggle: (id: string, ativo: boolean) => void;
}) {
  const editing = editingId === op.id;
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-md border bg-background">
      <span className="text-xs font-mono text-muted-foreground shrink-0 w-7">{fmtCodigo(op.codigo)}</span>
      <span className={`text-sm flex-1 min-w-0 truncate ${!op.ativo ? "text-muted-foreground line-through" : ""}`}>{op.nome}</span>
      {editing ? (
        <>
          <Select value={editSetor} onValueChange={onChangeSetor}>
            <SelectTrigger className="w-48 h-7 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SETORES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <button onClick={() => onSaveSetor(op.id)} disabled={savingEdit} className="text-green-600 hover:text-green-700 disabled:opacity-50" title="Salvar">
            {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          </button>
          <button onClick={onCancelEdit} className="text-muted-foreground hover:text-foreground" title="Cancelar">
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <button onClick={() => onStartEdit(op)} className="text-muted-foreground hover:text-foreground" title="Editar setor">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        onClick={() => onToggle(op.id, op.ativo)}
        disabled={togglingId === op.id}
        className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors disabled:opacity-50 shrink-0 ${
          op.ativo
            ? "bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 dark:bg-red-900/20 dark:border-red-700 dark:text-red-400"
            : "bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 dark:bg-green-900/20 dark:border-green-700 dark:text-green-400"
        }`}
      >
        {togglingId === op.id ? <Loader2 className="h-3 w-3 animate-spin inline" /> : op.ativo ? "Desativar" : "Reativar"}
      </button>
    </div>
  );
}

export default function CadastroOperadores() {
  const [operadores, setOperadores] = useState<Operador[]>([]);
  const [loading, setLoading] = useState(true);
  const [novoNome, setNovoNome] = useState("");
  const [novoSetor, setNovoSetor] = useState<string>(SETORES[0]);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSetor, setEditSetor] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [dupDialog, setDupDialog] = useState<{ nome: string; codigoFmt: string } | null>(null);
  const [pendingNome, setPendingNome] = useState("");
  const [pendingSetor, setPendingSetor] = useState("");

  const fetchOperadores = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("operadores")
      .select("id, nome, ativo, setor, codigo")
      .order("nome");
    setOperadores(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { fetchOperadores(); }, [fetchOperadores]);

  async function inserirOperador(nome: string, setor: string) {
    setSaving(true);
    const { data: inserted, error } = await (supabase as any)
      .from("operadores")
      .insert({ nome, ativo: true, setor })
      .select("codigo")
      .single();
    setSaving(false);
    if (error) {
      toast({ title: "Erro ao adicionar operador", description: error.message, variant: "destructive" });
      return;
    }
    setNovoNome("");
    toast({ title: `Operador cadastrado com o código ${fmtCodigo(inserted?.codigo ?? null)}` });
    await fetchOperadores();
  }

  async function adicionar() {
    const nome = novoNome.trim();
    if (!nome) return;
    setSaving(true);
    const { data: existing } = await (supabase as any)
      .from("operadores")
      .select("nome, codigo")
      .eq("nome", nome)
      .limit(1);
    setSaving(false);
    if (existing && existing.length > 0) {
      const dup = existing[0];
      setPendingNome(nome);
      setPendingSetor(novoSetor);
      setDupDialog({ nome: dup.nome, codigoFmt: fmtCodigo(dup.codigo) });
      return;
    }
    await inserirOperador(nome, novoSetor);
  }

  async function salvarSetor(id: string) {
    setSavingEdit(true);
    const { error } = await (supabase as any).from("operadores").update({ setor: editSetor }).eq("id", id);
    setSavingEdit(false);
    if (error) { toast({ title: "Erro ao atualizar setor", description: error.message, variant: "destructive" }); return; }
    setEditingId(null);
    toast({ title: "Setor atualizado" });
    await fetchOperadores();
  }

  async function toggleAtivo(id: string, ativo: boolean) {
    setTogglingId(id);
    const { error } = await (supabase as any).from("operadores").update({ ativo: !ativo }).eq("id", id);
    setTogglingId(null);
    if (error) { toast({ title: "Erro ao atualizar operador", description: error.message, variant: "destructive" }); return; }
    toast({ title: ativo ? "Operador desativado" : "Operador reativado" });
    await fetchOperadores();
  }

  const rowProps = {
    editingId, editSetor, savingEdit, togglingId,
    onStartEdit: (op: Operador) => { setEditingId(op.id); setEditSetor(op.setor ?? ""); },
    onChangeSetor: setEditSetor,
    onSaveSetor: salvarSetor,
    onCancelEdit: () => setEditingId(null),
    onToggle: toggleAtivo,
  };

  const grupos = SETORES.map((setor) => ({
    setor,
    ops: operadores.filter((o) => o.setor === setor),
  }));
  const semSetor = operadores.filter((o) => !SETORES.includes(o.setor as Setor));

  return (
    <div className="max-w-2xl mx-auto space-y-6 py-4">
      <div className="flex items-center gap-2">
        <Users className="h-5 w-5 text-primary" />
        <h2 className="text-xl font-bold">Cadastro de Operadores</h2>
      </div>

      {/* Formulário de adição */}
      <div className="rounded-xl border p-4 space-y-3">
        <p className="font-semibold text-sm">Novo operador</p>
        <div className="flex gap-2 flex-wrap">
          <Input
            value={novoNome}
            onChange={(e) => setNovoNome(e.target.value)}
            placeholder="Nome"
            className="flex-1 min-w-40"
            onKeyDown={(e) => { if (e.key === "Enter") adicionar(); }}
          />
          <Select value={novoSetor} onValueChange={setNovoSetor}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SETORES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button onClick={adicionar} disabled={saving || !novoNome.trim()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Adicionar"}
          </Button>
        </div>
      </div>

      {/* Lista agrupada por setor */}
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : operadores.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">Nenhum operador cadastrado.</p>
      ) : (
        <div className="space-y-5">
          {grupos.map(({ setor, ops }) => ops.length === 0 ? null : (
            <div key={setor}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{setor}</p>
              <div className="space-y-1.5">
                {ops.map((op) => <OperadorRow key={op.id} op={op} {...rowProps} />)}
              </div>
            </div>
          ))}
          {semSetor.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Sem setor</p>
              <div className="space-y-1.5">
                {semSetor.map((op) => <OperadorRow key={op.id} op={op} {...rowProps} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Confirmação de nome duplicado */}
      <AlertDialog open={dupDialog !== null} onOpenChange={(o) => { if (!o) setDupDialog(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Nome já cadastrado</AlertDialogTitle>
            <AlertDialogDescription>
              Já existe <strong>{dupDialog?.nome}</strong> ({dupDialog?.codigoFmt}). Deseja cadastrar outro operador com o mesmo nome?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDupDialog(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { setDupDialog(null); await inserirOperador(pendingNome, pendingSetor); }}>
              Cadastrar assim mesmo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
