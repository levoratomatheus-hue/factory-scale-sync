import { useEffect, useMemo, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Collapsible, CollapsibleTrigger, CollapsibleContent,
} from "@/components/ui/collapsible";
import { toast } from "@/hooks/use-toast";
import {
  Plus, Pencil, Trash2, Loader2, Wrench, ChevronDown, ChevronRight, X,
  MoreVertical, GripVertical, AlertTriangle, Eye, EyeOff,
} from "lucide-react";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
} from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

/* ─── Types ───────────────────────────────────────────────────────── */

type PreventivaTipo = {
  id: string; nome: string; ordem: number; ativo: boolean;
};

type PreventivaItem = {
  id: string; tipo_id: string; ordem: number; descricao: string;
  categoria: "inspecao" | "limpeza" | "medicao" | "teste" | "seguranca";
  medicao_trifasica: boolean; ativo: boolean;
};

type Equipamento = {
  id: string; nome: string; tag: string | null; linha: number | null;
  setor: string | null; status: string | null; tem_preventiva: boolean;
  tipo_id: string | null; tensao_v: number | null; corrente_nominal_a: number | null;
  observacoes: string | null;
};

type Preventiva = {
  id: string; equipamento_id: string; nome: string;
  intervalo_valor: number; intervalo_unidade: "dias" | "semanas" | "meses";
  tarefas: string | null; responsavel: string | null;
  ultima_execucao: string | null; proxima_execucao: string | null; ativo: boolean;
};

/* ─── Constants ───────────────────────────────────────────────────── */

const UNIDADES = [
  { v: "dias", label: "dias" },
  { v: "semanas", label: "semanas" },
  { v: "meses", label: "meses" },
] as const;

