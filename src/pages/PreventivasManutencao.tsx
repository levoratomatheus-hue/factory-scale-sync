import { useEffect, useMemo, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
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
  PlayCircle, History, CalendarDays,
} from "lucide-react";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
} from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { periodicidadeEfetiva, somarPeriodicidade } from "@/lib/preventivaUtils";

/* ─── Types ───────────────────────────────────────────────────────── */

type PreventivaTipo = {
  id: string; nome: string; ordem: number; ativo: boolean;
  intervalo_valor: number | null; intervalo_unidade: "dias" | "semanas" | "meses" | null;
};

type PreventivaItem = {
  id: string; tipo_id: string; ordem: number; descricao: string;
  categoria: "inspecao" | "limpeza" | "medicao" | "teste" | "seguranca";
  medicao_trifasica: boolean; ativo: boolean;
  intervalo_valor: number | null;
  intervalo_unidade: "dias" | "semanas" | "meses" | null;
};

type Equipamento = {
  id: string; nome: string; tag: string | null; linha: number | null;
  setor: string | null; status: string | null; tem_preventiva: boolean;
  tipo_id: string | null; tensao_v: number | null; corrente_nominal_a: number | null;
  observacoes: string | null;
  checklist_ultima: string | null; checklist_proxima: string | null;
};

type Preventiva = {
  id: string; equipamento_id: string; nome: string;
  intervalo_valor: number; intervalo_unidade: "dias" | "semanas" | "meses";
  tarefas: string | null; responsavel: string | null;
  ultima_execucao: string | null; proxima_execucao: string | null; ativo: boolean;
};

type Operador = { id: string; nome: string; ativo: boolean; setor: string; };

type ItemStatusEntry = { ultima: string | null; proxima: string | null };

type ExecItemState = {
  item_id: string;
  descricao: string;
  categoria: string;
  medicao_trifasica: boolean;
  resultado: "C" | "NC" | "NA" | null;
  r: string; s: string; t: string;
  observacao: string;
  isAFazer: boolean;
};

type ExecucaoForm = {
  data: string;
  executado_por_id: string;
  executado_por_nome: string;
  itens: ExecItemState[];
  observacoes: string;
};

type PreventivaExecucao = {
  id: string;
  equipamento_id: string;
  tipo_id: string;
  data: string;
  executado_por_nome: string;
  itens: any[];
  qtd_nc: number;
  observacoes: string | null;
  criado_em: string;
};

type DefinirDatasItemEntry = {
  item_id: string;
  descricao: string;
  peri: { valor: number; unidade: "dias" | "semanas" | "meses" } | null;
  periLabel: string;
  ultima: string;
  proxima: string;
  preenchidoPorLote: boolean;
};