const CATEGORIA_INFO: Record<string, { label: string; color: string }> = {
  inspecao:  { label: "Inspecao",   color: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300" },
  limpeza:   { label: "Limpeza",   color: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300" },
  medicao:   { label: "Medicao",   color: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300" },
  teste:     { label: "Teste",     color: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" },
  seguranca: { label: "Seguranca", color: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300" },
};

const CATEGORIAS = Object.entries(CATEGORIA_INFO).map(([v, info]) => ({ v, label: info.label }));

/* ─── Utility functions (kept from original) ──────────────────────── */

function calcProxima(ultima: string, valor: number, unidade: string): string {
  const d = new Date(ultima + "T00:00:00");
  if (unidade === "dias") d.setDate(d.getDate() + valor);
  else if (unidade === "semanas") d.setDate(d.getDate() + valor * 7);
  else if (unidade === "meses") d.setMonth(d.getMonth() + valor);
  return d.toISOString().split("T")[0];
}

function fmt(iso: string | null): string {
  if (!iso) return "\u2014";
  return iso.split("T")[0].split("-").reverse().join("/");
}

function statusInfo(proxima: string | null) {
  if (!proxima) return { tipo: "sem" as const, label: "Sem data", dot: "bg-muted-foreground", text: "text-muted-foreground" };
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const p = new Date(proxima + "T00:00:00");
  const dias = Math.floor((p.getTime() - hoje.getTime()) / 86400000);
  if (dias < 0) return { tipo: "vencida" as const, label: `Vencida ha ${Math.abs(dias)}d`, dot: "bg-red-500", text: "text-red-600 dark:text-red-400" };
  if (dias <= 7) return { tipo: "avencer" as const, label: dias === 0 ? "Vence hoje" : `Vence em ${dias}d`, dot: "bg-amber-500", text: "text-amber-600 dark:text-amber-400" };
  return { tipo: "emdia" as const, label: "Em dia", dot: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400" };
}

function resumoStatus(itens: Preventiva[]) {
  let vencidas = 0, avencer = 0;
  itens.forEach((p) => {
    const t = statusInfo(p.proxima_execucao).tipo;
    if (t === "vencida") vencidas++;
    else if (t === "avencer") avencer++;
  });
  return { vencidas, avencer };
}

/* ─── Empty forms ─────────────────────────────────────────────────── */

const emptyManutForm = {
  equipamento_id: "",
  nome: "",
  intervalo_valor: "",
  intervalo_unidade: "meses" as "dias" | "semanas" | "meses",
  tarefas: "",
  responsavel: "",
  ultima_execucao: "",
};

const emptyEquipForm = {
  nome: "", tag: "", linha: "", setor: "", tensao_v: "", corrente_nominal_a: "", observacoes: "", status: "ativo",
};

const emptyItemForm = {
  descricao: "", categoria: "inspecao", medicao_trifasica: false,
};

/* ─── SortableItemRow ─────────────────────────────────────────────── */

function SortableItemRow({
  item, isGestor, onEdit, onDeactivate,
}: {
  item: PreventivaItem; isGestor: boolean;
  onEdit: (item: PreventivaItem) => void;
  onDeactivate: (item: PreventivaItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const catInfo = CATEGORIA_INFO[item.categoria] ?? { label: item.categoria, color: "bg-gray-100 text-gray-700" };
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      className={`flex items-center gap-2 px-3 py-2 border-b border-border/40 last:border-0 ${!item.ativo ? "opacity-50" : ""}`}
    >
      {isGestor && (
        <button {...attributes} {...listeners} className="touch-none">
          <GripVertical className="h-4 w-4 text-muted-foreground cursor-grab" />
        </button>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm">{item.descricao}</span>
          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${catInfo.color}`}>{catInfo.label}</span>
          {item.medicao_trifasica && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">R/S/T</span>
          )}
          {!item.ativo && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">Inativo</span>
          )}
        </div>
      </div>
      {isGestor && (
        <div className="flex gap-0.5 shrink-0">
          <button onClick={() => onEdit(item)} className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"><Pencil className="h-3.5 w-3.5" /></button>
          {item.ativo && (
            <button onClick={() => onDeactivate(item)} className="p-1.5 rounded-md hover:bg-muted text-destructive"><X className="h-3.5 w-3.5" /></button>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Main component ──────────────────────────────────────────────── */

interface Props { isGestor?: boolean; }

export default function PreventivasManutencao({ isGestor = false }: Props) {
  /* state: data */
  const [tipos, setTipos] = useState<PreventivaTipo[]>([]);
  const [equipamentos, setEquipamentos] = useState<Equipamento[]>([]);
  const [itens, setItens] = useState<PreventivaItem[]>([]);
  const [preventivas, setPreventivas] = useState<Preventiva[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  /* state: UI */
  const [abaAtiva, setAbaAtiva] = useState<string>("");
  const [expandido, setExpandido] = useState<Record<string, boolean>>({});
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [mostrarItensInativos, setMostrarItensInativos] = useState(false);
  const [checklistAberto, setChecklistAberto] = useState(true);

  /* state: dialogs */
  const [dialogManut, setDialogManut] = useState(false);
  const [editandoManut, setEditandoManut] = useState<Preventiva | null>(null);
  const [formManut, setFormManut] = useState({ ...emptyManutForm });
  const [excluirManut, setExcluirManut] = useState<Preventiva | null>(null);

  const [dialogEquip, setDialogEquip] = useState(false);
  const [editandoEquip, setEditandoEquip] = useState<Equipamento | null>(null);
  const [formEquip, setFormEquip] = useState({ ...emptyEquipForm });
  const [dialogEquipTab, setDialogEquipTab] = useState<"criar" | "existente">("criar");
  const [equipExistenteSel, setEquipExistenteSel] = useState("");

  const [dialogTipo, setDialogTipo] = useState(false);
  const [editandoTipo, setEditandoTipo] = useState<PreventivaTipo | null>(null);
  const [formTipoNome, setFormTipoNome] = useState("");

  const [dialogItem, setDialogItem] = useState(false);
  const [editandoItem, setEditandoItem] = useState<PreventivaItem | null>(null);
  const [formItem, setFormItem] = useState({ ...emptyItemForm });

  const [confirmDesativarTipo, setConfirmDesativarTipo] = useState<PreventivaTipo | null>(null);

  const [dialogClassificar, setDialogClassificar] = useState<Equipamento | null>(null);
  const [tipoClassificar, setTipoClassificar] = useState("");

  /* ─── Fetch ────────────────────────────────────────────────────── */
  const fetchData = useCallback(async () => {
    setLoading(true);
    const [tRes, eRes, iRes, pRes] = await Promise.all([
      supabase.from("preventiva_tipos").select("id,nome,ordem,ativo").order("ordem"),
      supabase.from("equipamentos").select("id,nome,tag,linha,setor,status,tem_preventiva,tipo_id,tensao_v,corrente_nominal_a,observacoes").order("nome"),
      supabase.from("preventiva_itens").select("id,tipo_id,ordem,descricao,categoria,medicao_trifasica,ativo").order("ordem"),
      (supabase as any).from("manutencoes_preventivas").select("*").eq("ativo", true).order("proxima_execucao", { ascending: true }),
    ]);
    if (tRes.data) setTipos(tRes.data as PreventivaTipo[]);
    if (eRes.data) setEquipamentos(eRes.data as Equipamento[]);
    if (iRes.data) setItens(iRes.data as PreventivaItem[]);
    if (pRes.data) setPreventivas(pRes.data as Preventiva[]);
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  /* set default tab */
  const tiposAtivos = useMemo(() => tipos.filter((t) => t.ativo), [tipos]);
  useEffect(() => {
    if (!abaAtiva && tiposAtivos.length > 0) setAbaAtiva(tiposAtivos[0].id);
    else if (!abaAtiva && tiposAtivos.length === 0) setAbaAtiva("sem_tipo");
  }, [tiposAtivos, abaAtiva]);

  /* ─── Derived data ─────────────────────────────────────────────── */

  const planosPorEquip = useMemo(() => {
    const map: Record<string, Preventiva[]> = {};
    preventivas.forEach((p) => { (map[p.equipamento_id] ??= []).push(p); });
    return map;
  }, [preventivas]);

  const itensPorTipo = useMemo(() => {
    const map: Record<string, PreventivaItem[]> = {};
    itens.forEach((i) => { (map[i.tipo_id] ??= []).push(i); });
    return map;
  }, [itens]);

  const contadorPorTipo = useMemo(() => {
    const map: Record<string, number> = {};
    tiposAtivos.forEach((t) => {
      map[t.id] = equipamentos.filter((e) => e.tipo_id === t.id && e.status === "ativo").length;
    });
    return map;
  }, [tiposAtivos, equipamentos]);

  const equipSemTipo = useMemo(
    () => equipamentos.filter((e) => e.tem_preventiva && !e.tipo_id),
    [equipamentos],
  );

  const equipDisponiveis = useMemo(
    () => equipamentos.filter((e) => !e.tipo_id && (!e.tem_preventiva || e.status === "ativo")),
    [equipamentos],
  );

  /* ─── Label helper ─────────────────────────────────────────────── */

  const labelEquip = (e: { nome?: string; tag?: string | null; linha?: number | null }) =>
    `${e.nome ?? "\u2014"}${e.tag ? ` \u00b7 ${e.tag}` : ""}${e.linha ? ` \u00b7 Linha ${e.linha}` : ""}`;

  /* ─── Tipo CRUD ────────────────────────────────────────────────── */

  function abrirNovoTipo() {
    setEditandoTipo(null);
    setFormTipoNome("");
    setDialogTipo(true);
  }

  function abrirRenomearTipo(tipo: PreventivaTipo) {
    setEditandoTipo(tipo);
    setFormTipoNome(tipo.nome);
    setDialogTipo(true);
  }

  async function salvarTipo() {
    const nome = formTipoNome.trim();
    if (!nome) { toast({ title: "Informe o nome do tipo", variant: "destructive" }); return; }
    setSaving(true);
    if (editandoTipo) {
      const { error } = await supabase.from("preventiva_tipos").update({ nome } as any).eq("id", editandoTipo.id);
      setSaving(false);
      if (error) { toast({ title: "Erro ao renomear", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Tipo renomeado" });
    } else {
      const maxOrdem = tipos.reduce((m, t) => Math.max(m, t.ordem), 0);
      const { error } = await supabase.from("preventiva_tipos").insert({ nome, ativo: true, ordem: maxOrdem + 1 } as any);
      setSaving(false);
      if (error) { toast({ title: "Erro ao criar tipo", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Tipo criado" });
    }
    setDialogTipo(false);
    fetchData();
  }

  async function desativarTipo() {
    if (!confirmDesativarTipo) return;
    setSaving(true);
    const { error } = await supabase.from("preventiva_tipos").update({ ativo: false } as any).eq("id", confirmDesativarTipo.id);
    setSaving(false);
    if (error) { toast({ title: "Erro ao desativar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Tipo desativado" });
    setConfirmDesativarTipo(null);
    if (abaAtiva === confirmDesativarTipo.id) setAbaAtiva(tiposAtivos.filter((t) => t.id !== confirmDesativarTipo.id)[0]?.id ?? "sem_tipo");
    fetchData();
  }

  /* ─── Equipamento CRUD ─────────────────────────────────────────── */

  function abrirAddEquip() {
    setEditandoEquip(null);
    setFormEquip({ ...emptyEquipForm });
    setDialogEquipTab("criar");
    setEquipExistenteSel("");
    setDialogEquip(true);
  }

  function abrirEditarEquip(eq: Equipamento) {
    setEditandoEquip(eq);
    setFormEquip({
      nome: eq.nome,
      tag: eq.tag ?? "",
      linha: eq.linha != null ? String(eq.linha) : "",
      setor: eq.setor ?? "",
      tensao_v: eq.tensao_v != null ? String(eq.tensao_v) : "",
      corrente_nominal_a: eq.corrente_nominal_a != null ? String(eq.corrente_nominal_a) : "",
      observacoes: eq.observacoes ?? "",
      status: eq.status ?? "ativo",
    });
    setDialogEquipTab("criar");
    setDialogEquip(true);
  }

  async function salvarEquip() {
    if (editandoEquip) {
      if (!formEquip.nome.trim()) { toast({ title: "Nome obrigatorio", variant: "destructive" }); return; }
      setSaving(true);
      const payload: any = {
        nome: formEquip.nome.trim(),
        tag: formEquip.tag.trim() || null,
        linha: formEquip.linha ? parseInt(formEquip.linha) : null,
        setor: formEquip.setor.trim() || null,
        tensao_v: formEquip.tensao_v ? parseFloat(formEquip.tensao_v) : null,
        corrente_nominal_a: formEquip.corrente_nominal_a ? parseFloat(formEquip.corrente_nominal_a) : null,
        observacoes: formEquip.observacoes.trim() || null,
        status: formEquip.status,
      };
      const { error } = await supabase.from("equipamentos").update(payload).eq("id", editandoEquip.id);
      setSaving(false);
      if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Equipamento atualizado" });
    } else if (dialogEquipTab === "criar") {
      if (!formEquip.nome.trim()) { toast({ title: "Nome obrigatorio", variant: "destructive" }); return; }
      setSaving(true);
      const tipoId = abaAtiva !== "sem_tipo" ? abaAtiva : null;
      const payload: any = {
        nome: formEquip.nome.trim(),
        tag: formEquip.tag.trim() || null,
        linha: formEquip.linha ? parseInt(formEquip.linha) : null,
        setor: formEquip.setor.trim() || null,
        tensao_v: formEquip.tensao_v ? parseFloat(formEquip.tensao_v) : null,
        corrente_nominal_a: formEquip.corrente_nominal_a ? parseFloat(formEquip.corrente_nominal_a) : null,
        observacoes: formEquip.observacoes.trim() || null,
        status: "ativo",
        tem_preventiva: true,
        tipo_id: tipoId,
      };
      const { error } = await supabase.from("equipamentos").insert(payload);
      setSaving(false);
      if (error) { toast({ title: "Erro ao criar", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Equipamento criado" });
    } else {
      if (!equipExistenteSel) { toast({ title: "Selecione um equipamento", variant: "destructive" }); return; }
      setSaving(true);
      const tipoId = abaAtiva !== "sem_tipo" ? abaAtiva : null;
      const { error } = await supabase.from("equipamentos").update({ tipo_id: tipoId, tem_preventiva: true } as any).eq("id", equipExistenteSel);
      setSaving(false);
      if (error) { toast({ title: "Erro ao vincular", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Equipamento vinculado" });
    }
    setDialogEquip(false);
    fetchData();
  }

  async function desativarEquip(eq: Equipamento) {
    setSaving(true);
    const { error } = await supabase.from("equipamentos").update({ status: "inativo" } as any).eq("id", eq.id);
    setSaving(false);
    if (error) { toast({ title: "Erro ao desativar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Equipamento desativado" });
    fetchData();
  }

  /* ─── Classificar (aba sem tipo) ───────────────────────────────── */

  async function confirmarClassificar() {
    if (!dialogClassificar || !tipoClassificar) return;
    setSaving(true);
    const { error } = await supabase.from("equipamentos").update({ tipo_id: tipoClassificar } as any).eq("id", dialogClassificar.id);
    setSaving(false);
    if (error) { toast({ title: "Erro ao classificar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Equipamento classificado" });
    setDialogClassificar(null);
    setTipoClassificar("");
    fetchData();
  }

  /* ─── Manutencao CRUD (kept from original) ─────────────────────── */

  function abrirNovaManutencao(equipamentoId: string) {
    setEditandoManut(null);
    setFormManut({ ...emptyManutForm, equipamento_id: equipamentoId });
    setDialogManut(true);
  }

  function abrirEditarManut(p: Preventiva) {
    setEditandoManut(p);
    setFormManut({
      equipamento_id: p.equipamento_id,
      nome: p.nome,
      intervalo_valor: String(p.intervalo_valor),
      intervalo_unidade: p.intervalo_unidade,
      tarefas: p.tarefas ?? "",
      responsavel: p.responsavel ?? "",
      ultima_execucao: p.ultima_execucao ?? "",
    });
    setDialogManut(true);
  }

  async function salvarManut() {
    if (!formManut.nome.trim()) { toast({ title: "Informe o nome da manutencao", variant: "destructive" }); return; }
    const valor = parseInt(formManut.intervalo_valor);
    if (!valor || valor <= 0) { toast({ title: "Informe um intervalo valido", variant: "destructive" }); return; }
    if (!formManut.ultima_execucao) { toast({ title: "Informe a data da ultima manutencao", variant: "destructive" }); return; }

    const proxima = calcProxima(formManut.ultima_execucao, valor, formManut.intervalo_unidade);
    const payload = {
      equipamento_id: formManut.equipamento_id,
      nome: formManut.nome.trim(),
      intervalo_valor: valor,
      intervalo_unidade: formManut.intervalo_unidade,
      tarefas: formManut.tarefas.trim() || null,
      responsavel: formManut.responsavel.trim() || null,
      ultima_execucao: formManut.ultima_execucao,
      proxima_execucao: proxima,
    };

    setSaving(true);
    if (editandoManut) {
      const { error } = await (supabase as any).from("manutencoes_preventivas").update(payload).eq("id", editandoManut.id);
      setSaving(false);
      if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Manutencao atualizada" });
    } else {
      const { error } = await (supabase as any).from("manutencoes_preventivas").insert(payload);
      setSaving(false);
      if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Manutencao cadastrada" });
    }
    setDialogManut(false);
    setFormManut({ ...emptyManutForm });
    setEditandoManut(null);
    fetchData();
  }

  async function confirmarExcluirManut() {
    if (!excluirManut) return;
    setSaving(true);
    const { error } = await (supabase as any).from("manutencoes_preventivas").delete().eq("id", excluirManut.id);
    setSaving(false);
    if (error) { toast({ title: "Erro ao excluir", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Manutencao excluida" });
    setExcluirManut(null);
    fetchData();
  }

  /* ─── Item CRUD ────────────────────────────────────────────────── */

  function abrirNovoItem() {
    setEditandoItem(null);
    setFormItem({ ...emptyItemForm });
    setDialogItem(true);
  }

  function abrirEditarItem(item: PreventivaItem) {
    setEditandoItem(item);
    setFormItem({
      descricao: item.descricao,
      categoria: item.categoria,
      medicao_trifasica: item.medicao_trifasica,
    });
    setDialogItem(true);
  }

  async function salvarItem() {
    if (!formItem.descricao.trim()) { toast({ title: "Informe a descricao", variant: "destructive" }); return; }
    const tipoId = abaAtiva;
    if (tipoId === "sem_tipo") return;
    setSaving(true);
    if (editandoItem) {
      const { error } = await supabase.from("preventiva_itens").update({
        descricao: formItem.descricao.trim(),
        categoria: formItem.categoria,
        medicao_trifasica: formItem.medicao_trifasica,
      } as any).eq("id", editandoItem.id);
      setSaving(false);
      if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Item atualizado" });
    } else {
      const tipoItens = itensPorTipo[tipoId] ?? [];
      const maxOrdem = tipoItens.reduce((m, i) => Math.max(m, i.ordem), 0);
      const { error } = await supabase.from("preventiva_itens").insert({
        tipo_id: tipoId,
        descricao: formItem.descricao.trim(),
        categoria: formItem.categoria,
        medicao_trifasica: formItem.medicao_trifasica,
        ativo: true,
        ordem: maxOrdem + 1,
      } as any);
      setSaving(false);
      if (error) { toast({ title: "Erro ao criar item", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Item adicionado" });
    }
    setDialogItem(false);
    fetchData();
  }

  async function desativarItem(item: PreventivaItem) {
    setSaving(true);
    const { error } = await supabase.from("preventiva_itens").update({ ativo: false } as any).eq("id", item.id);
    setSaving(false);
    if (error) { toast({ title: "Erro ao desativar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Item desativado" });
    fetchData();
  }

  /* ─── DnD ──────────────────────────────────────────────────────── */

  const sensors = useSensors(useSensor(PointerSensor));

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const tipoId = abaAtiva;
    if (tipoId === "sem_tipo") return;
    const localItens = (itensPorTipo[tipoId] ?? []).filter((i) => mostrarItensInativos || i.ativo);
    const oldIndex = localItens.findIndex((i) => i.id === active.id);
    const newIndex = localItens.findIndex((i) => i.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(localItens, oldIndex, newIndex);
    // Optimistic: update local state
    const updatedItens = itens.map((item) => {
      const idx = reordered.findIndex((r) => r.id === item.id);
      if (idx !== -1) return { ...item, ordem: idx + 1 };
      return item;
    });
    setItens(updatedItens);
    // Persist
    for (let i = 0; i < reordered.length; i++) {
      if (reordered[i].ordem !== i + 1) {
        await supabase.from("preventiva_itens").update({ ordem: i + 1 } as any).eq("id", reordered[i].id);
      }
    }
  }

  /* ─── Render helpers ───────────────────────────────────────────── */

  const equipDoFormManut = equipamentos.find((e) => e.id === formManut.equipamento_id);

  function renderEquipCard(equip: Equipamento, tipoId: string | null, showClassificar?: boolean) {
    const planosEquip = planosPorEquip[equip.id] ?? [];
    const aberto = expandido[equip.id] ?? false;
    const resumo = resumoStatus(planosEquip);
    const accent = resumo.vencidas > 0 ? "border-l-red-500" : resumo.avencer > 0 ? "border-l-amber-500" : planosEquip.length ? "border-l-emerald-500" : "border-l-transparent";
    const metaParts = [equip.tag, equip.linha ? `Linha ${equip.linha}` : null];
    if (equip.tensao_v != null) metaParts.push(`${equip.tensao_v}V`);
    if (equip.corrente_nominal_a != null) metaParts.push(`${equip.corrente_nominal_a}A`);
    const meta = metaParts.filter(Boolean).join(" \u00b7 ");

    // Checklist items for this equipment's type
    const checkItens = tipoId ? (itensPorTipo[tipoId] ?? []).filter((i) => i.ativo) : [];

    return (
      <div key={equip.id} className={`rounded-lg border border-l-[3px] ${accent} bg-card overflow-hidden`}>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <button onClick={() => setExpandido((s) => ({ ...s, [equip.id]: !aberto }))} className="flex items-center gap-2.5 min-w-0 text-left">
            <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${aberto ? "" : "-rotate-90"}`} />
            <div className="min-w-0">
              <div className="font-semibold text-sm leading-tight truncate">{equip.nome}</div>
              {meta && <div className="text-[11px] text-muted-foreground truncate">{meta}</div>}
            </div>
          </button>
          <div className="flex items-center gap-2 shrink-0">
            {resumo.vencidas > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">{resumo.vencidas} vencida{resumo.vencidas > 1 ? "s" : ""}</span>}
            {resumo.avencer > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{resumo.avencer} a vencer</span>}
            {planosEquip.length > 0 && resumo.vencidas === 0 && resumo.avencer === 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Em dia</span>}
            <span className="text-[11px] text-muted-foreground tabular-nums">{planosEquip.length}</span>
            {equip.status === "inativo" && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">Inativo</span>}
            {showClassificar && (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setDialogClassificar(equip); setTipoClassificar(""); }}>Classificar</Button>
            )}
            {isGestor && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="p-1 rounded-md hover:bg-muted text-muted-foreground"><MoreVertical className="h-4 w-4" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => abrirEditarEquip(equip)}>Editar</DropdownMenuItem>
                  {equip.status === "ativo" && <DropdownMenuItem onClick={() => desativarEquip(equip)} className="text-destructive">Desativar</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Expanded content */}
        {aberto && (
          <div className="border-t border-border/60">
            {/* Planos de manutencao */}
            {planosEquip.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs text-muted-foreground">Nenhuma manutencao ainda.</div>
            ) : planosEquip.map((p) => {
              const st = statusInfo(p.proxima_execucao);
              const meta2 = [`a cada ${p.intervalo_valor} ${p.intervalo_unidade}`, `ultima ${fmt(p.ultima_execucao)}`, p.responsavel].filter(Boolean).join(" \u00b7 ");
              return (
                <div key={p.id} className="group flex items-center justify-between gap-3 px-3.5 py-2 border-t border-border/40 first:border-t-0 hover:bg-muted/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${st.dot}`} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium leading-tight truncate">{p.nome}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{meta2}</div>
                      {p.tarefas && <div className="text-[11px] text-muted-foreground/70 mt-0.5 whitespace-pre-line">{p.tarefas}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right leading-tight">
                      <div className={`text-xs font-semibold ${st.text}`}>{st.label}</div>
                      <div className="text-[11px] text-muted-foreground">{fmt(p.proxima_execucao)}</div>
                    </div>
                    <div className="flex gap-0.5 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button onClick={() => abrirEditarManut(p)} className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                      <button onClick={() => setExcluirManut(p)} className="p-1.5 rounded-md hover:bg-muted text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="px-3.5 py-2 border-t border-border/40">
              <button onClick={() => abrirNovaManutencao(equip.id)} className="w-full text-xs font-medium text-muted-foreground hover:text-primary border border-dashed border-border rounded-md py-1.5 transition-colors flex items-center justify-center gap-1">
                <Plus className="h-3.5 w-3.5" /> Adicionar manutencao
              </button>
            </div>

            {/* Checklist herdado (read-only) */}
            {checkItens.length > 0 && (
              <div className="px-3.5 py-2 border-t border-border/40 bg-muted/20">
                <div className="text-[11px] font-semibold text-muted-foreground mb-1">Checklist do tipo</div>
                {checkItens.map((ci) => {
                  const catInfo = CATEGORIA_INFO[ci.categoria] ?? { label: ci.categoria, color: "bg-gray-100 text-gray-700" };
                  return (
                    <div key={ci.id} className="flex items-center gap-2 py-0.5">
                      <span className="text-xs">{ci.descricao}</span>
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${catInfo.color}`}>{catInfo.label}</span>
                      {ci.medicao_trifasica && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">R/S/T</span>}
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

  function renderTipoTab(tipo: PreventivaTipo) {
    const equipsTipo = equipamentos.filter((e) => e.tipo_id === tipo.id && (mostrarInativos || e.status === "ativo"));
    const tipoItensLocal = (itensPorTipo[tipo.id] ?? []).filter((i) => mostrarItensInativos || i.ativo);

    return (
      <div className="space-y-4">
        {/* Toggle mostrar inativos */}
        <div className="flex items-center gap-2">
          <button onClick={() => setMostrarInativos(!mostrarInativos)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
            {mostrarInativos ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {mostrarInativos ? "Ocultar inativos" : "Mostrar inativos"}
          </button>
        </div>

        {/* Lista de equipamentos */}
        {equipsTipo.length === 0 ? (
          <div className="text-center text-muted-foreground py-10 border rounded-xl text-sm">
            Nenhum equipamento neste tipo.
          </div>
        ) : (
          <div className="space-y-2.5">
            {equipsTipo.map((eq) => renderEquipCard(eq, tipo.id))}
          </div>
        )}

        {/* Botao adicionar equip */}
        <Button variant="outline" onClick={abrirAddEquip} className="w-full border-dashed">
          <Plus className="h-4 w-4 mr-1" /> Adicionar equipamento
        </Button>

        {/* Checklist do tipo (recolhivel) */}
        <Collapsible open={checklistAberto} onOpenChange={setChecklistAberto}>
          <div className="border rounded-lg bg-card overflow-hidden">
            <CollapsibleTrigger asChild>
              <button className="flex items-center justify-between w-full px-4 py-3 hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-2">
                  {checklistAberto ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                  <span className="font-semibold text-sm">Checklist do tipo</span>
                  <span className="text-[11px] text-muted-foreground">{tipoItensLocal.length} ite{tipoItensLocal.length !== 1 ? "ns" : "m"}</span>
                </div>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="border-t">
                <div className="px-4 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Este checklist vale para todos os equipamentos deste tipo.
                </div>

                {isGestor && (
                  <div className="px-4 py-2 flex items-center gap-2 border-b border-border/40">
                    <button onClick={() => setMostrarItensInativos(!mostrarItensInativos)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                      {mostrarItensInativos ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {mostrarItensInativos ? "Ocultar inativos" : "Mostrar inativos"}
                    </button>
                  </div>
                )}

                {tipoItensLocal.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum item no checklist.</div>
                ) : isGestor ? (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                    <SortableContext items={tipoItensLocal.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                      {tipoItensLocal.map((item) => (
                        <SortableItemRow
                          key={item.id}
                          item={item}
                          isGestor={isGestor}
                          onEdit={abrirEditarItem}
                          onDeactivate={desativarItem}
                        />
                      ))}
                    </SortableContext>
                  </DndContext>
                ) : (
                  tipoItensLocal.map((item) => {
                    const catInfo = CATEGORIA_INFO[item.categoria] ?? { label: item.categoria, color: "bg-gray-100 text-gray-700" };
                    return (
                      <div key={item.id} className="flex items-center gap-2 px-3 py-2 border-b border-border/40 last:border-0">
                        <span className="text-sm">{item.descricao}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${catInfo.color}`}>{catInfo.label}</span>
                        {item.medicao_trifasica && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">R/S/T</span>}
                      </div>
                    );
                  })
                )}

                {isGestor && (
                  <div className="px-3 py-2 border-t border-border/40">
                    <button onClick={abrirNovoItem} className="w-full text-xs font-medium text-muted-foreground hover:text-primary border border-dashed border-border rounded-md py-1.5 transition-colors flex items-center justify-center gap-1">
                      <Plus className="h-3.5 w-3.5" /> Adicionar item
                    </button>
                  </div>
                )}
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      </div>
    );
  }

  function renderSemTipo() {
    return (
      <div className="space-y-4">
        <div className="px-4 py-3 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm rounded-lg flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Estes equipamentos nao tem tipo definido. Classifique-os para organizar o checklist.
        </div>

        {equipSemTipo.length === 0 ? (
          <div className="text-center text-muted-foreground py-10 border rounded-xl text-sm">
            Nenhum equipamento sem tipo.
          </div>
        ) : (
          <div className="space-y-2.5">
            {equipSemTipo.map((eq) => renderEquipCard(eq, null, true))}
          </div>
        )}
      </div>
    );
  }

  /* ─── Loading ──────────────────────────────────────────────────── */

  if (loading) {
    return <div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  /* ─── Main render ──────────────────────────────────────────────── */

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Wrench className="h-6 w-6" /> Preventivas</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Manutencoes programadas por equipamento</p>
        </div>
      </div>

      {/* Abas */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b">
        {tiposAtivos.map((tipo) => (
          <div key={tipo.id} className="flex items-center shrink-0">
            <button
              onClick={() => setAbaAtiva(tipo.id)}
              className={`px-3 py-2 text-sm font-medium rounded-t-md transition-colors whitespace-nowrap ${abaAtiva === tipo.id ? "bg-background border border-b-transparent border-border text-foreground -mb-px" : "text-muted-foreground hover:text-foreground"}`}
            >
              {tipo.nome}
              <span className="ml-1.5 text-[10px] font-bold text-muted-foreground">{contadorPorTipo[tipo.id] ?? 0}</span>
            </button>
            {isGestor && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="p-0.5 rounded hover:bg-muted text-muted-foreground -ml-1"><MoreVertical className="h-3.5 w-3.5" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onClick={() => abrirRenomearTipo(tipo)}>Renomear</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setConfirmDesativarTipo(tipo)} className="text-destructive">Desativar</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        ))}
        <button
          onClick={() => setAbaAtiva("sem_tipo")}
          className={`px-3 py-2 text-sm font-medium rounded-t-md transition-colors whitespace-nowrap shrink-0 ${abaAtiva === "sem_tipo" ? "bg-background border border-b-transparent border-border text-foreground -mb-px" : "text-muted-foreground hover:text-foreground"}`}
        >
          Sem tipo
          <span className="ml-1.5 text-[10px] font-bold text-muted-foreground">{equipSemTipo.length}</span>
        </button>
        {isGestor && (
          <Button variant="ghost" size="sm" className="shrink-0 ml-1 h-8 text-xs" onClick={abrirNovoTipo}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Novo tipo
          </Button>
        )}
      </div>

      {/* Tab content */}
      {abaAtiva === "sem_tipo"
        ? renderSemTipo()
        : tiposAtivos.find((t) => t.id === abaAtiva)
          ? renderTipoTab(tiposAtivos.find((t) => t.id === abaAtiva)!)
          : <div className="text-center text-muted-foreground py-10 text-sm">Selecione uma aba.</div>
      }

      {/* ═══ DIALOGS ═══════════════════════════════════════════════ */}

      {/* Dialog tipo (novo / renomear) */}
      <Dialog open={dialogTipo} onOpenChange={(o) => { if (!o) { setDialogTipo(false); setEditandoTipo(null); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{editandoTipo ? "Renomear tipo" : "Novo tipo"}</DialogTitle>
            <DialogDescription>{editandoTipo ? "Altere o nome do tipo de preventiva." : "Crie um novo tipo de preventiva."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Nome *</label>
              <Input value={formTipoNome} onChange={(e) => setFormTipoNome(e.target.value)} placeholder="Ex.: Motores" autoFocus />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogTipo(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={salvarTipo} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog confirmar desativar tipo */}
      <Dialog open={!!confirmDesativarTipo} onOpenChange={(o) => { if (!o) setConfirmDesativarTipo(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Desativar tipo?</DialogTitle>
            <DialogDescription>
              Desativar este tipo? Os equipamentos vinculados perderao a classificacao (tipo_id sera mantido mas o tipo nao aparecera mais nas abas).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDesativarTipo(null)} disabled={saving}>Cancelar</Button>
            <Button variant="destructive" onClick={desativarTipo} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Desativar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog equipamento (criar novo / usar existente / editar) */}
      <Dialog open={dialogEquip} onOpenChange={(o) => { if (!o) { setDialogEquip(false); setEditandoEquip(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editandoEquip ? "Editar equipamento" : "Adicionar equipamento"}</DialogTitle>
            <DialogDescription>{editandoEquip ? "Altere os dados do equipamento." : "Crie um novo equipamento ou vincule um existente."}</DialogDescription>
          </DialogHeader>

          {!editandoEquip && (
            <div className="flex border-b mb-2">
              <button
                onClick={() => setDialogEquipTab("criar")}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${dialogEquipTab === "criar" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
              >
                Criar novo
              </button>
              <button
                onClick={() => setDialogEquipTab("existente")}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${dialogEquipTab === "existente" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
              >
                Usar existente
              </button>
            </div>
          )}

          {(editandoEquip || dialogEquipTab === "criar") ? (
            <div className="space-y-3 py-1">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Nome *</label>
                <Input value={formEquip.nome} onChange={(e) => setFormEquip((f) => ({ ...f, nome: e.target.value }))} placeholder="Ex.: Motor Bomba 01" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Tag</label>
                  <Input value={formEquip.tag} onChange={(e) => setFormEquip((f) => ({ ...f, tag: e.target.value }))} placeholder="EQP-001" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Linha</label>
                  <Input type="number" value={formEquip.linha} onChange={(e) => setFormEquip((f) => ({ ...f, linha: e.target.value }))} placeholder="1" min={1} />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Setor</label>
                <Input value={formEquip.setor} onChange={(e) => setFormEquip((f) => ({ ...f, setor: e.target.value }))} placeholder="Producao" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Tensao (V)</label>
                  <Input type="number" step="0.1" value={formEquip.tensao_v} onChange={(e) => setFormEquip((f) => ({ ...f, tensao_v: e.target.value }))} placeholder="220" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Corrente nominal (A)</label>
                  <Input type="number" step="0.1" value={formEquip.corrente_nominal_a} onChange={(e) => setFormEquip((f) => ({ ...f, corrente_nominal_a: e.target.value }))} placeholder="10.5" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Observacoes</label>
                <Textarea value={formEquip.observacoes} onChange={(e) => setFormEquip((f) => ({ ...f, observacoes: e.target.value }))} placeholder="Opcional" rows={2} />
              </div>
              {editandoEquip && (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Status</label>
                  <div className="flex gap-3">
                    {["ativo", "inativo"].map((s) => (
                      <label key={s} className="flex items-center gap-2 cursor-pointer">
                        <input type="radio" name="equip-status" value={s} checked={formEquip.status === s} onChange={() => setFormEquip((f) => ({ ...f, status: s }))} className="accent-primary" />
                        <span className="text-sm capitalize">{s === "ativo" ? "Ativo" : "Inativo"}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-1">
              <Select value={equipExistenteSel} onValueChange={setEquipExistenteSel}>
                <SelectTrigger><SelectValue placeholder="Selecione o equipamento" /></SelectTrigger>
                <SelectContent>
                  {equipDisponiveis.length === 0 ? (
                    <div className="px-3 py-2 text-sm text-muted-foreground">Nenhum equipamento disponivel.</div>
                  ) : equipDisponiveis.map((e) => (
                    <SelectItem key={e.id} value={e.id}>{labelEquip(e)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogEquip(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={salvarEquip} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog manutencao */}
      <Dialog open={dialogManut} onOpenChange={(o) => { if (!o) { setDialogManut(false); setEditandoManut(null); setFormManut({ ...emptyManutForm }); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editandoManut ? "Editar manutencao" : "Nova manutencao"}</DialogTitle>
            <DialogDescription>{equipDoFormManut ? labelEquip(equipDoFormManut) : ""} — a proxima data e calculada (ultima + intervalo).</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Manutencao *</label>
              <Input value={formManut.nome} onChange={(e) => setFormManut((f) => ({ ...f, nome: e.target.value }))} placeholder="Ex.: Troca de oleo" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">A cada *</label>
                <Input type="number" min="1" value={formManut.intervalo_valor} onChange={(e) => setFormManut((f) => ({ ...f, intervalo_valor: e.target.value }))} placeholder="Ex.: 3" />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Unidade</label>
                <Select value={formManut.intervalo_unidade} onValueChange={(v) => setFormManut((f) => ({ ...f, intervalo_unidade: v as any }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{UNIDADES.map((u) => <SelectItem key={u.v} value={u.v}>{u.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Ultima manutencao *</label>
              <Input type="date" value={formManut.ultima_execucao} onChange={(e) => setFormManut((f) => ({ ...f, ultima_execucao: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Responsavel</label>
              <Input value={formManut.responsavel} onChange={(e) => setFormManut((f) => ({ ...f, responsavel: e.target.value }))} placeholder="Opcional" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Tarefas / checklist</label>
              <Textarea value={formManut.tarefas} onChange={(e) => setFormManut((f) => ({ ...f, tarefas: e.target.value }))} placeholder="Uma tarefa por linha (opcional)" rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogManut(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={salvarManut} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog excluir manutencao */}
      <Dialog open={!!excluirManut} onOpenChange={(o) => { if (!o) setExcluirManut(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Excluir manutencao?</DialogTitle>
            <DialogDescription>{excluirManut?.nome} — esta acao nao pode ser desfeita.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExcluirManut(null)} disabled={saving}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmarExcluirManut} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Excluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog item checklist (novo / editar) */}
      <Dialog open={dialogItem} onOpenChange={(o) => { if (!o) { setDialogItem(false); setEditandoItem(null); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{editandoItem ? "Editar item" : "Novo item do checklist"}</DialogTitle>
            <DialogDescription>Este item sera aplicado a todos os equipamentos deste tipo.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Descricao *</label>
              <Input value={formItem.descricao} onChange={(e) => setFormItem((f) => ({ ...f, descricao: e.target.value }))} placeholder="Ex.: Verificar rolamento" autoFocus />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Categoria</label>
              <Select value={formItem.categoria} onValueChange={(v) => setFormItem((f) => ({ ...f, categoria: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIAS.map((c) => <SelectItem key={c.v} value={c.v}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="medicao_trifasica"
                checked={formItem.medicao_trifasica}
                onCheckedChange={(checked) => setFormItem((f) => ({ ...f, medicao_trifasica: !!checked }))}
              />
              <label htmlFor="medicao_trifasica" className="text-sm">Medicao trifasica (R/S/T)</label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogItem(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={salvarItem} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog classificar equipamento (aba sem tipo) */}
      <Dialog open={!!dialogClassificar} onOpenChange={(o) => { if (!o) { setDialogClassificar(null); setTipoClassificar(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Classificar equipamento</DialogTitle>
            <DialogDescription>Escolha o tipo para {dialogClassificar?.nome}.</DialogDescription>
          </DialogHeader>
          <div className="py-1">
            <Select value={tipoClassificar} onValueChange={setTipoClassificar}>
              <SelectTrigger><SelectValue placeholder="Selecione o tipo" /></SelectTrigger>
              <SelectContent>
                {tiposAtivos.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogClassificar(null)} disabled={saving}>Cancelar</Button>
            <Button onClick={confirmarClassificar} disabled={saving || !tipoClassificar}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