type DefinirDatasForm = {
  dataGlobal: string;
  itens: DefinirDatasItemEntry[];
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

/* ─── Utility functions ───────────────────────────────────────────── */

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

function checkDesequilibrio(r: string, s: string, t: string, nominal: number | null): { overload: boolean; desequilibrio: boolean } {
  const rN = parseFloat(r);
  const sN = parseFloat(s);
  const tN = parseFloat(t);
  if (isNaN(rN) || isNaN(sN) || isNaN(tN)) return { overload: false, desequilibrio: false };
  const avg = (rN + sN + tN) / 3;
  const maxDev = Math.max(Math.abs(rN - avg), Math.abs(sN - avg), Math.abs(tN - avg));
  const desequilibrio = avg > 0 ? (maxDev / avg) * 100 > 10 : false;
  const overload = nominal != null ? (rN > nominal || sN > nominal || tN > nominal) : false;
  return { overload, desequilibrio };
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
  intervalo_valor: "", intervalo_unidade: "meses" as "dias" | "semanas" | "meses",
};

/* ─── ExecItemFormRow ─────────────────────────────────────────────── */

function ExecItemFormRow({
  item, correnteNominal, onChange,
}: {
  item: ExecItemState;
  correnteNominal: number | null;
  onChange: (item: ExecItemState) => void;
}) {
  const isNC = item.resultado === "NC";
  const catInfo = CATEGORIA_INFO[item.categoria] ?? { label: item.categoria, color: "bg-gray-100 text-gray-700" };
  const { overload, desequilibrio } = item.medicao_trifasica
    ? checkDesequilibrio(item.r, item.s, item.t, correnteNominal)
    : { overload: false, desequilibrio: false };
  const showWarn = overload || desequilibrio;

  return (
    <div className={`px-3.5 py-3 ${isNC ? "bg-red-50/70 dark:bg-red-950/20" : ""}`}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <span className="text-sm flex-1 min-w-0">{item.descricao}</span>
        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${catInfo.color}`}>{catInfo.label}</span>
        {item.medicao_trifasica && (
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 shrink-0">R/S/T</span>
        )}
      </div>

      {/* C / NC / NA */}
      <div className="flex items-center gap-1.5 mb-2">
        {(["C", "NC", "NA"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onChange({ ...item, resultado: v })}
            className={`text-xs font-bold px-3 py-1 rounded-md border transition-colors ${
              item.resultado === v
                ? v === "C" ? "bg-emerald-500 text-white border-emerald-500"
                  : v === "NC" ? "bg-red-500 text-white border-red-500"
                  : "bg-gray-400 text-white border-gray-400"
                : "bg-background border-border hover:bg-muted text-muted-foreground"
            }`}
          >
            {v}
          </button>
        ))}
      </div>

      {/* Medicao trifasica */}
      {item.medicao_trifasica && (
        <div className="mb-2 space-y-1.5">
          <div className="flex items-center gap-3 flex-wrap">
            {(["r", "s", "t"] as const).map((fase) => (
              <div key={fase} className="flex items-center gap-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase w-4">{fase}:</span>
                <Input
                  type="number"
                  step="0.1"
                  value={item[fase]}
                  onChange={(e) => onChange({ ...item, [fase]: e.target.value })}
                  className="h-7 w-20 text-xs"
                  placeholder="A"
                />
              </div>
            ))}
            {correnteNominal != null && (
              <span className="text-[11px] text-muted-foreground">nominal: {correnteNominal}A</span>
            )}
          </div>
          {showWarn && (
            <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 text-xs">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {overload && "Fase acima da corrente nominal."}
              {overload && desequilibrio && " "}
              {desequilibrio && "Desequilibrio entre fases >10%."}
            </div>
          )}
        </div>
      )}

      {/* Observacao */}
      <Input
        value={item.observacao}
        onChange={(e) => onChange({ ...item, observacao: e.target.value })}
        placeholder={isNC ? "Descreva a nao conformidade *" : "Observacao (opcional)"}
        className={`h-7 text-xs ${isNC && !item.observacao.trim() ? "border-red-400 focus-visible:ring-red-400" : ""}`}
      />
      {isNC && !item.observacao.trim() && (
        <p className="text-[10px] text-red-500 mt-0.5">Observacao obrigatoria para itens NC.</p>
      )}
    </div>
  );
}

/* ─── ExecItemDetailRow ───────────────────────────────────────────── */

function ExecItemDetailRow({ item }: { item: any }) {
  const catInfo = CATEGORIA_INFO[item.categoria] ?? { label: item.categoria, color: "bg-gray-100 text-gray-700" };
  const resultColor =
    item.resultado === "NC" ? "text-red-600 dark:text-red-400 font-bold"
    : item.resultado === "NA" ? "text-muted-foreground"
    : "text-emerald-600 dark:text-emerald-400 font-bold";

  return (
    <div className={`flex items-start gap-2 py-1 px-1 rounded ${item.resultado === "NC" ? "bg-red-50/60 dark:bg-red-950/20" : ""}`}>
      <span className={`text-[11px] shrink-0 mt-0.5 w-6 ${resultColor}`}>{item.resultado}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs">{item.descricao}</span>
          <span className={`text-[10px] font-semibold px-1 py-0.5 rounded-full ${catInfo.color}`}>{catInfo.label}</span>
        </div>
        {(item.r || item.s || item.t) && (
          <div className="text-[11px] text-muted-foreground mt-0.5">
            R: {item.r ?? "—"}A · S: {item.s ?? "—"}A · T: {item.t ?? "—"}A
          </div>
        )}
        {item.observacao && (
          <div className="text-[11px] text-muted-foreground">Obs: {item.observacao}</div>
        )}
      </div>
    </div>
  );
}

/* ─── ExecucaoRow ─────────────────────────────────────────────────── */

function ExecucaoRow({ execucao }: { execucao: PreventivaExecucao }) {
  const [aberto, setAberto] = useState(false);
  const data = execucao.data ? execucao.data.split("T")[0].split("-").reverse().join("/") : "—";

  return (
    <div>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="w-full flex items-center justify-between px-3.5 py-2 hover:bg-muted/30 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform ${aberto ? "" : "-rotate-90"}`} />
          <span className="text-xs font-medium">{data}</span>
          <span className="text-xs text-muted-foreground truncate">· {execucao.executado_por_nome}</span>
        </div>
        {execucao.qtd_nc > 0 && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 shrink-0 ml-2">
            {execucao.qtd_nc} NC
          </span>
        )}
      </button>
      {aberto && (
        <div className="px-5 pb-2.5 space-y-0.5">
          {Array.isArray(execucao.itens) && execucao.itens.map((item: any, idx: number) => (
            <ExecItemDetailRow key={idx} item={item} />
          ))}
          {execucao.observacoes && (
            <div className="text-[11px] text-muted-foreground mt-1.5 pt-1.5 border-t border-border/40">
              Obs. gerais: {execucao.observacoes}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── SortableItemRow ─────────────────────────────────────────────── */

function SortableItemRow({
  item, tipo, isGestor, onEdit, onDeactivate,
}: {
  item: PreventivaItem; tipo: PreventivaTipo; isGestor: boolean;
  onEdit: (item: PreventivaItem) => void;
  onDeactivate: (item: PreventivaItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const catInfo = CATEGORIA_INFO[item.categoria] ?? { label: item.categoria, color: "bg-gray-100 text-gray-700" };
  const peri = periodicidadeEfetiva(item, tipo);
  const periLabel = peri
    ? peri.origem === "item"
      ? `a cada ${peri.valor} ${peri.unidade}`
      : `segue o tipo (${peri.valor} ${peri.unidade})`
    : null;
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
        {periLabel && (
          <div className={`text-[10px] mt-0.5 ${peri?.origem === "item" ? "text-primary font-medium" : "text-muted-foreground"}`}>
            {periLabel}
          </div>
        )}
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

interface Props { isGestor?: boolean; canExecutar?: boolean; }

export default function PreventivasManutencao({ isGestor = false, canExecutar = false }: Props) {
  const { perfil } = useAuth();

  /* state: data */
  const [tipos, setTipos] = useState<PreventivaTipo[]>([]);
  const [equipamentos, setEquipamentos] = useState<Equipamento[]>([]);
  const [itens, setItens] = useState<PreventivaItem[]>([]);
  const [preventivas, setPreventivas] = useState<Preventiva[]>([]);
  const [operadores, setOperadores] = useState<Operador[]>([]);
  const [execucoesPorEquip, setExecucoesPorEquip] = useState<Record<string, PreventivaExecucao[]>>({});
  const [itemStatusMap, setItemStatusMap] = useState<Record<string, Record<string, ItemStatusEntry>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingExec, setSavingExec] = useState(false);

  /* state: UI */
  const [abaAtiva, setAbaAtiva] = useState<string>(() => {
    try { return localStorage.getItem("prev_tipo") ?? ""; } catch { return ""; }
  });
  const [expandido, setExpandido] = useState<Record<string, boolean>>({});
  const [mostrarItensInativos, setMostrarItensInativos] = useState(false);
  const [checklistsAbertos, setChecklistsAbertos] = useState<Record<string, boolean>>({});
  const [periEditando, setPeriEditando] = useState<string | null>(null);
  const [formPeri, setFormPeri] = useState<{ valor: string; unidade: "dias" | "semanas" | "meses" }>({ valor: "", unidade: "meses" });
  const [historicoAberto, setHistoricoAberto] = useState<Record<string, boolean>>({});
  const [dialogDefinirDatas, setDialogDefinirDatas] = useState<{ equip: Equipamento; tipo: PreventivaTipo } | null>(null);
  const [formDefinirDatas, setFormDefinirDatas] = useState<DefinirDatasForm>({ dataGlobal: "", itens: [] });
  const [savingDatas, setSavingDatas] = useState(false);

  /* state: execucao */
  const [dialogExecutar, setDialogExecutar] = useState<{ equip: Equipamento; tipo: PreventivaTipo } | null>(null);
  const [execForm, setExecForm] = useState<ExecucaoForm | null>(null);
  const [naoVencidosAberto, setNaoVencidosAberto] = useState(false);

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
    const [tRes, eRes, iRes, pRes, oRes, exRes, stRes] = await Promise.all([
      supabase.from("preventiva_tipos").select("id,nome,ordem,ativo,intervalo_valor,intervalo_unidade").order("ordem"),
      supabase.from("equipamentos").select("id,nome,tag,linha,setor,status,tem_preventiva,tipo_id,tensao_v,corrente_nominal_a,observacoes,checklist_ultima,checklist_proxima").order("nome"),
      supabase.from("preventiva_itens").select("id,tipo_id,ordem,descricao,categoria,medicao_trifasica,ativo,intervalo_valor,intervalo_unidade").order("ordem"),
      (supabase as any).from("manutencoes_preventivas").select("*").eq("ativo", true).order("proxima_execucao", { ascending: true }),
      supabase.from("operadores").select("id,nome,ativo,setor").eq("setor", "Técnico de Manutenção").eq("ativo", true).order("nome"),
      (supabase as any).from("preventiva_execucoes").select("id,equipamento_id,tipo_id,data,executado_por_nome,itens,qtd_nc,observacoes,criado_em").order("data", { ascending: false }),
      (supabase as any).from("preventiva_item_status").select("equipamento_id,item_id,ultima,proxima"),
    ]);
    if (tRes.data) setTipos(tRes.data as PreventivaTipo[]);
    if (eRes.data) setEquipamentos(eRes.data as Equipamento[]);
    if (iRes.data) setItens(iRes.data as PreventivaItem[]);
    if (pRes.data) setPreventivas(pRes.data as Preventiva[]);
    if (oRes.data) setOperadores(oRes.data as Operador[]);
    if (exRes.data) {
      const map: Record<string, PreventivaExecucao[]> = {};
      (exRes.data as PreventivaExecucao[]).forEach((ex) => {
        (map[ex.equipamento_id] ??= []).push(ex);
      });
      setExecucoesPorEquip(map);
    }
    if (stRes.data) {
      const stMap: Record<string, Record<string, ItemStatusEntry>> = {};
      (stRes.data as Array<{ equipamento_id: string; item_id: string; ultima: string | null; proxima: string | null }>).forEach((row) => {
        (stMap[row.equipamento_id] ??= {})[row.item_id] = { ultima: row.ultima, proxima: row.proxima };
      });
      setItemStatusMap(stMap);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  /* persist selected tipo */
  useEffect(() => {
    try { localStorage.setItem("prev_tipo", abaAtiva); } catch {}
  }, [abaAtiva]);

  /* set default tab */
  const tiposAtivos = useMemo(() => tipos.filter((t) => t.ativo), [tipos]);
  useEffect(() => {
    if (!abaAtiva) {
      if (tiposAtivos.length > 0) setAbaAtiva(tiposAtivos[0].id);
      else setAbaAtiva("sem_tipo");
    } else if (abaAtiva !== "sem_tipo" && !tiposAtivos.find((t) => t.id === abaAtiva)) {
      if (tiposAtivos.length > 0) setAbaAtiva(tiposAtivos[0].id);
      else setAbaAtiva("sem_tipo");
    }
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

  const vencidasPorTipo = useMemo(() => {
    const map: Record<string, boolean> = {};
    tiposAtivos.forEach((t) => {
      const equipsTipo = equipamentos.filter((e) => e.tipo_id === t.id && e.status === "ativo");
      const tipoItens = (itensPorTipo[t.id] ?? []).filter((i) => i.ativo);
      let hasVencida = false;
      outer: for (const equip of equipsTipo) {
        for (const item of tipoItens) {
          const st = itemStatusMap[equip.id]?.[item.id];
          if (st?.proxima && statusInfo(st.proxima).tipo === "vencida") { hasVencida = true; break outer; }
        }
      }
      if (!hasVencida) {
        const prevTipo = equipsTipo.flatMap((e) => planosPorEquip[e.id] ?? []);
        hasVencida = resumoStatus(prevTipo).vencidas > 0;
      }
      map[t.id] = hasVencida;
    });
    return map;
  }, [tiposAtivos, equipamentos, itensPorTipo, itemStatusMap, planosPorEquip]);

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

  async function salvarPeriodicidade(tipoId: string) {
    if (!isGestor) return;
    const valor = parseInt(formPeri.valor);
    if (!valor || valor <= 0) { toast({ title: "Informe um intervalo valido", variant: "destructive" }); return; }
    setSaving(true);
    const { error } = await supabase.from("preventiva_tipos").update({ intervalo_valor: valor, intervalo_unidade: formPeri.unidade } as any).eq("id", tipoId);
    setSaving(false);
    if (error) { toast({ title: "Erro ao salvar periodicidade", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Periodicidade salva" });
    setPeriEditando(null);
    fetchData();
  }

  /* ─── Definir datas iniciais ───────────────────────────────────── */

  function abrirDefinirDatas(equip: Equipamento, tipo: PreventivaTipo) {
    const checkItens = (itensPorTipo[tipo.id] ?? []).filter((i) => i.ativo);
    const equipSts = itemStatusMap[equip.id] ?? {};
    const itensForm: DefinirDatasItemEntry[] = checkItens.map((item) => {
      const peri = periodicidadeEfetiva(item, tipo);
      const periLabel = peri
        ? peri.origem === "item" ? `a cada ${peri.valor} ${peri.unidade}` : `segue o tipo (${peri.valor} ${peri.unidade})`
        : "sem periodicidade";
      const st = equipSts[item.id];
      return {
        item_id: item.id,
        descricao: item.descricao,
        peri: peri ? { valor: peri.valor, unidade: peri.unidade } : null,
        periLabel,
        ultima: st?.ultima ?? "",
        proxima: st?.proxima ?? "",
        preenchidoPorLote: false,
      };
    });
    setFormDefinirDatas({ dataGlobal: "", itens: itensForm });
    setDialogDefinirDatas({ equip, tipo });
  }

  function aplicarDataGlobal() {
    const { dataGlobal } = formDefinirDatas;
    if (!dataGlobal) return;
    setFormDefinirDatas((f) => ({
      ...f,
      itens: f.itens.map((it) => {
        // Só preenche itens que ainda não têm ultima definida
        if (it.ultima) return it;
        return {
          ...it,
          ultima: dataGlobal,
          proxima: it.peri ? somarPeriodicidade(dataGlobal, it.peri.valor, it.peri.unidade) : "",
          preenchidoPorLote: true,
        };
      }),
    }));
  }

  function updateItemUltima(idx: number, ultima: string) {
    setFormDefinirDatas((f) => {
      const itens = [...f.itens];
      const it = itens[idx];
      itens[idx] = {
        ...it,
        ultima,
        proxima: it.peri && ultima ? somarPeriodicidade(ultima, it.peri.valor, it.peri.unidade) : it.proxima,
        preenchidoPorLote: false,
      };
      return { ...f, itens };
    });
  }

  function updateItemProxima(idx: number, proxima: string) {
    setFormDefinirDatas((f) => {
      const itens = [...f.itens];
      itens[idx] = { ...itens[idx], proxima };
      return { ...f, itens };
    });
  }

  async function salvarDefinirDatas() {
    if (!dialogDefinirDatas) return;
    const { equip } = dialogDefinirDatas;
    const itensComData = formDefinirDatas.itens.filter((it) => it.ultima || it.proxima);
    if (itensComData.length === 0) { toast({ title: "Informe ao menos uma data", variant: "destructive" }); return; }
    setSavingDatas(true);
    for (const it of itensComData) {
      const { error } = await (supabase as any).from("preventiva_item_status").upsert({
        equipamento_id: equip.id,
        item_id: it.item_id,
        ultima: it.ultima || null,
        proxima: it.proxima || null,
      }, { onConflict: "equipamento_id,item_id" });
      if (error) {
        setSavingDatas(false);
        toast({ title: "Erro ao salvar datas", description: error.message, variant: "destructive" });
        return;
      }
    }
    // update equipamentos summary
    const proximas = itensComData.map((it) => it.proxima).filter(Boolean) as string[];
    const minProxima = proximas.length > 0 ? proximas.sort()[0] : null;
    const ultimasDatas = itensComData.map((it) => it.ultima).filter(Boolean) as string[];
    const maxUltima = ultimasDatas.length > 0 ? ultimasDatas.sort().reverse()[0] : null;
    await supabase.from("equipamentos").update({
      checklist_proxima: minProxima,
      ...(maxUltima ? { checklist_ultima: maxUltima } : {}),
    } as any).eq("id", equip.id);
    setSavingDatas(false);
    toast({ title: "Datas definidas" });
    setDialogDefinirDatas(null);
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
    if (!isGestor) return;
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

  /* ─── Manutencao CRUD ───────────────────────────────────────────── */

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
    if (!isGestor) return;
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
    if (!isGestor) return;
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
      intervalo_valor: item.intervalo_valor != null ? String(item.intervalo_valor) : "",
      intervalo_unidade: item.intervalo_unidade ?? "meses",
    });
    setDialogItem(true);
  }

  async function salvarItem() {
    if (!formItem.descricao.trim()) { toast({ title: "Informe a descricao", variant: "destructive" }); return; }
    const tipoId = abaAtiva;
    if (tipoId === "sem_tipo") return;
    setSaving(true);
    const intervalorValor = formItem.intervalo_valor ? parseInt(formItem.intervalo_valor) : null;
    if (editandoItem) {
      const { error } = await supabase.from("preventiva_itens").update({
        descricao: formItem.descricao.trim(),
        categoria: formItem.categoria,
        medicao_trifasica: formItem.medicao_trifasica,
        intervalo_valor: intervalorValor,
        intervalo_unidade: intervalorValor ? formItem.intervalo_unidade : null,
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
        intervalo_valor: intervalorValor,
        intervalo_unidade: intervalorValor ? formItem.intervalo_unidade : null,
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

  /* ─── Execucao preventiva ──────────────────────────────────────── */

  function abrirExecutar(equip: Equipamento, tipo: PreventivaTipo) {
    const today = new Date().toISOString().split("T")[0];
    const checkItens = (itensPorTipo[tipo.id] ?? []).filter((i) => i.ativo);
    const equipSts = itemStatusMap[equip.id] ?? {};
    setExecForm({
      data: today,
      executado_por_id: "",
      executado_por_nome: "",
      itens: checkItens.map((item) => {
        const st = equipSts[item.id];
        const stTipo = statusInfo(st?.proxima ?? null).tipo;
        const isAFazer = stTipo !== "emdia";
        return {
          item_id: item.id,
          descricao: item.descricao,
          categoria: item.categoria,
          medicao_trifasica: item.medicao_trifasica,
          resultado: null,
          r: "", s: "", t: "",
          observacao: "",
          isAFazer,
        };
      }),
      observacoes: "",
    });
    setNaoVencidosAberto(false);
    setDialogExecutar({ equip, tipo });
  }

  async function concluirPreventiva() {
    if (!dialogExecutar || !execForm) return;
    if (!execForm.executado_por_id) { toast({ title: "Selecione o executor", variant: "destructive" }); return; }
    const itensAFazer = execForm.itens.filter((i) => i.isAFazer);
    if (itensAFazer.some((i) => i.resultado === null)) { toast({ title: "Responda todos os itens obrigatorios", variant: "destructive" }); return; }
    const itensRespondidos = execForm.itens.filter((i) => i.resultado !== null);
    if (itensRespondidos.some((i) => i.resultado === "NC" && !i.observacao.trim())) {
      toast({ title: "Itens NC precisam de observacao", variant: "destructive" }); return;
    }

    const qtd_nc = itensRespondidos.filter((i) => i.resultado === "NC").length;
    const itensParaSalvar = itensRespondidos.map((i) => ({
      item_id: i.item_id,
      descricao: i.descricao,
      categoria: i.categoria,
      resultado: i.resultado,
      r: i.r || null,
      s: i.s || null,
      t: i.t || null,
      observacao: i.observacao || null,
    }));

    setSavingExec(true);

    const { error: errEx } = await (supabase as any).from("preventiva_execucoes").insert({
      equipamento_id: dialogExecutar.equip.id,
      tipo_id: dialogExecutar.tipo.id,
      data: execForm.data,
      executado_por_id: execForm.executado_por_id || null,
      executado_por_nome: execForm.executado_por_nome,
      itens: itensParaSalvar,
      qtd_nc,
      observacoes: execForm.observacoes.trim() || null,
      criado_por: perfil?.id ?? null,
    });

    if (errEx) {
      setSavingExec(false);
      toast({ title: "Erro ao registrar", description: errEx.message, variant: "destructive" });
      return;
    }

    // Upsert item_status for each answered item
    const tipo = dialogExecutar.tipo;
    const updatedProximas: string[] = [];
    for (const i of itensRespondidos) {
      const itemObj = itens.find((it) => it.id === i.item_id);
      const peri = itemObj ? periodicidadeEfetiva(itemObj, tipo) : null;
      const proxima = peri ? somarPeriodicidade(execForm.data, peri.valor, peri.unidade) : null;
      if (proxima) updatedProximas.push(proxima);
      await (supabase as any).from("preventiva_item_status").upsert({
        equipamento_id: dialogExecutar.equip.id,
        item_id: i.item_id,
        ultima: execForm.data,
        proxima,
      }, { onConflict: "equipamento_id,item_id" });
    }

    // Compute checklist_proxima = min across all current item proximas
    const equipSts = itemStatusMap[dialogExecutar.equip.id] ?? {};
    const allProximas: string[] = [];
    for (const [itemId, st] of Object.entries(equipSts)) {
      const updated = itensRespondidos.find((i) => i.item_id === itemId);
      if (updated) {
        const itemObj = itens.find((it) => it.id === itemId);
        const peri = itemObj ? periodicidadeEfetiva(itemObj, tipo) : null;
        const p = peri ? somarPeriodicidade(execForm.data, peri.valor, peri.unidade) : null;
        if (p) allProximas.push(p);
      } else if (st.proxima) {
        allProximas.push(st.proxima);
      }
    }
    updatedProximas.forEach((p) => { if (!allProximas.includes(p)) allProximas.push(p); });
    const minProxima = allProximas.length > 0 ? allProximas.sort()[0] : null;

    await supabase.from("equipamentos").update({
      checklist_ultima: execForm.data,
      ...(minProxima ? { checklist_proxima: minProxima } : {}),
    } as any).eq("id", dialogExecutar.equip.id);

    setSavingExec(false);

    if (qtd_nc > 0) {
      toast({ title: `Preventiva registrada com ${qtd_nc} nao conformidad${qtd_nc === 1 ? "e" : "es"}` });
    } else {
      toast({ title: "Preventiva registrada com sucesso" });
    }

    setDialogExecutar(null);
    setExecForm(null);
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
    const updatedItens = itens.map((item) => {
      const idx = reordered.findIndex((r) => r.id === item.id);
      if (idx !== -1) return { ...item, ordem: idx + 1 };
      return item;
    });
    setItens(updatedItens);
    for (let i = 0; i < reordered.length; i++) {
      if (reordered[i].ordem !== i + 1) {
        await supabase.from("preventiva_itens").update({ ordem: i + 1 } as any).eq("id", reordered[i].id);
      }
    }
  }

  /* ─── Render helpers ───────────────────────────────────────────── */

  const equipDoFormManut = equipamentos.find((e) => e.id === formManut.equipamento_id);

  function renderEquipCard(equip: Equipamento, tipoId: string | null, showClassificar?: boolean) {
    const inativo = equip.status !== "ativo";
    const planosEquip = planosPorEquip[equip.id] ?? [];
    const aberto = expandido[equip.id] ?? false;

    if (inativo) {
      return (
        <div key={equip.id} className="rounded-lg border border-red-200 dark:border-red-800 border-l-[3px] border-l-red-400 dark:border-l-red-600 bg-red-50/60 dark:bg-red-950/20 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <button onClick={() => setExpandido((s) => ({ ...s, [equip.id]: !aberto }))} className="flex items-center gap-2.5 min-w-0 text-left">
              <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${aberto ? "" : "-rotate-90"}`} />
              <div className="min-w-0">
                <div className="font-semibold text-sm leading-tight truncate text-muted-foreground">{equip.nome}</div>
                {(() => { const metaParts = [equip.tag, equip.linha ? `Linha ${equip.linha}` : null]; return metaParts.filter(Boolean).length ? <div className="text-[11px] text-muted-foreground/70 truncate">{metaParts.filter(Boolean).join(" \u00b7 ")}</div> : null; })()}
              </div>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 font-semibold">Inativo</span>
              {isGestor && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="p-1 rounded-md hover:bg-muted text-muted-foreground"><MoreVertical className="h-4 w-4" /></button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => abrirEditarEquip(equip)}>Editar</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
          {aberto && (
            <div className="border-t border-red-200 dark:border-red-800 px-3.5 py-3 text-xs text-muted-foreground">
              Equipamento inativo — sem alertas.
            </div>
          )}
        </div>
      );
    }

    const resumo = resumoStatus(planosEquip);
    const tipoAtual = tipoId ? (tipos.find((t) => t.id === tipoId) ?? null) : null;
    const checkItens = tipoId ? (itensPorTipo[tipoId] ?? []).filter((i) => i.ativo) : [];
    const equipSts = tipoId ? (itemStatusMap[equip.id] ?? {}) : {};
    const itemStatusList = checkItens.map((item) => {
      const st = equipSts[item.id] ?? { ultima: null, proxima: null };
      return { item, st, si: statusInfo(st.proxima) };
    });
    const hasVencidaItem = itemStatusList.some((x) => x.si.tipo === "vencida");
    const hasAvencerItem = itemStatusList.some((x) => x.si.tipo === "avencer");
    const hasEmDiaItem = itemStatusList.some((x) => x.si.tipo === "emdia");
    const hasAnyItemStatus = itemStatusList.some((x) => x.st.proxima !== null);
    const hasVencida = hasVencidaItem || resumo.vencidas > 0;
    const hasAvencer = hasAvencerItem || resumo.avencer > 0;
    const hasAnyPlan = planosEquip.length > 0 || hasAnyItemStatus;
    const accent = hasVencida ? "border-l-red-500" : hasAvencer ? "border-l-amber-500" : hasAnyPlan ? "border-l-emerald-500" : "border-l-transparent";
    // Summary: earliest upcoming item
    const nextItemEntry = itemStatusList
      .filter((x) => x.si.tipo !== "vencida" && x.st.proxima)
      .sort((a, b) => (a.st.proxima! < b.st.proxima! ? -1 : 1))[0] ?? null;
    const vencidosCount = itemStatusList.filter((x) => x.si.tipo === "vencida").length;
    const metaParts = [equip.tag, equip.linha ? `Linha ${equip.linha}` : null];
    if (equip.tensao_v != null) metaParts.push(`${equip.tensao_v}V`);
    if (equip.corrente_nominal_a != null) metaParts.push(`${equip.corrente_nominal_a}A`);
    const meta = metaParts.filter(Boolean).join(" \u00b7 ");
    const execs = execucoesPorEquip[equip.id] ?? [];
    const histOpen = historicoAberto[equip.id] ?? false;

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
          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {resumo.vencidas > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">{resumo.vencidas} plan. venc.</span>}
            {resumo.avencer > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{resumo.avencer} a vencer</span>}
            {hasVencidaItem && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">Prev. vencida</span>}
            {!hasVencidaItem && hasAvencerItem && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">Prev. a vencer</span>}
            {!hasVencida && !hasAvencer && hasAnyPlan && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Em dia</span>}
            <span className="text-[11px] text-muted-foreground tabular-nums">{planosEquip.length}</span>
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
          <div className="border-t border-border/60 divide-y divide-border/40">

            {/* ── Preventiva por item ── */}
            {tipoId !== null && (
              <div className="px-3.5 py-2.5">
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <div className="text-[11px] font-semibold text-muted-foreground">Preventiva</div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {isGestor && tipoAtual && checkItens.length > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[11px] py-0 px-2 gap-1 text-muted-foreground"
                        onClick={(e) => { e.stopPropagation(); abrirDefinirDatas(equip, tipoAtual); }}
                      >
                        <CalendarDays className="h-3 w-3" /> Definir datas
                      </Button>
                    )}
                    {canExecutar && tipoAtual && checkItens.length > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 text-[11px] py-0 px-2 gap-1"
                        onClick={(e) => { e.stopPropagation(); abrirExecutar(equip, tipoAtual); }}
                      >
                        <PlayCircle className="h-3 w-3" /> Executar
                      </Button>
                    )}
                  </div>
                </div>

                {checkItens.length === 0 ? (
                  <div className="text-xs text-muted-foreground">Nenhum item ativo neste tipo.</div>
                ) : (
                  <>
                    {/* Summary line */}
                    {(vencidosCount > 0 || nextItemEntry) && (
                      <div className="flex items-center gap-2 mb-1.5 text-xs flex-wrap">
                        {vencidosCount > 0 && (
                          <span className="font-bold text-red-600 dark:text-red-400">{vencidosCount} vencido{vencidosCount > 1 ? "s" : ""}</span>
                        )}
                        {nextItemEntry && (
                          <span className="text-muted-foreground">Proxima: <span className="font-medium text-foreground">{fmt(nextItemEntry.st.proxima)} · {nextItemEntry.item.descricao}</span></span>
                        )}
                      </div>
                    )}
                    {/* Item list */}
                    <div className="space-y-0.5">
                      {itemStatusList.map(({ item, st, si }) => (
                        <div key={item.id} className="flex items-center gap-2 py-0.5">
                          <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${si.dot}`} />
                          <span className="text-xs flex-1 min-w-0 truncate">{item.descricao}</span>
                          {st.proxima ? (
                            <span className={`text-[11px] tabular-nums shrink-0 ${si.text}`}>{fmt(st.proxima)}</span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground shrink-0">sem data</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ── Outros planos ── */}
            <div>
              {planosEquip.length > 0 && (
                <div className="px-3.5 pt-2 pb-0.5">
                  <div className="text-[11px] font-semibold text-muted-foreground">Outros planos</div>
                </div>
              )}
              {planosEquip.length === 0 ? (
                <div className="px-3.5 py-2.5 text-xs text-muted-foreground">Nenhum plano de manutencao ainda.</div>
              ) : planosEquip.map((p) => {
                const st = statusInfo(p.proxima_execucao);
                const meta2 = [`a cada ${p.intervalo_valor} ${p.intervalo_unidade}`, `ultima ${fmt(p.ultima_execucao)}`, p.responsavel].filter(Boolean).join(" \u00b7 ");
                return (
                  <div key={p.id} className="group flex items-center justify-between gap-3 px-3.5 py-2 border-t border-border/40 hover:bg-muted/40">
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
                      {isGestor && (
                        <div className="flex gap-0.5 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <button onClick={() => abrirEditarManut(p)} className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                          <button onClick={() => setExcluirManut(p)} className="p-1.5 rounded-md hover:bg-muted text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {isGestor && (
                <div className="px-3.5 py-2 border-t border-border/40">
                  <button onClick={() => abrirNovaManutencao(equip.id)} className="w-full text-xs font-medium text-muted-foreground hover:text-primary border border-dashed border-border rounded-md py-1.5 transition-colors flex items-center justify-center gap-1">
                    <Plus className="h-3.5 w-3.5" /> Adicionar manutencao
                  </button>
                </div>
              )}
            </div>


            {/* ── Histórico de execuções ── */}
            {execs.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setHistoricoAberto((s) => ({ ...s, [equip.id]: !histOpen }))}
                  className="w-full flex items-center justify-between px-3.5 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <History className="h-3.5 w-3.5" />
                    Histórico ({execs.length})
                  </span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${histOpen ? "" : "-rotate-90"}`} />
                </button>
                {histOpen && (
                  <div className="border-t border-border/40 bg-muted/10 divide-y divide-border/30">
                    {execs.map((ex) => <ExecucaoRow key={ex.id} execucao={ex} />)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderTipoTab(tipo: PreventivaTipo) {
    const _ativos = equipamentos.filter((e) => e.tipo_id === tipo.id && e.status === "ativo");
    const _inativos = equipamentos.filter((e) => e.tipo_id === tipo.id && e.status !== "ativo");
    const equipsTipo = [..._ativos, ..._inativos];
    const todosTipoItens = itensPorTipo[tipo.id] ?? [];
    const tipoItensLocal = todosTipoItens.filter((i) => mostrarItensInativos || i.ativo);
    const checklistAberto = checklistsAbertos[tipo.id] !== false;

    return (
      <div className="space-y-4">
        {equipsTipo.length === 0 ? (
          <div className="text-center text-muted-foreground py-10 border rounded-xl text-sm">
            Nenhum equipamento neste tipo.
          </div>
        ) : (
          <div className="space-y-2.5">
            {equipsTipo.map((eq) => renderEquipCard(eq, tipo.id))}
          </div>
        )}

        {isGestor && (
          <Button variant="outline" onClick={abrirAddEquip} className="w-full border-dashed">
            <Plus className="h-4 w-4 mr-1" /> Adicionar equipamento
          </Button>
        )}

        <Collapsible
          open={checklistAberto}
          onOpenChange={(open) => setChecklistsAbertos((s) => ({ ...s, [tipo.id]: open }))}
        >
          <div className="border rounded-lg bg-card overflow-hidden">
            <CollapsibleTrigger asChild>
              <button className="flex items-center justify-between w-full px-4 py-3 hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-2">
                  {checklistAberto ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                  <span className="font-semibold text-sm">Lista da preventiva</span>
                  <span className="text-[11px] text-muted-foreground">
                    {todosTipoItens.filter((i) => i.ativo).length} ite{todosTipoItens.filter((i) => i.ativo).length !== 1 ? "ns" : "m"}
                  </span>
                </div>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="border-t">
                <div className="px-4 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Vale para todos os equipamentos deste tipo.
                </div>

                <div className="px-4 py-2.5 border-t border-border/40">
                  {periEditando === tipo.id ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <Input
                        type="number" min="1"
                        value={formPeri.valor}
                        onChange={(e) => setFormPeri((f) => ({ ...f, valor: e.target.value }))}
                        className="h-7 w-20 text-sm"
                        placeholder="Ex.: 12"
                        autoFocus
                      />
                      <Select value={formPeri.unidade} onValueChange={(v) => setFormPeri((f) => ({ ...f, unidade: v as any }))}>
                        <SelectTrigger className="h-7 w-28 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {UNIDADES.map((u) => <SelectItem key={u.v} value={u.v}>{u.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <button onClick={() => salvarPeriodicidade(tipo.id)} disabled={saving} className="text-xs font-semibold text-primary hover:underline disabled:opacity-50">Salvar</button>
                      <button onClick={() => setPeriEditando(null)} className="text-xs text-muted-foreground hover:text-foreground">Cancelar</button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {tipo.intervalo_valor
                          ? `Preventiva a cada ${tipo.intervalo_valor} ${tipo.intervalo_unidade}`
                          : "Periodicidade nao definida"}
                      </span>
                      {isGestor && (
                        <button
                          onClick={() => { setPeriEditando(tipo.id); setFormPeri({ valor: tipo.intervalo_valor ? String(tipo.intervalo_valor) : "", unidade: tipo.intervalo_unidade ?? "meses" }); }}
                          className="p-1 rounded hover:bg-muted text-muted-foreground"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {isGestor && todosTipoItens.some((i) => !i.ativo) && (
                  <div className="px-4 py-2 flex items-center gap-2 border-b border-border/40">
                    <button onClick={() => setMostrarItensInativos(!mostrarItensInativos)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                      {mostrarItensInativos ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {mostrarItensInativos ? "Ocultar inativos" : "Mostrar inativos"}
                    </button>
                  </div>
                )}

                {isGestor ? (
                  tipoItensLocal.length === 0 ? (
                    <div className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum item ainda.</div>
                  ) : (
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                      <SortableContext items={tipoItensLocal.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                        {tipoItensLocal.map((item) => (
                          <SortableItemRow
                            key={item.id}
                            item={item}
                            tipo={tipo}
                            isGestor={isGestor}
                            onEdit={abrirEditarItem}
                            onDeactivate={desativarItem}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  )
                ) : (
                  tipoItensLocal.length === 0 ? (
                    <div className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum item na lista.</div>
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
                  )
                )}

                {isGestor && (
                  <div className="px-3 py-2 border-t border-border/40">
                    <button
                      onClick={abrirNovoItem}
                      className="w-full text-xs font-medium text-muted-foreground hover:text-primary border border-dashed border-border rounded-md py-1.5 transition-colors flex items-center justify-center gap-1"
                    >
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
          Estes equipamentos nao tem tipo definido. Classifique-os para programar a preventiva.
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

  /* ─── Derived for exec dialog ──────────────────────────────────── */

  const execCanConcluir = !!execForm &&
    !!execForm.executado_por_id &&
    execForm.itens.filter((i) => i.isAFazer).every((i) => i.resultado !== null) &&
    execForm.itens.filter((i) => i.resultado !== null).every((i) => i.resultado !== "NC" || i.observacao.trim() !== "");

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

      {/* Seletor de tipo */}
      <div className="flex items-center gap-2">
        <Select value={abaAtiva || undefined} onValueChange={setAbaAtiva}>
          <SelectTrigger className="flex-1">
            <SelectValue placeholder="Tipo de equipamento" />
          </SelectTrigger>
          <SelectContent>
            {tiposAtivos.map((tipo) => (
              <SelectItem key={tipo.id} value={tipo.id}>
                <span className="flex items-center gap-1.5">
                  {vencidasPorTipo[tipo.id] && <span className="inline-block h-2 w-2 rounded-full bg-red-500 shrink-0" />}
                  {tipo.nome} ({contadorPorTipo[tipo.id] ?? 0})
                </span>
              </SelectItem>
            ))}
            <SelectItem value="sem_tipo">Sem tipo ({equipSemTipo.length})</SelectItem>
          </SelectContent>
        </Select>
        {isGestor && (
          <>
            <Button variant="outline" size="sm" className="shrink-0 h-9" onClick={abrirNovoTipo}>
              <Plus className="h-4 w-4 mr-1" /> Novo tipo
            </Button>
            {abaAtiva && abaAtiva !== "sem_tipo" && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="shrink-0 h-9 w-9 p-0">
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => {
                    const tipo = tiposAtivos.find((t) => t.id === abaAtiva);
                    if (tipo) abrirRenomearTipo(tipo);
                  }}>Renomear</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => {
                    const tipo = tiposAtivos.find((t) => t.id === abaAtiva);
                    if (tipo) setConfirmDesativarTipo(tipo);
                  }} className="text-destructive">Desativar</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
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
              <label className="text-sm font-medium">Tarefas</label>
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
            <DialogTitle>{editandoItem ? "Editar item" : "Novo item da lista"}</DialogTitle>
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
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Periodicidade propria <span className="text-muted-foreground font-normal">(opcional)</span></label>
              <div className="flex items-center gap-2">
                <Input
                  type="number" min="1"
                  value={formItem.intervalo_valor}
                  onChange={(e) => setFormItem((f) => ({ ...f, intervalo_valor: e.target.value }))}
                  className="h-8 w-20 text-sm"
                  placeholder="Ex.: 3"
                />
                <Select value={formItem.intervalo_unidade} onValueChange={(v) => setFormItem((f) => ({ ...f, intervalo_unidade: v as any }))}>
                  <SelectTrigger className="h-8 w-28 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {UNIDADES.map((u) => <SelectItem key={u.v} value={u.v}>{u.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-[11px] text-muted-foreground">Se vazio, usa a periodicidade do tipo.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogItem(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={salvarItem} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog definir datas iniciais */}
      <Dialog open={!!dialogDefinirDatas} onOpenChange={(o) => { if (!o && !savingDatas) setDialogDefinirDatas(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><CalendarDays className="h-5 w-5" /> Definir datas da preventiva</DialogTitle>
            <DialogDescription>{dialogDefinirDatas?.equip.nome}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-4 py-1 pr-1">
            {/* Preenchimento em lote */}
            <div className="bg-muted/40 rounded-lg p-3 space-y-2">
              <div className="text-xs font-semibold text-muted-foreground">Data da ultima execucao</div>
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={formDefinirDatas.dataGlobal}
                  onChange={(e) => setFormDefinirDatas((f) => ({ ...f, dataGlobal: e.target.value }))}
                  className="h-8 text-sm flex-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs shrink-0"
                  onClick={aplicarDataGlobal}
                  disabled={!formDefinirDatas.dataGlobal || formDefinirDatas.itens.every((it) => !!it.ultima)}
                >
                  Aplicar aos itens sem data
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Preenche apenas os itens que ainda nao tem data. A proxima e calculada automaticamente pela periodicidade.
              </p>
            </div>

            {/* Item list */}
            <div className="space-y-3">
              {formDefinirDatas.itens.map((it, idx) => (
                <div
                  key={it.item_id}
                  className={`border rounded-lg p-3 space-y-2 transition-colors ${
                    it.preenchidoPorLote
                      ? "border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/20 dark:border-emerald-700"
                      : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium leading-tight">{it.descricao}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {it.preenchidoPorLote && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          Preenchido
                        </span>
                      )}
                      <span className="text-[10px] text-muted-foreground mt-0.5">{it.periLabel}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">Ultima execucao</label>
                      <Input
                        type="date"
                        value={it.ultima}
                        onChange={(e) => updateItemUltima(idx, e.target.value)}
                        className="h-7 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">Proxima preventiva</label>
                      <Input
                        type="date"
                        value={it.proxima}
                        onChange={(e) => updateItemProxima(idx, e.target.value)}
                        className={`h-7 text-xs ${!it.proxima && it.ultima && !it.peri ? "border-amber-400 focus-visible:ring-amber-400" : ""}`}
                      />
                      {!it.proxima && it.ultima && !it.peri && (
                        <p className="text-[10px] text-amber-600 dark:text-amber-400">Sem periodicidade — informe manualmente.</p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogDefinirDatas(null)} disabled={savingDatas}>Cancelar</Button>
            <Button onClick={salvarDefinirDatas} disabled={savingDatas}>
              {savingDatas && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar
            </Button>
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

      {/* ═══ Dialog EXECUTAR PREVENTIVA ════════════════════════════ */}
      <Dialog
        open={!!dialogExecutar}
        onOpenChange={(o) => { if (!o && !savingExec) { setDialogExecutar(null); setExecForm(null); } }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PlayCircle className="h-5 w-5 text-primary" />
              Executar Preventiva
            </DialogTitle>
            {dialogExecutar && (
              <DialogDescription asChild>
                <div className="space-y-0.5 text-left">
                  <div className="font-medium text-foreground">
                    {dialogExecutar.equip.nome}
                    {dialogExecutar.equip.tag && <span className="text-muted-foreground font-normal"> · {dialogExecutar.equip.tag}</span>}
                    {dialogExecutar.equip.linha && <span className="text-muted-foreground font-normal"> · Linha {dialogExecutar.equip.linha}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3">
                    <span>Tipo: <span className="font-medium text-foreground">{dialogExecutar.tipo.nome}</span></span>
                    {dialogExecutar.equip.tensao_v != null && <span>Tensao: <span className="font-medium text-foreground">{dialogExecutar.equip.tensao_v}V</span></span>}
                    {dialogExecutar.equip.corrente_nominal_a != null && <span>Corrente nominal: <span className="font-medium text-foreground">{dialogExecutar.equip.corrente_nominal_a}A</span></span>}
                  </div>
                </div>
              </DialogDescription>
            )}
          </DialogHeader>

          {execForm && (() => {
            const itensAFazer = execForm.itens.filter((i) => i.isAFazer);
            const itensNaoVencidos = execForm.itens.filter((i) => !i.isAFazer);
            const makeOnChange = (idx: number) => (updated: ExecItemState) =>
              setExecForm((f) => {
                if (!f) return f;
                const newItens = [...f.itens];
                newItens[idx] = updated;
                return { ...f, itens: newItens };
              });
            return (
              <div className="max-h-[62vh] overflow-y-auto space-y-4 py-1 pr-1">
                {/* Data + Executor */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Data da execucao *</label>
                    <Input
                      type="date"
                      value={execForm.data}
                      onChange={(e) => setExecForm((f) => f ? { ...f, data: e.target.value } : f)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Executado por *</label>
                    <Select
                      value={execForm.executado_por_id}
                      onValueChange={(v) => {
                        const op = operadores.find((o) => o.id === v);
                        setExecForm((f) => f ? { ...f, executado_por_id: v, executado_por_nome: op?.nome ?? "" } : f);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={operadores.length === 0 ? "Nenhum tecnico cadastrado" : "Selecione..."} />
                      </SelectTrigger>
                      <SelectContent>
                        {operadores.map((o) => (
                          <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* A fazer agora */}
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold">
                    A fazer agora
                    <span className="text-xs font-normal text-muted-foreground ml-2">
                      {itensAFazer.filter((i) => i.resultado !== null).length}/{itensAFazer.length} respondidos
                    </span>
                  </div>
                  {itensAFazer.length === 0 ? (
                    <div className="text-sm text-muted-foreground text-center py-4 border rounded-lg bg-muted/20">
                      Nenhum item vencido ou sem data.
                    </div>
                  ) : (
                    <div className="border rounded-lg divide-y overflow-hidden">
                      {itensAFazer.map((item) => {
                        const idx = execForm.itens.findIndex((i) => i.item_id === item.item_id);
                        return (
                          <ExecItemFormRow
                            key={item.item_id}
                            item={item}
                            correnteNominal={dialogExecutar?.equip.corrente_nominal_a ?? null}
                            onChange={makeOnChange(idx)}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Nao vencidos (opcional) */}
                {itensNaoVencidos.length > 0 && (
                  <Collapsible open={naoVencidosAberto} onOpenChange={setNaoVencidosAberto}>
                    <CollapsibleTrigger asChild>
                      <button className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full text-left">
                        {naoVencidosAberto ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        <span className="font-medium">Nao vencidos — opcional ({itensNaoVencidos.length})</span>
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="border rounded-lg divide-y overflow-hidden mt-1.5">
                        {itensNaoVencidos.map((item) => {
                          const idx = execForm.itens.findIndex((i) => i.item_id === item.item_id);
                          return (
                            <ExecItemFormRow
                              key={item.item_id}
                              item={item}
                              correnteNominal={dialogExecutar?.equip.corrente_nominal_a ?? null}
                              onChange={makeOnChange(idx)}
                            />
                          );
                        })}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {/* Observacoes gerais */}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Observacoes gerais</label>
                  <Textarea
                    value={execForm.observacoes}
                    onChange={(e) => setExecForm((f) => f ? { ...f, observacoes: e.target.value } : f)}
                    placeholder="Opcional"
                    rows={2}
                  />
                </div>
              </div>
            );
          })()}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => { setDialogExecutar(null); setExecForm(null); }}
              disabled={savingExec}
            >
              Cancelar
            </Button>
            <Button onClick={concluirPreventiva} disabled={savingExec || !execCanConcluir}>
              {savingExec && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              Concluir preventiva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
