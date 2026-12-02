import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Input } from "@/components/ui/input";
import { Loader2, Wrench, Play, CheckCircle2, Clock, RefreshCw, CalendarRange, Package, PackageCheck, Pencil, Trash2, ClipboardList, XCircle, Building2, AlertCircle, ChevronDown, ShoppingCart, Users, Paperclip, ExternalLink } from "lucide-react";
import { comprimirImagem } from "@/lib/imagem";

function toStr(d: Date) { return d.toISOString().split("T")[0]; }
function inicioSemana(d: Date) {
  const dow = d.getDay();
  const seg = new Date(d);
  seg.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1));
  return seg;
}

type AtalhoData = "hoje" | "semana" | "mes" | "mes_passado" | null;
const ATALHOS: { id: AtalhoData; label: string }[] = [
  { id: "hoje",        label: "Hoje" },
  { id: "semana",      label: "Esta semana" },
  { id: "mes",         label: "Este mês" },
  { id: "mes_passado", label: "Mês passado" },
];
function calcAtalho(id: AtalhoData): { inicio: string; fim: string } {
  const d = new Date();
  if (id === "hoje")   return { inicio: toStr(d), fim: toStr(d) };
  if (id === "semana") return { inicio: toStr(inicioSemana(d)), fim: toStr(d) };
  if (id === "mes")    return { inicio: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`, fim: toStr(d) };
  if (id === "mes_passado") {
    const ultimoDia = new Date(d.getFullYear(), d.getMonth(), 0);
    const primeiroDia = new Date(ultimoDia.getFullYear(), ultimoDia.getMonth(), 1);
    return { inicio: toStr(primeiroDia), fim: toStr(ultimoDia) };
  }
  return { inicio: "", fim: "" };
}

interface OS {
  id: string;
  equipamento_id: string | null;
  descricao_problema: string;
  prioridade: string;
  tipo: string;
  status: string;
  aberta_por: string | null;
  tecnico_id: string | null;
  tecnico_nome: string | null;
  solucao_aplicada: string | null;
  peca_aguardada: string | null;
  peca_previsao: string | null;
  aberta_em: string | null;
  iniciado_em: string | null;
  concluido_em: string | null;
  observacoes_andamento: string | null;
  motivo_reprovacao: string | null;
  reprovada_em: string | null;
  externa: boolean | null;
  empresa_externa: string | null;
  contato_externo: string | null;
  prazo_retorno: string | null;
  peca_solicitada: boolean | null;
  peca_solicitada_em: string | null;
  anexos: { path: string; nome: string; tipo: string; tamanho: number }[] | null;
  equipamentos?: { nome: string; tag: string | null; linha: number | null } | null;
}

interface Andamento {
  id: string;
  tipo: string;
  texto: string;
  criado_por: string | null;
  criado_em: string | null;
}

const TIPO_LABEL: Record<string, string> = {
  inicio:          "OS iniciada",
  aguardando_peca: "Aguardando peça",
  peca_chegou:     "Peça chegou",
  conclusao:       "Solução registrada",
};

interface PainelManutencaoProps {
  papel: string;
  perfilId: string;
  perfilNome: string;
}

const PRIORIDADE_CONFIG: Record<string, { label: string; class: string }> = {
  baixa:   { label: "Baixa",   class: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700" },
  media:   { label: "Média",   class: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700" },
  alta:    { label: "Alta",    class: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700" },
  critica: { label: "Crítica", class: "bg-red-100 text-red-700 border-red-200 font-bold dark:bg-red-900/40 dark:text-red-300 dark:border-red-700" },
};

const STATUS_TABS = [
  { value: "aberta",                label: "Aberta" },
  { value: "em_andamento",          label: "Em Andamento" },
  { value: "aguardando_peca",       label: "Aguard. Peça" },
  { value: "aguardando_aprovacao",  label: "Aguard. Aprovação" },
  { value: "concluida",             label: "Concluída" },
] as const;

const STATUS_CONFIG: Record<string, { label: string; class: string }> = {
  aberta:               { label: "Aberta",             class: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700" },
  em_andamento:         { label: "Em Andamento",        class: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700" },
  aguardando_peca:      { label: "Aguard. Peça",        class: "bg-yellow-100 text-yellow-700 border-yellow-200 dark:bg-yellow-900/40 dark:text-yellow-300 dark:border-yellow-700" },
  aguardando_aprovacao: { label: "Aguard. Aprovação",   class: "bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-900/40 dark:text-orange-300 dark:border-orange-700" },
  concluida:            { label: "Concluída",           class: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700" },
};

const STATUS_DOT: Record<string, string> = {
  aberta:               "bg-slate-400",
  em_andamento:         "bg-amber-500",
  aguardando_peca:      "bg-pink-500",
  aguardando_aprovacao: "bg-orange-500",
  concluida:            "bg-green-500",
};

const _spFmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// Garante que a string ISO seja tratada como UTC mesmo se vier sem sufixo de timezone
// (ocorre quando a coluna no banco é TIMESTAMP sem timezone)
function toUtc(iso: string): Date {
  return new Date(/[Z+]/.test(iso) ? iso : iso + "Z");
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const parts = _spFmt.formatToParts(toUtc(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

// Converte ISO → "YYYY-MM-DDTHH:mm" no fuso Sao Paulo (para input datetime-local)
function toDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  return toUtc(iso)
    .toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" })
    .replace(" ", "T")
    .substring(0, 16);
}

// Interpreta valor de datetime-local (sem fuso) como horário de Sao Paulo e retorna ISO UTC
function spLocalToISO(datetimeLocal: string): string {
  if (!datetimeLocal) return new Date().toISOString();
  // Sao Paulo é UTC-3 sem horário de verão desde 2019
  const asUTC = new Date(datetimeLocal + ":00Z");
  return new Date(asUTC.getTime() + 3 * 60 * 60 * 1000).toISOString();
}

// Converte "YYYY-MM-DD" (data local de SP) para ISO UTC, usando meio-dia SP como horário
function spDateToISO(dateStr: string): string {
  return new Date(`${dateStr}T12:00:00-03:00`).toISOString();
}

// Retorna a data atual no fuso SP como "YYYY-MM-DD"
function hojeEmSP(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

// Converte ISO para "YYYY-MM-DD" no fuso SP
function isoToDateSP(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

export default function PainelManutencao({ papel, perfilId, perfilNome }: PainelManutencaoProps) {
  const [oss, setOss] = useState<OS[]>([]);
  const [loading, setLoading] = useState(true);
  const [tabAtiva, setTabAtiva] = useState<string>("aberta");
  const [tipoFiltro, setTipoFiltro] = useState<"todas" | "corretiva" | "preventiva">("todas");
  const [externaFiltro, setExternaFiltro] = useState<"todas" | "interna" | "externa">("todas");

  const [solucao_aplicadaDialogOS, setSolucaoDialogOS] = useState<OS | null>(null);
  const [solucao_aplicadaText, setSolucaoText] = useState("");
  const [savingSolucao, setSavingSolucao] = useState(false);
  const [estoqueItems, setEstoqueItems] = useState<{ id: string; nome: string; unidade: string; quantidade: number }[]>([]);
  const [pecasUtilizadas, setPecasUtilizadas] = useState<{ item_id: string; nome: string; unidade: string; quantidade: string }[]>([]);

  const [confirmarConclusaoOS, setConfirmarConclusaoOS] = useState<OS | null>(null);
  const [savingConclusao, setSavingConclusao] = useState(false);
  const [dataConclusao, setDataConclusao] = useState("");
  const [erroConclusao, setErroConclusao] = useState("");

  const [reprovarDialogOS, setReprovarDialogOS] = useState<OS | null>(null);
  const [motivoReprovacao, setMotivoReprovacao] = useState("");
  const [savingReprovacao, setSavingReprovacao] = useState(false);

  const [iniciarConfirmOS, setIniciarConfirmOS] = useState<OS | null>(null);

  const [aguardarPecaOS, setAguardarPecaOS] = useState<OS | null>(null);
  const [pecaText, setPecaText] = useState("");
  const [previsaoText, setPrevisaoText] = useState("");
  const [savingPeca, setSavingPeca] = useState(false);

  const [editOS, setEditOS] = useState<OS | null>(null);
  const [editForm, setEditForm] = useState({ equipamento_id: "", descricao_problema: "", prioridade: "media", tecnico_nome: "", aberta_em: "", concluido_em: "", externa: false, empresa_externa: "", contato_externo: "", prazo_retorno: "" });
  const [editEquipamentos, setEditEquipamentos] = useState<{ id: string; nome: string; tag: string | null; linha: number | null }[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const [andamentoOS, setAndamentoOS] = useState<OS | null>(null);
  const [andamentoObs, setAndamentoObs] = useState("");
  const [andamentoPecas, setAndamentoPecas] = useState<{ item_id: string; nome: string; unidade: string; quantidade: string }[]>([]);
  const [andamentoEstoque, setAndamentoEstoque] = useState<{ id: string; nome: string; unidade: string; quantidade: number }[]>([]);
  const [savingAndamento, setSavingAndamento] = useState(false);

  const [movsPorOS, setMovsPorOS] = useState<Record<string, { id: string; item_id: string; quantidade: number; nome: string; unidade: string }[]>>({});
  const [qtdEditadas, setQtdEditadas] = useState<Record<string, string>>({});
  const [savingMovIds, setSavingMovIds] = useState<Record<string, boolean>>({});

  const [avulsasPorOS, setAvulsasPorOS] = useState<Record<string, { id: string; descricao: string }[]>>({});
  const [andamentoPecasAvulsas, setAndamentoPecasAvulsas] = useState<string[]>([]);
  const [solucaoPecasAvulsas, setSolucaoPecasAvulsas] = useState<string[]>([]);
  const [expandedAvulsas, setExpandedAvulsas] = useState<Record<string, boolean>>({});
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const [savingPecaSolicitada, setSavingPecaSolicitada] = useState<Set<string>>(new Set());
  const [savingPecaChegou, setSavingPecaChegou] = useState<Set<string>>(new Set());
  const [savingIniciarOS, setSavingIniciarOS] = useState(false);
  const [tecnicoSelecionadoNome, setTecnicoSelecionadoNome] = useState("");
  const [solucaoAnexos, setSolucaoAnexos] = useState<File[]>([]);
  const [removendoAnexo, setRemovendoAnexo] = useState<string | null>(null);
  const anexoInputRef = useRef<HTMLInputElement>(null);

  const [tecnicos, setTecnicos] = useState<{ id: string; nome: string; ativo: boolean }[]>([]);
  const [todosOsTecnicos, setTodosOsTecnicos] = useState<{ id: string; nome: string; ativo: boolean }[]>([]);
  const [tecnicosModalOpen, setTecnicosModalOpen] = useState(false);
  const [novoTecnicoNome, setNovoTecnicoNome] = useState("");
  const [savingNovoTecnico, setSavingNovoTecnico] = useState(false);
  const [togglingTecnicoId, setTogglingTecnicoId] = useState<string | null>(null);

  const [andamentosPorOS, setAndamentosPorOS] = useState<Record<string, Andamento[]>>({});
  const [novoAndamentoTexts, setNovoAndamentoTexts] = useState<Record<string, string>>({});
  const [savingAndamentoId, setSavingAndamentoId] = useState<string | null>(null);
  const andamentosLoadedRef = useRef<Set<string>>(new Set());

  const carregarAndamentos = useCallback(async (osId: string) => {
    const { data } = await (supabase as any)
      .from("os_andamentos")
      .select("id, tipo, texto, criado_por, criado_em")
      .eq("os_id", osId)
      .order("criado_em", { ascending: true });
    setAndamentosPorOS((prev) => ({ ...prev, [osId]: data ?? [] }));
  }, []);

  const toggleCard = useCallback((id: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
    // Load andamentos on first expand
    if (!andamentosLoadedRef.current.has(id)) {
      andamentosLoadedRef.current.add(id);
      carregarAndamentos(id);
    }
  }, [carregarAndamentos]);

  const mesAtual = useMemo(() => calcAtalho("mes"), []);
  const [dataInicio, setDataInicio] = useState(mesAtual.inicio);
  const [dataFim, setDataFim] = useState(mesAtual.fim);
  const [atalhoAtivo, setAtalhoAtivo] = useState<AtalhoData>("mes");

  function aplicarAtalho(id: AtalhoData) {
    const { inicio, fim } = calcAtalho(id);
    setDataInicio(inicio);
    setDataFim(fim);
    setAtalhoAtivo(id);
  }

  const fetchOss = useCallback(async () => {
    const { data, error } = await (supabase as any)
      .from("ordens_servico")
      .select([
        "id", "equipamento_id", "descricao_problema", "prioridade", "tipo", "status",
        "aberta_por", "tecnico_id", "tecnico_nome", "solucao_aplicada",
        "peca_aguardada", "peca_previsao", "peca_solicitada", "peca_solicitada_em",
        "aberta_em", "iniciado_em", "concluido_em",
        "observacoes_andamento", "motivo_reprovacao", "reprovada_em",
        "externa", "empresa_externa", "contato_externo", "prazo_retorno",
        "anexos",
        "equipamentos(nome, tag, linha)",
      ].join(", "))
      .order("aberta_em", { ascending: false })
      .limit(5000);
    if (error) {
      console.error("[PainelManutencao] fetchOss error:", error);
      toast({ title: "Erro ao carregar OS", description: error.message, variant: "destructive" });
    } else {
      setOss(data ?? []);
    }
    setLoading(false);
  }, []);

  const fetchTecnicos = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("tecnicos_manutencao")
      .select("id, nome, ativo")
      .eq("ativo", true)
      .order("nome");
    setTecnicos(data ?? []);
  }, []);

  const fetchTodosTecnicos = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("tecnicos_manutencao")
      .select("id, nome, ativo")
      .order("nome");
    setTodosOsTecnicos(data ?? []);
  }, []);


  useEffect(() => {
    fetchOss();
    fetchTecnicos();
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("ordens-servico-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "ordens_servico" }, () => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => fetchOss(), 800);
      })
      .subscribe();
    return () => {
      if (debounce) clearTimeout(debounce);
      supabase.removeChannel(channel);
    };
  }, [fetchOss]);

  const ossPorOrigem = useMemo(() => {
    if (externaFiltro === "externa") return oss.filter((o) => o.externa === true);
    if (externaFiltro === "interna") return oss.filter((o) => !o.externa);
    return oss;
  }, [oss, externaFiltro]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    ossPorOrigem.forEach((o) => { c[o.status] = (c[o.status] ?? 0) + 1; });
    return c;
  }, [ossPorOrigem]);

  const ossFiltradas = useMemo(() => {
    let porStatus = ossPorOrigem.filter((o) => o.status === tabAtiva);
    if (tabAtiva === "concluida") {
      porStatus = porStatus.filter((o) => {
        if (!o.concluido_em) return false;
        const dia = o.concluido_em.split("T")[0];
        if (dataInicio && dia < dataInicio) return false;
        if (dataFim && dia > dataFim) return false;
        return true;
      });
    }
    if (tipoFiltro !== "todas") {
      porStatus = porStatus.filter((o) => (o.tipo ?? "corretiva") === tipoFiltro);
    }
    return porStatus;
  }, [ossPorOrigem, tabAtiva, dataInicio, dataFim, tipoFiltro]);

  useEffect(() => {
    if (tabAtiva !== "aguardando_aprovacao" && tabAtiva !== "concluida" && tabAtiva !== "em_andamento") return;
    const osIds = ossFiltradas.map(os => os.id);
    if (osIds.length === 0) return;
    // batch: 2 queries no lugar de N*2
    recarregarMovsLote(osIds);
    recarregarAvulsasLote(osIds);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabAtiva, ossFiltradas]);

  async function adicionarTecnico() {
    const nome = novoTecnicoNome.trim();
    if (!nome) return;
    setSavingNovoTecnico(true);
    const { error } = await (supabase as any)
      .from("tecnicos_manutencao")
      .insert({ nome, ativo: true });
    setSavingNovoTecnico(false);
    if (error) {
      if (error.code === "23505") {
        toast({ title: "Técnico já cadastrado", variant: "destructive" });
      } else {
        toast({ title: "Erro ao adicionar técnico", description: error.message, variant: "destructive" });
      }
      return;
    }
    setNovoTecnicoNome("");
    toast({ title: "Técnico adicionado!" });
    await fetchTecnicos();
    await fetchTodosTecnicos();
  }

  async function toggleAtivoTecnico(id: string, ativo: boolean) {
    setTogglingTecnicoId(id);
    const { error } = await (supabase as any)
      .from("tecnicos_manutencao")
      .update({ ativo: !ativo })
      .eq("id", id);
    setTogglingTecnicoId(null);
    if (error) {
      toast({ title: "Erro ao atualizar técnico", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: ativo ? "Técnico desativado" : "Técnico reativado" });
    await fetchTecnicos();
    await fetchTodosTecnicos();
  }

  async function salvarAguardarPeca() {
    if (!aguardarPecaOS || savingPeca) return;
    if (!pecaText.trim()) {
      toast({ title: "Informe qual peça está sendo aguardada", variant: "destructive" });
      return;
    }
    setSavingPeca(true);
    const osId = aguardarPecaOS.id;
    const pecaNome = pecaText.trim();
    const { error } = await (supabase as any).from("ordens_servico").update({
      status: "aguardando_peca",
      peca_aguardada: pecaNome,
      peca_previsao: previsaoText || null,
    }).eq("id", osId);
    setSavingPeca(false);
    if (error) { toast({ title: "Erro ao registrar peça", description: error.message, variant: "destructive" }); return; }
    await (supabase as any).from("os_andamentos").insert({
      os_id: osId, tipo: "aguardando_peca", texto: `Aguardando peça: ${pecaNome}`, criado_por: perfilNome,
    });
    await carregarAndamentos(osId);
    toast({ title: "OS aguardando peça" });
    setAguardarPecaOS(null);
    setPecaText("");
    setPrevisaoText("");
  }

  async function pecaChegou(os: OS) {
    if (savingPecaChegou.has(os.id)) return;
    setSavingPecaChegou((prev) => new Set(prev).add(os.id));
    const pecaNome = os.peca_aguardada?.trim() || "";
    const textoPecaChegou = pecaNome ? `Peça chegou: ${pecaNome}` : "Peça chegou";
    try {
      const { error } = await (supabase as any).from("ordens_servico").update({
        status: "em_andamento",
        peca_aguardada: null,
        peca_previsao: null,
      }).eq("id", os.id);
      if (error) { toast({ title: "Erro ao registrar chegada da peça", description: error.message, variant: "destructive" }); return; }
      await (supabase as any).from("os_andamentos").insert({
        os_id: os.id, tipo: "peca_chegou", texto: textoPecaChegou, criado_por: perfilNome,
      });
      await carregarAndamentos(os.id);
      toast({ title: "Peça registrada — OS voltou para Em Andamento" });
    } finally {
      setSavingPecaChegou((prev) => { const s = new Set(prev); s.delete(os.id); return s; });
    }
  }

  async function iniciarOS(os: OS, tecnicoNome: string) {
    if (savingIniciarOS) return;
    setSavingIniciarOS(true);
    try {
      const { error } = await (supabase as any).from("ordens_servico").update({
        status: "em_andamento",
        tecnico_id: null,
        tecnico_nome: tecnicoNome,
        iniciado_em: new Date().toISOString(),
      }).eq("id", os.id);
      if (error) { toast({ title: "Erro ao iniciar OS", description: error.message, variant: "destructive" }); return; }
      await (supabase as any).from("os_andamentos").insert({
        os_id: os.id, tipo: "inicio", texto: "OS iniciada", criado_por: tecnicoNome,
      });
      await carregarAndamentos(os.id);
      toast({ title: "OS iniciada!" });
      setIniciarConfirmOS(null);
      setTecnicoSelecionadoNome("");
    } finally {
      setSavingIniciarOS(false);
    }
  }

  async function abrirAndamento(os: OS) {
    setAndamentoOS(os);
    setAndamentoObs(os.observacoes_andamento ?? "");
    setAndamentoPecas([]);
    setAndamentoPecasAvulsas([]);
    const { data } = await (supabase as any)
      .from("estoque_manutencao")
      .select("id, nome, unidade, quantidade")
      .order("nome", { ascending: true });
    setAndamentoEstoque(data ?? []);
  }

  async function registrarAndamento(osId: string) {
    const texto = (novoAndamentoTexts[osId] ?? "").trim();
    if (!texto) return;
    setSavingAndamentoId(osId);
    const { error } = await (supabase as any).from("os_andamentos").insert({
      os_id: osId,
      texto,
      criado_por: perfilNome,
    });
    setSavingAndamentoId(null);
    if (error) {
      toast({ title: "Erro ao registrar andamento", description: error.message, variant: "destructive" });
    } else {
      setNovoAndamentoTexts((prev) => ({ ...prev, [osId]: "" }));
      await carregarAndamentos(osId);
      toast({ title: "Andamento registrado!" });
    }
  }

  function adicionarAndamentoPeca() {
    setAndamentoPecas(prev => [...prev, { item_id: "", nome: "", unidade: "", quantidade: "1" }]);
  }

  function removerAndamentoPeca(idx: number) {
    setAndamentoPecas(prev => prev.filter((_, i) => i !== idx));
  }

  function updateAndamentoPeca(idx: number, item_id: string) {
    const item = andamentoEstoque.find(i => i.id === item_id);
    if (!item) return;
    setAndamentoPecas(prev => prev.map((p, i) =>
      i === idx ? { ...p, item_id, nome: item.nome, unidade: item.unidade } : p
    ));
  }

  async function salvarAndamento() {
    if (!andamentoOS) return;
    setSavingAndamento(true);

    const pecasValidas = andamentoPecas.filter(p => p.item_id && parseFloat(p.quantidade) > 0);
    for (const peca of pecasValidas) {
      const qtd = parseFloat(peca.quantidade);
      const item = andamentoEstoque.find(i => i.id === peca.item_id);
      if (!item) continue;
      await Promise.all([
        (supabase as any).from("movimentacoes_estoque").insert({
          item_id: peca.item_id,
          tipo: "saida",
          quantidade: qtd,
          motivo: `OS andamento: ${andamentoOS.descricao_problema}`,
          ordem_servico_id: andamentoOS.id,
          criado_por: perfilNome,
        }),
        (supabase as any).from("estoque_manutencao")
          .update({ quantidade: Math.max(0, item.quantidade - qtd) })
          .eq("id", peca.item_id),
      ]);
    }

    const avulsasValidas = andamentoPecasAvulsas.map(d => d.trim()).filter(Boolean);
    for (const descricao of avulsasValidas) {
      await (supabase as any).from("pecas_avulsas_os").insert({
        os_id: andamentoOS.id,
        descricao,
        criado_por: perfilNome,
      });
    }

    const osId = andamentoOS.id;
    setSavingAndamento(false);
    toast({ title: "Andamento registrado!" });
    setAndamentoOS(null);
    setAndamentoObs("");
    setAndamentoPecas([]);
    setAndamentoPecasAvulsas([]);
    await recarregarMovsOS(osId);
    await recarregarAvulsasOS(osId);
  }

  async function abrirDialogSolucao(os: OS) {
    setSolucaoDialogOS(os);
    setSolucaoText("");
    setPecasUtilizadas([]);
    setSolucaoPecasAvulsas([]);
    const { data } = await (supabase as any)
      .from("estoque_manutencao")
      .select("id, nome, unidade, quantidade")
      .order("nome", { ascending: true });
    setEstoqueItems(data ?? []);
  }

  function adicionarPeca() {
    setPecasUtilizadas(prev => [...prev, { item_id: "", nome: "", unidade: "", quantidade: "1" }]);
  }

  function removerPeca(idx: number) {
    setPecasUtilizadas(prev => prev.filter((_, i) => i !== idx));
  }

  function updatePeca(idx: number, item_id: string) {
    const item = estoqueItems.find(i => i.id === item_id);
    if (!item) return;
    setPecasUtilizadas(prev => prev.map((p, i) =>
      i === idx ? { ...p, item_id, nome: item.nome, unidade: item.unidade } : p
    ));
  }

  function sanitizarNomeArquivo(nome: string): string {
    return nome
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  function fmtBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function onAnexoInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    const validos: File[] = [];
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) {
        toast({ title: `"${file.name}" excede 10 MB e não será enviado`, variant: 'destructive' });
      } else {
        validos.push(file);
      }
    }
    setSolucaoAnexos(prev => [...prev, ...validos]);
    e.target.value = '';
  }

  async function abrirAnexo(path: string) {
    const { data, error } = await (supabase as any).storage.from('os-anexos').createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      toast({ title: 'Erro ao abrir arquivo', description: error?.message, variant: 'destructive' });
      return;
    }
    window.open(data.signedUrl, '_blank');
  }

  async function removerAnexoOS(os: OS, path: string) {
    if (!window.confirm('Remover este anexo? Esta ação não pode ser desfeita.')) return;
    setRemovendoAnexo(path);
    const { error: storageError } = await (supabase as any).storage.from('os-anexos').remove([path]);
    if (storageError) {
      toast({ title: 'Erro ao remover arquivo', description: storageError.message, variant: 'destructive' });
      setRemovendoAnexo(null);
      return;
    }
    const novosAnexos = (os.anexos ?? []).filter((a) => a.path !== path);
    const { error: dbError } = await (supabase as any).from('ordens_servico').update({ anexos: novosAnexos }).eq('id', os.id);
    setRemovendoAnexo(null);
    if (dbError) {
      toast({ title: 'Erro ao atualizar OS', description: dbError.message, variant: 'destructive' });
      return;
    }
    setOss(prev => prev.map(o => o.id === os.id ? { ...o, anexos: novosAnexos } : o));
    toast({ title: 'Anexo removido' });
  }

  async function registrarSolucao() {
    if (!solucao_aplicadaDialogOS || savingSolucao) return;
    if (!solucao_aplicadaText.trim()) {
      toast({ title: "Descreva a solução aplicada", variant: "destructive" });
      return;
    }
    setSavingSolucao(true);

    // Upload de anexos
    const anexosSalvos: { path: string; nome: string; tipo: string; tamanho: number }[] = [];
    for (const file of solucaoAnexos) {
      const isImagem = file.type.startsWith('image/');
      let conteudo: Blob = file;
      let nomeOriginal = file.name;
      let tipoFinal = file.type;
      let tamanhoFinal = file.size;
      if (isImagem) {
        conteudo = await comprimirImagem(file);
        nomeOriginal = nomeOriginal.replace(/\.[^.]+$/, '.jpg');
        tipoFinal = 'image/jpeg';
        tamanhoFinal = conteudo.size;
      }
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const caminho = `${solucao_aplicadaDialogOS.id}/${ts}-${sanitizarNomeArquivo(nomeOriginal)}`;
      const { error: uploadError } = await (supabase as any).storage.from('os-anexos').upload(caminho, conteudo, { contentType: tipoFinal });
      if (uploadError) {
        toast({ title: `Erro ao enviar "${file.name}"`, description: uploadError.message, variant: 'destructive' });
        setSavingSolucao(false);
        return;
      }
      anexosSalvos.push({ path: caminho, nome: file.name, tipo: tipoFinal, tamanho: tamanhoFinal });
    }

    const updatePayload: Record<string, any> = {
      status: "aguardando_aprovacao",
      solucao_aplicada: solucao_aplicadaText.trim(),
    };
    if (anexosSalvos.length > 0) updatePayload.anexos = anexosSalvos;

    const { error } = await (supabase as any).from("ordens_servico").update(updatePayload).eq("id", solucao_aplicadaDialogOS.id);

    if (error) {
      setSavingSolucao(false);
      toast({ title: "Erro ao registrar solução", description: error.message, variant: "destructive" });
      return;
    }

    // Baixa automática de peças utilizadas
    const pecasValidas = pecasUtilizadas.filter(p => p.item_id && parseFloat(p.quantidade) > 0);
    for (const peca of pecasValidas) {
      const qtd = parseFloat(peca.quantidade);
      const item = estoqueItems.find(i => i.id === peca.item_id);
      if (!item) continue;
      await Promise.all([
        (supabase as any).from("movimentacoes_estoque").insert({
          item_id: peca.item_id,
          tipo: "saida",
          quantidade: qtd,
          motivo: `OS: ${solucao_aplicadaDialogOS.descricao_problema}`,
          ordem_servico_id: solucao_aplicadaDialogOS.id,
          criado_por: perfilNome,
        }),
        (supabase as any).from("estoque_manutencao")
          .update({ quantidade: Math.max(0, item.quantidade - qtd) })
          .eq("id", peca.item_id),
      ]);
    }

    const avulsasValidas = solucaoPecasAvulsas.map(d => d.trim()).filter(Boolean);
    for (const descricao of avulsasValidas) {
      await (supabase as any).from("pecas_avulsas_os").insert({
        os_id: solucao_aplicadaDialogOS.id,
        descricao,
        criado_por: perfilNome,
      });
    }

    const osIdSolucao = solucao_aplicadaDialogOS.id;
    const textoSolucao = solucao_aplicadaText.trim() || "Solução registrada";
    setSavingSolucao(false);
    toast({ title: "Solução registrada — aguardando aprovação do gestor" });
    setSolucaoDialogOS(null);
    setSolucaoText("");
    setPecasUtilizadas([]);
    setSolucaoPecasAvulsas([]);
    setSolucaoAnexos([]);
    await (supabase as any).from("os_andamentos").insert({
      os_id: osIdSolucao, tipo: "conclusao", texto: textoSolucao, criado_por: perfilNome,
    });
    await carregarAndamentos(osIdSolucao);
  }

  async function abrirEdicao(os: OS) {
    setEditForm({
      equipamento_id: os.equipamento_id ?? "",
      descricao_problema: os.descricao_problema,
      prioridade: os.prioridade,
      tecnico_nome: os.tecnico_nome ?? "",
      aberta_em: toDatetimeLocal(os.aberta_em),
      concluido_em: isoToDateSP(os.concluido_em),
      externa: os.externa ?? false,
      empresa_externa: os.empresa_externa ?? "",
      contato_externo: os.contato_externo ?? "",
      prazo_retorno: os.prazo_retorno ?? "",
    });
    const { data } = await (supabase as any)
      .from("equipamentos")
      .select("id, nome, tag, linha")
      .eq("status", "ativo")
      .order("nome", { ascending: true });
    setEditEquipamentos(data ?? []);
    setEditOS(os);
  }

  async function salvarEdicao() {
    if (!editOS) return;
    if (!editForm.descricao_problema.trim()) {
      toast({ title: "Descrição é obrigatória", variant: "destructive" }); return;
    }
    setSavingEdit(true);
    const updatePayload: Record<string, any> = {
      equipamento_id: editForm.equipamento_id || null,
      descricao_problema: editForm.descricao_problema.trim(),
      prioridade: editForm.prioridade,
      tecnico_nome: editForm.externa ? null : (editForm.tecnico_nome.trim() || null),
      externa: editForm.externa,
      empresa_externa: editForm.externa ? (editForm.empresa_externa.trim() || null) : null,
      contato_externo: editForm.externa ? (editForm.contato_externo.trim() || null) : null,
      prazo_retorno: editForm.externa ? (editForm.prazo_retorno || null) : null,
    };
    if (papel === "gestor" && editForm.aberta_em) {
      updatePayload.aberta_em = spLocalToISO(editForm.aberta_em);
    }
    if (papel === "gestor" && editOS.status === "concluida" && editForm.concluido_em) {
      const hoje = hojeEmSP();
      const aberturaSP = isoToDateSP(editOS.aberta_em);
      if (editForm.concluido_em > hoje) {
        toast({ title: "Data de conclusão não pode ser futura", variant: "destructive" });
        setSavingEdit(false);
        return;
      }
      if (aberturaSP && editForm.concluido_em < aberturaSP) {
        toast({ title: "Data de conclusão não pode ser anterior à abertura da OS", variant: "destructive" });
        setSavingEdit(false);
        return;
      }
      updatePayload.concluido_em = spDateToISO(editForm.concluido_em);
    }
    const { error } = await (supabase as any).from("ordens_servico").update(updatePayload).eq("id", editOS.id);
    setSavingEdit(false);
    if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
    toast({ title: "OS atualizada!" });
    setEditOS(null);
  }

  async function deletarOS(os: OS) {
    if (!window.confirm(`Excluir a OS "${os.descricao_problema}"? Esta ação não pode ser desfeita.`)) return;

    // 1. Busca movimentações de saída vinculadas a esta OS
    const { data: movs } = await (supabase as any)
      .from("movimentacoes_estoque")
      .select("id, item_id, quantidade, tipo")
      .eq("ordem_servico_id", os.id);

    // 2. Devolve ao estoque cada saída
    const saidas = (movs ?? []).filter((m: any) => m.tipo === "saida");
    for (const m of saidas) {
      const { data: estoqueData } = await (supabase as any)
        .from("estoque_manutencao")
        .select("quantidade")
        .eq("id", m.item_id)
        .single();
      if (estoqueData) {
        await (supabase as any)
          .from("estoque_manutencao")
          .update({ quantidade: estoqueData.quantidade + m.quantidade })
          .eq("id", m.item_id);
      }
    }

    // 3. Deleta todas as movimentações da OS
    if ((movs ?? []).length > 0) {
      await (supabase as any)
        .from("movimentacoes_estoque")
        .delete()
        .eq("ordem_servico_id", os.id);
    }

    // 4. Remove arquivos do Storage
    const osData = oss.find(o => o.id === os.id);
    const anexosPaths = (osData?.anexos ?? []).map(a => a.path);
    if (anexosPaths.length > 0) {
      await (supabase as any).storage.from('os-anexos').remove(anexosPaths);
    }

    // 5. Deleta a OS
    const { error } = await (supabase as any).from("ordens_servico").delete().eq("id", os.id);
    if (error) toast({ title: "Erro ao excluir OS", description: error.message, variant: "destructive" });
    else { toast({ title: "OS excluída e estoque restaurado" }); fetchOss(); }
  }

  async function recarregarMovsOS(osId: string) {
    const { data: movData, error } = await (supabase as any)
      .from("movimentacoes_estoque")
      .select("id, item_id, quantidade")
      .eq("ordem_servico_id", osId)
      .eq("tipo", "saida");

    if (error) {
      console.error("[recarregarMovsOS] erro:", error.message);
      setMovsPorOS(prev => ({ ...prev, [osId]: [] }));
      return;
    }

    if (!movData || movData.length === 0) {
      setMovsPorOS(prev => ({ ...prev, [osId]: [] }));
      return;
    }

    const itemIds = [...new Set(movData.map((m: any) => m.item_id))];
    const { data: estoqueData } = await (supabase as any)
      .from("estoque_manutencao")
      .select("id, nome, unidade")
      .in("id", itemIds);

    const itemMap: Record<string, { nome: string; unidade: string }> = {};
    (estoqueData ?? []).forEach((i: any) => { itemMap[i.id] = { nome: i.nome, unidade: i.unidade }; });

    const movs = movData.map((m: any) => ({
      id: m.id,
      item_id: m.item_id,
      quantidade: m.quantidade,
      nome: itemMap[m.item_id]?.nome ?? "—",
      unidade: itemMap[m.item_id]?.unidade ?? "",
    }));

    setMovsPorOS(prev => ({ ...prev, [osId]: movs }));
  }

  async function salvarQtdMov(mov: { id: string; item_id: string; quantidade: number }, osId: string) {
    const novaQtd = parseFloat(qtdEditadas[mov.id] ?? String(mov.quantidade));
    if (!novaQtd || novaQtd <= 0) {
      toast({ title: "Quantidade inválida", variant: "destructive" }); return;
    }
    setSavingMovIds(prev => ({ ...prev, [mov.id]: true }));

    const { data: estoqueData } = await (supabase as any)
      .from("estoque_manutencao").select("quantidade").eq("id", mov.item_id).single();

    if (!estoqueData) {
      setSavingMovIds(prev => ({ ...prev, [mov.id]: false }));
      toast({ title: "Item não encontrado no estoque", variant: "destructive" }); return;
    }

    // diferença: positiva = reduz estoque, negativa = devolve ao estoque
    const diferenca = novaQtd - mov.quantidade;
    const novaQtdEstoque = Math.max(0, estoqueData.quantidade - diferenca);

    const [movErr, estoqueErr] = await Promise.all([
      (supabase as any).from("movimentacoes_estoque").update({ quantidade: novaQtd }).eq("id", mov.id).then((r: any) => r.error),
      (supabase as any).from("estoque_manutencao").update({ quantidade: novaQtdEstoque }).eq("id", mov.item_id).then((r: any) => r.error),
    ]);

    setSavingMovIds(prev => ({ ...prev, [mov.id]: false }));
    if (movErr || estoqueErr) { toast({ title: "Erro ao salvar", variant: "destructive" }); return; }

    toast({ title: "Quantidade atualizada!" });
    setQtdEditadas(prev => { const n = { ...prev }; delete n[mov.id]; return n; });
    await recarregarMovsOS(osId);
  }

  async function removerMovimentacao(mov: { id: string; item_id: string; quantidade: number }, osId: string) {
    if (!window.confirm("Remover esta peça da OS?")) return;
    setSavingMovIds(prev => ({ ...prev, [mov.id]: true }));

    const { data: estoqueData } = await (supabase as any)
      .from("estoque_manutencao").select("quantidade").eq("id", mov.item_id).single();

    const qtdRestaurada = estoqueData ? estoqueData.quantidade + mov.quantidade : null;

    const ops: Promise<any>[] = [
      (supabase as any).from("movimentacoes_estoque").delete().eq("id", mov.id),
    ];
    if (qtdRestaurada !== null) {
      ops.push((supabase as any).from("estoque_manutencao").update({ quantidade: qtdRestaurada }).eq("id", mov.item_id));
    }
    await Promise.all(ops);

    setSavingMovIds(prev => ({ ...prev, [mov.id]: false }));
    toast({ title: "Peça removida" });
    await recarregarMovsOS(osId);
  }

  async function recarregarAvulsasOS(osId: string) {
    const { data } = await (supabase as any)
      .from("pecas_avulsas_os")
      .select("id, descricao")
      .eq("os_id", osId)
      .order("criado_em", { ascending: true });
    setAvulsasPorOS(prev => ({ ...prev, [osId]: data ?? [] }));
  }

  // Batch: carrega movimentações de N OS em 2 queries (uma para movs, uma para itens)
  async function recarregarMovsLote(osIds: string[]) {
    if (osIds.length === 0) return;
    const { data: movData } = await (supabase as any)
      .from("movimentacoes_estoque")
      .select("id, item_id, quantidade, ordem_servico_id")
      .in("ordem_servico_id", osIds)
      .eq("tipo", "saida");

    // Inicializa todos os IDs com array vazio para limpar entradas antigas
    const grouped: Record<string, { id: string; item_id: string; quantidade: number; nome: string; unidade: string }[]> = {};
    osIds.forEach(id => { grouped[id] = []; });

    if (movData && movData.length > 0) {
      const itemIds = [...new Set(movData.map((m: any) => m.item_id))];
      const { data: estoqueData } = await (supabase as any)
        .from("estoque_manutencao")
        .select("id, nome, unidade")
        .in("id", itemIds);
      const itemMap: Record<string, { nome: string; unidade: string }> = {};
      (estoqueData ?? []).forEach((i: any) => { itemMap[i.id] = { nome: i.nome, unidade: i.unidade }; });
      movData.forEach((m: any) => {
        if (!grouped[m.ordem_servico_id]) grouped[m.ordem_servico_id] = [];
        grouped[m.ordem_servico_id].push({
          id: m.id, item_id: m.item_id, quantidade: m.quantidade,
          nome: itemMap[m.item_id]?.nome ?? "—",
          unidade: itemMap[m.item_id]?.unidade ?? "",
        });
      });
    }
    setMovsPorOS(prev => ({ ...prev, ...grouped }));
  }

  // Batch: carrega peças avulsas de N OS em 1 query
  async function recarregarAvulsasLote(osIds: string[]) {
    if (osIds.length === 0) return;
    const { data } = await (supabase as any)
      .from("pecas_avulsas_os")
      .select("id, descricao, os_id")
      .in("os_id", osIds)
      .order("criado_em", { ascending: true });

    const grouped: Record<string, { id: string; descricao: string }[]> = {};
    osIds.forEach(id => { grouped[id] = []; });
    (data ?? []).forEach((av: any) => {
      if (!grouped[av.os_id]) grouped[av.os_id] = [];
      grouped[av.os_id].push({ id: av.id, descricao: av.descricao });
    });
    setAvulsasPorOS(prev => ({ ...prev, ...grouped }));
  }

  async function removerAvulsa(id: string, osId: string) {
    if (!window.confirm("Remover esta peça avulsa da OS?")) return;
    await (supabase as any).from("pecas_avulsas_os").delete().eq("id", id);
    toast({ title: "Peça avulsa removida" });
    await recarregarAvulsasOS(osId);
  }

  async function concluirOS(os: OS) {
    const hoje = hojeEmSP();
    if (!dataConclusao) {
      setErroConclusao("Informe a data de conclusão.");
      return;
    }
    if (dataConclusao > hoje) {
      setErroConclusao("A data de conclusão não pode ser futura.");
      return;
    }
    const aberturaSP = isoToDateSP(os.aberta_em);
    if (aberturaSP && dataConclusao < aberturaSP) {
      setErroConclusao(`A data de conclusão não pode ser anterior à abertura da OS (${aberturaSP}).`);
      return;
    }
    setErroConclusao("");
    setSavingConclusao(true);
    const { error } = await (supabase as any).from("ordens_servico").update({
      status: "concluida",
      concluido_em: spDateToISO(dataConclusao),
    }).eq("id", os.id);
    setSavingConclusao(false);
    if (error) toast({ title: "Erro ao concluir OS", description: error.message, variant: "destructive" });
    else { toast({ title: "OS concluída!" }); setConfirmarConclusaoOS(null); setDataConclusao(""); setErroConclusao(""); }
  }

  async function reprovarOS() {
    if (!reprovarDialogOS) return;
    const motivo = motivoReprovacao.trim();
    if (!motivo) {
      toast({ title: "Informe o motivo da reprovação", variant: "destructive" });
      return;
    }
    setSavingReprovacao(true);
    const { error } = await (supabase as any).from("ordens_servico").update({
      status: "em_andamento",
      motivo_reprovacao: motivo,
      reprovada_em: new Date().toISOString(),
    }).eq("id", reprovarDialogOS.id);
    setSavingReprovacao(false);
    if (error) {
      toast({ title: "Erro ao reprovar OS", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "OS reprovada — técnico será notificado ao retomar" });
      setReprovarDialogOS(null);
      setMotivoReprovacao("");
    }
  }

  async function togglePecaSolicitada(os: OS) {
    const novoValor = !os.peca_solicitada;
    setSavingPecaSolicitada((prev) => new Set(prev).add(os.id));
    const { error } = await (supabase as any).from("ordens_servico").update({
      peca_solicitada: novoValor,
      peca_solicitada_em: novoValor ? new Date().toISOString() : null,
    }).eq("id", os.id);
    setSavingPecaSolicitada((prev) => { const s = new Set(prev); s.delete(os.id); return s; });
    if (error) toast({ title: "Erro ao atualizar marcador", description: error.message, variant: "destructive" });
    else toast({ title: novoValor ? "Peça marcada como solicitada" : "Marcador removido" });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Abas Interna / Externa */}
      <div className="flex gap-1 border-b border-border">
        {(["todas", "interna", "externa"] as const).map((v) => {
          const label = v === "todas" ? "Todas" : v === "interna" ? "Interna" : "Externa";
          const isActive = externaFiltro === v;
          return (
            <button
              key={v}
              onClick={() => setExternaFiltro(v)}
              className={`px-5 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px ${
                isActive
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-foreground/30"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Wrench className="h-6 w-6 text-primary" />
          <div>
            <h2 className="text-xl font-bold">Painel de Manutenção</h2>
            <p className="text-sm text-muted-foreground">{ossPorOrigem.length} OS{ossPorOrigem.length !== 1 ? "s" : ""} no total</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {papel === "gestor" && (
            <Button variant="outline" size="sm" onClick={() => { setTecnicosModalOpen(true); fetchTodosTecnicos(); }} className="gap-1.5">
              <Users className="h-3.5 w-3.5" />
              Técnicos
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={fetchOss} className="gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Bloco de filtros unificado */}
      <div className="rounded-xl border bg-muted/30 dark:bg-muted/10 px-4 py-3 space-y-3">
        {/* Linha 1 — Status */}
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide shrink-0 w-12">Status</span>
          <div className="flex gap-1.5 flex-wrap">
            {STATUS_TABS.map(({ value, label }) => {
              const count = counts[value] ?? 0;
              const isActive = tabAtiva === value;
              const activeCls =
                value === "concluida"    ? "bg-blue-600 text-white border-blue-600" :
                value === "em_andamento" ? "bg-amber-500 text-white border-amber-500" :
                "bg-primary text-primary-foreground border-primary";
              return (
                <button
                  key={value}
                  onClick={() => setTabAtiva(value)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    isActive ? activeCls : "border-border bg-background text-muted-foreground hover:border-foreground/40"
                  }`}
                >
                  {label}
                  {count > 0 && <span className="ml-1.5 tabular-nums">{count}</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Linha 2 — Tipo + Origem + Período (se concluída) */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide shrink-0 w-12">Tipo</span>
          <div className="flex gap-1.5">
            {(["todas", "corretiva", "preventiva"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTipoFiltro(t)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  tipoFiltro === t
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border bg-background text-muted-foreground hover:border-foreground/40"
                }`}
              >
                {t === "todas" ? "Todas" : t === "corretiva" ? "Corretiva" : "Preventiva"}
              </button>
            ))}
          </div>

          {tabAtiva === "concluida" && (
            <>
              <div className="h-4 w-px bg-border mx-1 shrink-0" />
              <CalendarRange className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <div className="flex gap-1.5 flex-wrap">
                {ATALHOS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => aplicarAtalho(a.id)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      atalhoAtivo === a.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/40"
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 ml-auto flex-wrap">
                <input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => { setDataInicio(e.target.value); setAtalhoAtivo(null); }}
                  className="rounded-lg border border-input bg-background px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <span className="text-xs text-muted-foreground">até</span>
                <input
                  type="date"
                  value={dataFim}
                  onChange={(e) => { setDataFim(e.target.value); setAtalhoAtivo(null); }}
                  className="rounded-lg border border-input bg-background px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Lista de OS */}
      {ossFiltradas.length === 0 ? (
        <div className="rounded-lg border bg-card py-12 text-center text-muted-foreground">
          Nenhuma OS com status "{STATUS_TABS.find(t => t.value === tabAtiva)?.label}".
        </div>
      ) : (
        <div className="space-y-1.5">
          {ossFiltradas.map((os) => {
            const prio = PRIORIDADE_CONFIG[os.prioridade] ?? { label: os.prioridade, class: "bg-muted text-muted-foreground" };
            const st = STATUS_CONFIG[os.status] ?? { label: os.status, class: "bg-muted text-muted-foreground" };
            const equip = os.equipamentos;
            const hoje = new Date().toISOString().split("T")[0];
            const prazoVencido = os.externa && os.prazo_retorno && os.prazo_retorno < hoje && os.status !== "concluida";
            const isExpanded = expandedCards.has(os.id);
            const movs = movsPorOS[os.id];

            return (
              <div key={os.id} className="rounded-xl border border-border bg-card overflow-hidden shadow-sm">

                {/* ── HEADER (sempre visível, clicável) ── */}
                <div
                  className="flex items-center gap-3 px-4 py-3 cursor-pointer select-none hover:bg-muted/40 dark:hover:bg-muted/20 transition-colors"
                  onClick={() => toggleCard(os.id)}
                >
                  {/* Bolinha de status */}
                  <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${STATUS_DOT[os.status] ?? "bg-slate-400"}`} />

                  {/* Identidade — 2 linhas */}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm leading-tight">
                      {equip?.nome ?? "Equipamento removido"}
                      {equip?.tag && (
                        <span className="font-mono text-[11px] text-muted-foreground ml-1.5">· {equip.tag}</span>
                      )}
                      {equip?.linha != null && (
                        <span className="text-xs text-muted-foreground ml-1">· L{equip.linha}</span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">{os.descricao_problema}</p>
                  </div>

                  {/* Badges + chevron */}
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {os.externa && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900/40 dark:text-purple-300 dark:border-purple-700">
                        <Building2 className="h-2.5 w-2.5" />
                        {os.empresa_externa ?? "Ext."}
                      </span>
                    )}
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${(os.tipo ?? "corretiva") === "preventiva" ? "bg-green-100 text-green-700 border-green-200 dark:bg-green-900/40 dark:text-green-300 dark:border-green-700" : "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/40 dark:text-red-300 dark:border-red-700"}`}>
                      {(os.tipo ?? "corretiva") === "preventiva" ? "Preventiva" : "Corretiva"}
                    </span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${prio.class}`}>
                      {prio.label}
                    </span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${st.class}`}>
                      {st.label}
                    </span>
                    {os.status === "aguardando_peca" && os.peca_solicitada && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700">
                        <ShoppingCart className="h-2.5 w-2.5" />
                        Solicitada
                      </span>
                    )}
                    <ChevronDown className={`h-4 w-4 ml-0.5 text-muted-foreground transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
                  </div>
                </div>

                {/* ── BODY (só ao expandir) ── */}
                {isExpanded && (
                  <div className="px-3 pb-3 space-y-2.5 border-t border-dashed border-black/10 dark:border-white/10 pt-2.5">

                    {/* Descrição completa */}
                    <p className="text-sm text-foreground/80">{os.descricao_problema}</p>

                    {/* Manutenção externa */}
                    {os.externa && (
                      <div className={`rounded-md border px-3 py-2 text-sm flex items-start gap-2 ${prazoVencido ? "bg-red-50 border-red-300 dark:bg-red-950/30 dark:border-red-800" : "bg-purple-50 border-purple-200 dark:bg-purple-950/30 dark:border-purple-700"}`}>
                        <Building2 className={`h-4 w-4 shrink-0 mt-0.5 ${prazoVencido ? "text-red-500" : "text-purple-500"}`} />
                        <div className="space-y-0.5">
                          <p className={`font-semibold text-xs ${prazoVencido ? "text-red-700 dark:text-red-400" : "text-purple-700 dark:text-purple-300"}`}>
                            Manutenção Externa{os.empresa_externa ? `: ${os.empresa_externa}` : ""}
                          </p>
                          {os.contato_externo && <p className="text-xs text-muted-foreground">Contato: {os.contato_externo}</p>}
                          {os.prazo_retorno && (
                            <p className={`text-xs font-medium flex items-center gap-1 ${prazoVencido ? "text-red-700 dark:text-red-400" : "text-purple-700 dark:text-purple-300"}`}>
                              {prazoVencido && <AlertCircle className="h-3 w-3" />}
                              Prazo: {format(new Date(os.prazo_retorno + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
                              {prazoVencido && " — VENCIDO"}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Peça aguardada */}
                    {os.peca_aguardada && (
                      <div className="rounded-md bg-yellow-50 border border-yellow-200 dark:bg-yellow-950/30 dark:border-yellow-800 px-3 py-2 text-sm space-y-2">
                        <div className="flex items-start gap-2">
                          <Package className="h-4 w-4 text-yellow-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-semibold text-yellow-700 dark:text-yellow-400">Aguardando peça: </span>
                            <span className="text-yellow-800 dark:text-yellow-300">{os.peca_aguardada}</span>
                            {os.peca_previsao && (
                              <span className="ml-2 text-yellow-600 dark:text-yellow-400 text-xs">
                                · Previsão: {format(new Date(os.peca_previsao + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
                              </span>
                            )}
                          </div>
                        </div>
                        {/* Marcador de peça solicitada — só quando aguardando_peca */}
                        {os.status === "aguardando_peca" && (
                          os.peca_solicitada ? (
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700">
                                <ShoppingCart className="h-3 w-3" />
                                Peça solicitada{os.peca_solicitada_em ? ` em ${fmtDate(os.peca_solicitada_em)}` : ""}
                              </span>
                              {papel === "gestor" && (
                                <button
                                  onClick={() => togglePecaSolicitada(os)}
                                  disabled={savingPecaSolicitada.has(os.id)}
                                  className="text-xs text-muted-foreground hover:text-red-600 underline underline-offset-2 transition-colors disabled:opacity-50"
                                >
                                  {savingPecaSolicitada.has(os.id) ? <Loader2 className="h-3 w-3 animate-spin inline" /> : "Desmarcar"}
                                </button>
                              )}
                            </div>
                          ) : papel === "gestor" ? (
                            <button
                              onClick={() => togglePecaSolicitada(os)}
                              disabled={savingPecaSolicitada.has(os.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border border-blue-300 text-blue-700 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-900/40 transition-colors disabled:opacity-50"
                            >
                              {savingPecaSolicitada.has(os.id) ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShoppingCart className="h-3 w-3" />}
                              Marcar peça como solicitada
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">Peça ainda não solicitada ao setor de compras.</span>
                          )
                        )}
                      </div>
                    )}

                    {/* Solução */}
                    {os.solucao_aplicada && (
                      <div className={`rounded-md border px-3 py-2 text-sm ${os.status === "concluida" ? "bg-green-100/70 border-green-200 dark:bg-green-950/40 dark:border-green-800" : "bg-muted/50 border"}`}>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1 mb-0.5">
                          <CheckCircle2 className="h-3 w-3" /> Solução
                        </p>
                        <p className="text-sm">{os.solucao_aplicada}</p>
                      </div>
                    )}

                    {/* Anexos */}
                    {(os.anexos ?? []).length > 0 && (
                      <div className="rounded-md bg-muted/30 border px-3 py-2 space-y-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                          <Paperclip className="h-3 w-3" /> Anexos
                        </p>
                        {(os.anexos ?? []).map((anexo) => (
                          <div key={anexo.path} className="flex items-center gap-2 text-xs">
                            <span className="flex-1 truncate text-foreground/80">{anexo.nome}</span>
                            <span className="text-muted-foreground shrink-0 tabular-nums">{fmtBytes(anexo.tamanho)}</span>
                            <button
                              onClick={() => abrirAnexo(anexo.path)}
                              title="Abrir em nova aba"
                              className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </button>
                            {papel === "gestor" && (
                              <button
                                onClick={() => removerAnexoOS(os, anexo.path)}
                                disabled={removendoAnexo === anexo.path}
                                title="Remover anexo"
                                className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                              >
                                {removendoAnexo === anexo.path
                                  ? <Loader2 className="h-3 w-3 animate-spin" />
                                  : <Trash2 className="h-3 w-3" />}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Histórico de andamentos */}
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                        <ClipboardList className="h-3 w-3" /> Andamentos
                      </p>
                      {/* Legacy: campo único migrado */}
                      {os.observacoes_andamento && (
                        <div className="border-l-2 border-slate-200 dark:border-slate-700 pl-2.5 py-0.5">
                          <p className="text-[10px] text-muted-foreground mb-0.5">Registro anterior</p>
                          <p className="text-xs text-foreground/80 whitespace-pre-wrap">{os.observacoes_andamento}</p>
                        </div>
                      )}
                      {/* Feed de os_andamentos */}
                      {andamentosPorOS[os.id] === undefined ? (
                        <p className="text-xs text-muted-foreground italic">Carregando...</p>
                      ) : (
                        <>
                          {/* ── Linha do tempo de estados ── */}
                          {(() => {
                            const estadoEvents = (andamentosPorOS[os.id] ?? []).filter(a => a.tipo !== "anotacao");
                            if (estadoEvents.length === 0) return null;
                            return (
                              <div className="space-y-1 pb-0.5">
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">Linha do tempo</p>
                                <div className="space-y-1">
                                  {estadoEvents.map((ev, i) => {
                                    let duracao = "";
                                    if (ev.tipo === "peca_chegou") {
                                      const prevPeca = estadoEvents.slice(0, i).reverse().find(e => e.tipo === "aguardando_peca");
                                      if (prevPeca?.criado_em && ev.criado_em) {
                                        const dias = Math.round(
                                          (toUtc(ev.criado_em).getTime() - toUtc(prevPeca.criado_em).getTime()) / 86_400_000
                                        );
                                        const de = fmtDate(prevPeca.criado_em).slice(0, 5);
                                        const ate = fmtDate(ev.criado_em).slice(0, 5);
                                        duracao = ` · aguardou ${dias} dia${dias !== 1 ? "s" : ""} (${de} a ${ate})`;
                                      }
                                    }
                                    const label = (TIPO_LABEL[ev.tipo] ?? ev.tipo) + duracao;
                                    return (
                                      <div key={ev.id} className="border-l-2 border-slate-300 dark:border-slate-600 pl-2.5 py-0.5">
                                        <p className="text-xs text-foreground/80 font-medium">{label}</p>
                                        {ev.texto && (
                                          <p className="text-[10px] text-muted-foreground">{ev.texto}</p>
                                        )}
                                        <p className="text-[10px] text-muted-foreground/60">{fmtDate(ev.criado_em)}</p>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                          {/* ── Feed de anotações ── */}
                          {(() => {
                            const anotacoes = (andamentosPorOS[os.id] ?? []).filter(a => a.tipo === "anotacao");
                            if (anotacoes.length === 0 && !os.observacoes_andamento) return (
                              <p className="text-xs text-muted-foreground italic">Nenhum andamento registrado ainda.</p>
                            );
                            return (
                              <div className="space-y-1.5">
                                {anotacoes.map((a) => (
                                  <div key={a.id} className="border-l-2 border-blue-300 dark:border-blue-700 pl-2.5 py-0.5">
                                    <div className="flex items-center gap-2 mb-0.5">
                                      <span className="text-[10px] font-semibold text-foreground/70">{a.criado_por ?? "—"}</span>
                                      <span className="text-[10px] text-muted-foreground">{fmtDate(a.criado_em)}</span>
                                    </div>
                                    <p className="text-xs text-foreground/80 whitespace-pre-wrap">{a.texto}</p>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </>
                      )}
                      {/* Nova entrada — só tecnico/gestor, OS não concluída */}
                      {(papel === "tecnico" || papel === "gestor") && os.status !== "concluida" && (
                        <div className="flex gap-2 pt-0.5">
                          <textarea
                            value={novoAndamentoTexts[os.id] ?? ""}
                            onChange={(e) => setNovoAndamentoTexts((prev) => ({ ...prev, [os.id]: e.target.value }))}
                            rows={2}
                            placeholder="Adicionar atualização..."
                            className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                          />
                          <button
                            onClick={() => registrarAndamento(os.id)}
                            disabled={savingAndamentoId === os.id || !(novoAndamentoTexts[os.id] ?? "").trim()}
                            className="self-end px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap flex items-center gap-1"
                          >
                            {savingAndamentoId === os.id ? <Loader2 className="h-3 w-3 animate-spin" /> : "Registrar"}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Peças registradas — em_andamento (editável) */}
                    {os.status === "em_andamento" && (
                      (movsPorOS[os.id] !== undefined && movsPorOS[os.id].length > 0) ||
                      (avulsasPorOS[os.id] !== undefined && avulsasPorOS[os.id].length > 0)
                    ) && (
                      <div className="rounded-md bg-muted/30 border px-3 py-2 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                          <Package className="h-3 w-3" /> Peças registradas até agora
                        </p>
                        {(movsPorOS[os.id] ?? []).map(mov => {
                          const qtdAtual = qtdEditadas[mov.id] ?? String(mov.quantidade);
                          const salvando = savingMovIds[mov.id] ?? false;
                          return (
                            <div key={mov.id} className="flex items-center gap-2 text-sm">
                              <span className="flex-1 text-foreground/80 min-w-0 truncate">{mov.nome}</span>
                              <input type="number" min="0.01" step="0.01" value={qtdAtual}
                                onChange={(e) => setQtdEditadas(prev => ({ ...prev, [mov.id]: e.target.value }))}
                                className="w-20 rounded border border-input bg-background px-2 py-0.5 text-xs text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                              <span className="text-xs text-muted-foreground w-5 shrink-0">{mov.unidade}</span>
                              <button onClick={() => salvarQtdMov(mov, os.id)} disabled={salvando} title="Salvar"
                                className="px-2 py-0.5 rounded text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors disabled:opacity-50 shrink-0">
                                {salvando ? <Loader2 className="h-3 w-3 animate-spin" /> : "Salvar"}
                              </button>
                              <button onClick={() => removerMovimentacao(mov, os.id)} disabled={salvando} title="Remover peça"
                                className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50">
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                        {(avulsasPorOS[os.id] ?? []).map(av => {
                          const expanded = expandedAvulsas[av.id] ?? false;
                          return (
                            <div key={av.id} className="flex items-start gap-2 text-sm">
                              <span onClick={() => setExpandedAvulsas(prev => ({ ...prev, [av.id]: !prev[av.id] }))}
                                title={expanded ? undefined : av.descricao}
                                className={`flex-1 min-w-0 text-foreground/80 cursor-pointer hover:text-foreground transition-colors ${expanded ? "whitespace-pre-wrap break-words" : "truncate"}`}>
                                {av.descricao}
                              </span>
                              <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 border border-orange-200 shrink-0">avulsa</span>
                              <button onClick={() => removerAvulsa(av.id, os.id)} title="Remover peça avulsa"
                                className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors shrink-0">
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Peças utilizadas — aguardando_aprovacao / concluida */}
                    {(os.status === "aguardando_aprovacao" || os.status === "concluida") && (
                      <div className="rounded-md bg-muted/30 border px-3 py-2 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                          <Package className="h-3 w-3" /> Peças utilizadas
                        </p>
                        {movs === undefined ? (
                          <p className="text-xs text-muted-foreground">Carregando...</p>
                        ) : movs.length === 0 && (avulsasPorOS[os.id] ?? []).length === 0 ? (
                          <p className="text-xs text-muted-foreground">Nenhuma peça registrada</p>
                        ) : (
                          <>
                            {movs.map(mov => {
                              const qtdAtual = qtdEditadas[mov.id] ?? String(mov.quantidade);
                              const salvando = savingMovIds[mov.id] ?? false;
                              return (
                                <div key={mov.id} className="flex items-center gap-2 text-sm">
                                  <span className="flex-1 text-foreground/80 min-w-0 truncate">{mov.nome}</span>
                                  <input type="number" min="0.01" step="0.01" value={qtdAtual}
                                    onChange={(e) => setQtdEditadas(prev => ({ ...prev, [mov.id]: e.target.value }))}
                                    className="w-20 rounded border border-input bg-background px-2 py-0.5 text-xs text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-ring"
                                  />
                                  <span className="text-xs text-muted-foreground w-5 shrink-0">{mov.unidade}</span>
                                  <button onClick={() => salvarQtdMov(mov, os.id)} disabled={salvando} title="Salvar"
                                    className="px-2 py-0.5 rounded text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors disabled:opacity-50 shrink-0">
                                    {salvando ? <Loader2 className="h-3 w-3 animate-spin" /> : "Salvar"}
                                  </button>
                                  <button onClick={() => removerMovimentacao(mov, os.id)} disabled={salvando} title="Remover peça"
                                    className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50">
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              );
                            })}
                            {(avulsasPorOS[os.id] ?? []).map(av => {
                              const expanded = expandedAvulsas[av.id] ?? false;
                              return (
                                <div key={av.id} className="flex items-start gap-2 text-sm">
                                  <span onClick={() => setExpandedAvulsas(prev => ({ ...prev, [av.id]: !prev[av.id] }))}
                                    title={expanded ? undefined : av.descricao}
                                    className={`flex-1 min-w-0 text-foreground/80 cursor-pointer hover:text-foreground transition-colors ${expanded ? "whitespace-pre-wrap break-words" : "truncate"}`}>
                                    {av.descricao}
                                  </span>
                                  <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 border border-orange-200 shrink-0">avulsa</span>
                                  <button onClick={() => removerAvulsa(av.id, os.id)} title="Remover peça avulsa"
                                    className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors shrink-0">
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              );
                            })}
                          </>
                        )}
                      </div>
                    )}

                    {/* Banner de reprovação */}
                    {os.motivo_reprovacao && os.status === "em_andamento" && (
                      <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-400">
                        <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-red-500" />
                        <div>
                          <p className="font-semibold mb-0.5">Reprovada pelo gestor{os.reprovada_em ? ` em ${fmtDate(os.reprovada_em)}` : ""}:</p>
                          <p>{os.motivo_reprovacao}</p>
                        </div>
                      </div>
                    )}

                    {/* Metadados */}
                    <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Aberta {fmtDate(os.aberta_em)} por {os.aberta_por ?? "—"}
                      </span>
                      {os.tecnico_nome && (
                        <span>· Técnico: <span className="font-medium text-foreground">{os.tecnico_nome}</span></span>
                      )}
                      {os.concluido_em && (
                        <span>· Concluída {fmtDate(os.concluido_em)}</span>
                      )}
                    </div>

                    {/* Ações */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {(papel === "tecnico" || papel === "gestor") && os.status === "aberta" && (
                        <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs" onClick={() => setIniciarConfirmOS(os)}>
                          <Play className="h-3 w-3" /> Iniciar
                        </Button>
                      )}
                      {(papel === "tecnico" || papel === "gestor") && os.status === "em_andamento" && (
                        <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs text-yellow-700 border-yellow-300 hover:bg-yellow-50"
                          onClick={() => { setAguardarPecaOS(os); setPecaText(os.peca_aguardada ?? ""); setPrevisaoText(os.peca_previsao ?? ""); }}>
                          <Package className="h-3 w-3" /> Aguardar Peça
                        </Button>
                      )}
                      {(papel === "tecnico" || papel === "gestor") && os.status === "em_andamento" && (
                        <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs text-orange-700 border-orange-300 hover:bg-orange-50"
                          onClick={() => abrirAndamento(os)}>
                          <Package className="h-3 w-3" /> Registrar Peças
                        </Button>
                      )}
                      {(papel === "tecnico" || papel === "gestor") && os.status === "em_andamento" && (
                        <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs"
                          onClick={() => { abrirDialogSolucao(os); setSolucaoText(os.solucao_aplicada ?? ""); }}>
                          <CheckCircle2 className="h-3 w-3" /> Registrar Solução
                        </Button>
                      )}
                      {(papel === "tecnico" || papel === "gestor") && os.status === "aguardando_peca" && (
                        <Button size="sm" className="gap-1.5 h-7 text-xs bg-yellow-500 hover:bg-yellow-600 text-white"
                          onClick={() => pecaChegou(os)}
                          disabled={savingPecaChegou.has(os.id)}>
                          {savingPecaChegou.has(os.id) ? <Loader2 className="h-3 w-3 animate-spin" /> : <PackageCheck className="h-3 w-3" />} Peça Chegou
                        </Button>
                      )}
                      {papel === "gestor" && os.status === "aguardando_aprovacao" && (
                        <>
                          <Button size="sm" className="gap-1.5 h-7 text-xs bg-green-600 hover:bg-green-700 text-white"
                            onClick={() => { setConfirmarConclusaoOS(os); setDataConclusao(hojeEmSP()); setErroConclusao(""); }}>
                            <CheckCircle2 className="h-3 w-3" /> Aprovar e Concluir
                          </Button>
                          <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700"
                            onClick={() => { setReprovarDialogOS(os); setMotivoReprovacao(""); }}>
                            <XCircle className="h-3 w-3" /> Reprovar
                          </Button>
                        </>
                      )}
                      {papel === "gestor" && (
                        <div className="flex items-center gap-1 ml-auto">
                          <button onClick={() => abrirEdicao(os)} title="Editar"
                            className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button onClick={() => deletarOS(os)} title="Excluir"
                            className="p-1.5 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Dialog: Aguardar Peça */}
      <Dialog open={!!aguardarPecaOS} onOpenChange={(o) => { if (!o) setAguardarPecaOS(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Aguardar Peça</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {aguardarPecaOS && (
              <p className="text-sm text-muted-foreground">
                {aguardarPecaOS.equipamentos?.nome} — {aguardarPecaOS.descricao_problema}
              </p>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Qual peça está sendo aguardada? *</label>
              <Input
                value={pecaText}
                onChange={(e) => setPecaText(e.target.value)}
                placeholder="Ex: Rolamento 6205, Correia B-78..."
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Previsão de chegada</label>
              <Input
                type="date"
                value={previsaoText}
                onChange={(e) => setPrevisaoText(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAguardarPecaOS(null)}>Cancelar</Button>
            <Button
              onClick={salvarAguardarPeca}
              disabled={savingPeca}
              className="bg-yellow-500 hover:bg-yellow-600 text-white"
            >
              {savingPeca && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Registrar Solução */}
      <Dialog open={!!solucao_aplicadaDialogOS} onOpenChange={(o) => { if (!o) { setSolucaoDialogOS(null); setPecasUtilizadas([]); setSolucaoPecasAvulsas([]); setSolucaoAnexos([]); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registrar Solução</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {solucao_aplicadaDialogOS && (
              <p className="text-sm text-muted-foreground">
                {solucao_aplicadaDialogOS.equipamentos?.nome} — {solucao_aplicadaDialogOS.descricao_problema}
              </p>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Solução aplicada *</label>
              <textarea
                value={solucao_aplicadaText}
                onChange={(e) => setSolucaoText(e.target.value)}
                rows={3}
                placeholder="Descreva o que foi feito para resolver o problema..."
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              />
            </div>

            {/* Peças utilizadas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-muted-foreground" />
                  Peças / Materiais utilizados
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={adicionarPeca}
                    className="text-xs text-primary hover:underline flex items-center gap-1"
                  >
                    + Do estoque
                  </button>
                  <button
                    type="button"
                    onClick={() => setSolucaoPecasAvulsas(prev => [...prev, ""])}
                    className="text-xs text-orange-600 hover:underline flex items-center gap-1"
                  >
                    + Avulsa
                  </button>
                </div>
              </div>
              {estoqueItems.length === 0 && pecasUtilizadas.length === 0 && solucaoPecasAvulsas.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhum item no estoque de manutenção. Use "Avulsa" para registrar peças pontuais.</p>
              )}
              {pecasUtilizadas.map((peca, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={peca.item_id}
                    onChange={(e) => updatePeca(idx, e.target.value)}
                    className="flex-1 rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="">Selecione...</option>
                    {estoqueItems.map(i => (
                      <option key={i.id} value={i.id}>{i.nome} ({i.quantidade} {i.unidade})</option>
                    ))}
                  </select>
                  <Input
                    type="number" min="0.01" step="0.01"
                    value={peca.quantidade}
                    onChange={(e) => setPecasUtilizadas(prev => prev.map((p, i) => i === idx ? { ...p, quantidade: e.target.value } : p))}
                    className="w-20"
                    placeholder="Qtd"
                  />
                  {peca.unidade && <span className="text-xs text-muted-foreground shrink-0 w-6">{peca.unidade}</span>}
                  <button type="button" onClick={() => removerPeca(idx)} className="text-muted-foreground hover:text-destructive text-lg leading-none">×</button>
                </div>
              ))}
              {solucaoPecasAvulsas.map((desc, idx) => (
                <div key={`av-${idx}`} className="flex items-center gap-2">
                  <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 border border-orange-200 shrink-0">avulsa</span>
                  <Input
                    value={desc}
                    onChange={(e) => setSolucaoPecasAvulsas(prev => prev.map((d, i) => i === idx ? e.target.value : d))}
                    placeholder="Nome/descrição da peça..."
                    className="flex-1"
                  />
                  <button type="button" onClick={() => setSolucaoPecasAvulsas(prev => prev.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive text-lg leading-none">×</button>
                </div>
              ))}
            </div>

            {/* Anexos */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium flex items-center gap-1.5">
                  <Paperclip className="h-4 w-4 text-muted-foreground" />
                  Anexos
                </label>
                <button
                  type="button"
                  onClick={() => anexoInputRef.current?.click()}
                  className="text-xs text-primary hover:underline flex items-center gap-1"
                >
                  + Anexar arquivo
                </button>
                <input
                  ref={anexoInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,image/*"
                  className="hidden"
                  onChange={onAnexoInputChange}
                />
              </div>
              {solucaoAnexos.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum arquivo selecionado. Aceita PDF, Word, Excel e imagens (máx. 10 MB cada).</p>
              ) : (
                <div className="space-y-1">
                  {solucaoAnexos.map((f, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs">
                      <span className="flex-1 truncate text-foreground/80">{f.name}</span>
                      <span className="text-muted-foreground shrink-0 tabular-nums">{fmtBytes(f.size)}</span>
                      <button
                        type="button"
                        onClick={() => setSolucaoAnexos(prev => prev.filter((_, i) => i !== idx))}
                        className="text-muted-foreground hover:text-destructive text-lg leading-none shrink-0"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setSolucaoDialogOS(null); setPecasUtilizadas([]); setSolucaoPecasAvulsas([]); setSolucaoAnexos([]); }}>Cancelar</Button>
            <Button onClick={registrarSolucao} disabled={savingSolucao}>
              {savingSolucao && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enviar para Aprovação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Registrar Peças */}
      <Dialog open={!!andamentoOS} onOpenChange={(o) => { if (!o) { setAndamentoOS(null); setAndamentoPecas([]); setAndamentoPecasAvulsas([]); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registrar Peças</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {andamentoOS && (
              <p className="text-sm text-muted-foreground">
                {andamentoOS.equipamentos?.nome} — {andamentoOS.descricao_problema}
              </p>
            )}

            {/* Peças utilizadas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-muted-foreground" />
                  Peças / Materiais utilizados
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={adicionarAndamentoPeca}
                    className="text-xs text-primary hover:underline flex items-center gap-1"
                  >
                    + Do estoque
                  </button>
                  <button
                    type="button"
                    onClick={() => setAndamentoPecasAvulsas(prev => [...prev, ""])}
                    className="text-xs text-orange-600 hover:underline flex items-center gap-1"
                  >
                    + Avulsa
                  </button>
                </div>
              </div>
              {andamentoEstoque.length === 0 && andamentoPecas.length === 0 && andamentoPecasAvulsas.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhum item no estoque de manutenção. Use "Avulsa" para registrar peças pontuais.</p>
              )}
              {andamentoPecas.map((peca, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={peca.item_id}
                    onChange={(e) => updateAndamentoPeca(idx, e.target.value)}
                    className="flex-1 rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="">Selecione...</option>
                    {andamentoEstoque.map(i => (
                      <option key={i.id} value={i.id}>{i.nome} ({i.quantidade} {i.unidade})</option>
                    ))}
                  </select>
                  <Input
                    type="number" min="0.01" step="0.01"
                    value={peca.quantidade}
                    onChange={(e) => setAndamentoPecas(prev => prev.map((p, i) => i === idx ? { ...p, quantidade: e.target.value } : p))}
                    className="w-20"
                    placeholder="Qtd"
                  />
                  {peca.unidade && <span className="text-xs text-muted-foreground shrink-0 w-6">{peca.unidade}</span>}
                  <button type="button" onClick={() => removerAndamentoPeca(idx)} className="text-muted-foreground hover:text-destructive text-lg leading-none">×</button>
                </div>
              ))}
              {andamentoPecasAvulsas.map((desc, idx) => (
                <div key={`av-${idx}`} className="flex items-center gap-2">
                  <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 border border-orange-200 shrink-0">avulsa</span>
                  <Input
                    value={desc}
                    onChange={(e) => setAndamentoPecasAvulsas(prev => prev.map((d, i) => i === idx ? e.target.value : d))}
                    placeholder="Nome/descrição da peça..."
                    className="flex-1"
                  />
                  <button type="button" onClick={() => setAndamentoPecasAvulsas(prev => prev.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive text-lg leading-none">×</button>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAndamentoOS(null); setAndamentoPecas([]); setAndamentoPecasAvulsas([]); }}>Cancelar</Button>
            <Button onClick={salvarAndamento} disabled={savingAndamento} className="gap-2">
              {savingAndamento && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar Peças
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AlertDialog: Iniciar OS */}
      <AlertDialog open={!!iniciarConfirmOS} onOpenChange={(o) => { if (!o) { setIniciarConfirmOS(null); setTecnicoSelecionadoNome(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Iniciar atendimento</AlertDialogTitle>
            <AlertDialogDescription>
              Selecione o técnico que vai realizar o atendimento desta OS.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-3">
            <select
              value={tecnicoSelecionadoNome}
              onChange={(e) => setTecnicoSelecionadoNome(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Selecione o técnico...</option>
              {tecnicos.map(t => (
                <option key={t.id} value={t.nome}>{t.nome}</option>
              ))}
            </select>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setTecnicoSelecionadoNome("")}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                if (!tecnicoSelecionadoNome) {
                  e.preventDefault();
                  toast({ title: "Selecione um técnico para iniciar a OS", variant: "destructive" });
                  return;
                }
                iniciarConfirmOS && iniciarOS(iniciarConfirmOS, tecnicoSelecionadoNome);
              }}
              disabled={savingIniciarOS}
              className="gap-1.5"
            >
              {savingIniciarOS && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog: Editar OS */}
      <Dialog open={!!editOS} onOpenChange={(o) => { if (!o) setEditOS(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Editar OS</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Equipamento</label>
              <select
                value={editForm.equipamento_id}
                onChange={(e) => setEditForm(f => ({ ...f, equipamento_id: e.target.value }))}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">Selecione...</option>
                {editEquipamentos.map(eq => (
                  <option key={eq.id} value={eq.id}>
                    {eq.nome}{eq.tag ? ` — ${eq.tag}` : ""}{eq.linha != null ? ` (L${eq.linha})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Descrição do problema *</label>
              <textarea
                value={editForm.descricao_problema}
                onChange={(e) => setEditForm(f => ({ ...f, descricao_problema: e.target.value }))}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Prioridade</label>
              <select
                value={editForm.prioridade}
                onChange={(e) => setEditForm(f => ({ ...f, prioridade: e.target.value }))}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="baixa">Baixa</option>
                <option value="media">Média</option>
                <option value="alta">Alta</option>
                <option value="critica">Crítica</option>
              </select>
            </div>
            {/* Toggle externa */}
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setEditForm(f => ({ ...f, externa: !f.externa }))}
                className={`flex items-center gap-2.5 w-full rounded-md border px-3 py-2.5 text-sm font-medium transition-all ${
                  editForm.externa
                    ? "bg-purple-50 border-purple-300 text-purple-700"
                    : "bg-background border-input text-muted-foreground hover:border-foreground/30"
                }`}
              >
                <Building2 className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">Manutenção externa (terceiros)</span>
                <span className={`w-8 rounded-full relative inline-flex items-center transition-colors py-2 ${editForm.externa ? "bg-purple-500" : "bg-muted-foreground/30"}`}>
                  <span className={`absolute w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${editForm.externa ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                </span>
              </button>

              {editForm.externa ? (
                <div className="rounded-md border border-purple-200 bg-purple-50/50 p-3 space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-purple-800">Empresa</label>
                    <Input
                      value={editForm.empresa_externa}
                      onChange={(e) => setEditForm(f => ({ ...f, empresa_externa: e.target.value }))}
                      placeholder="Nome da empresa terceirizada"
                      className="border-purple-200 focus-visible:ring-purple-400"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-purple-800">Contato</label>
                    <Input
                      value={editForm.contato_externo}
                      onChange={(e) => setEditForm(f => ({ ...f, contato_externo: e.target.value }))}
                      placeholder="Nome ou telefone do contato"
                      className="border-purple-200 focus-visible:ring-purple-400"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-purple-800">Prazo previsto de retorno</label>
                    <input
                      type="date"
                      value={editForm.prazo_retorno}
                      onChange={(e) => setEditForm(f => ({ ...f, prazo_retorno: e.target.value }))}
                      className="w-full rounded-md border border-purple-200 bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Técnico responsável</label>
                  <select
                    value={editForm.tecnico_nome}
                    onChange={(e) => setEditForm(f => ({ ...f, tecnico_nome: e.target.value }))}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="">Nenhum</option>
                    {editForm.tecnico_nome && !tecnicos.some(t => t.nome === editForm.tecnico_nome) && (
                      <option value={editForm.tecnico_nome}>{editForm.tecnico_nome} (inativo)</option>
                    )}
                    {tecnicos.map(t => (
                      <option key={t.id} value={t.nome}>{t.nome}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            {papel === "gestor" && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Data/hora de abertura</label>
                <input
                  type="datetime-local"
                  value={editForm.aberta_em}
                  onChange={(e) => setEditForm(f => ({ ...f, aberta_em: e.target.value }))}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <p className="text-xs text-muted-foreground">Horário de Brasília (UTC-3)</p>
              </div>
            )}
            {papel === "gestor" && editOS?.status === "concluida" && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Data de conclusão</label>
                <input
                  type="date"
                  value={editForm.concluido_em}
                  max={hojeEmSP()}
                  onChange={(e) => setEditForm(f => ({ ...f, concluido_em: e.target.value }))}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <p className="text-xs text-muted-foreground">Data real de conclusão da manutenção.</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOS(null)}>Cancelar</Button>
            <Button onClick={salvarEdicao} disabled={savingEdit}>
              {savingEdit && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Reprovar OS */}
      <Dialog open={!!reprovarDialogOS} onOpenChange={(o) => { if (!o) { setReprovarDialogOS(null); setMotivoReprovacao(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <XCircle className="h-4 w-4" />
              Reprovar OS
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              A OS voltará para <span className="font-semibold text-foreground">Em Andamento</span> e o técnico verá o motivo ao retomá-la.
            </p>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Motivo da reprovação *</label>
              <textarea
                value={motivoReprovacao}
                onChange={(e) => setMotivoReprovacao(e.target.value)}
                placeholder="Descreva o que precisa ser corrigido..."
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setReprovarDialogOS(null); setMotivoReprovacao(""); }}>
              Cancelar
            </Button>
            <Button
              onClick={reprovarOS}
              disabled={savingReprovacao || !motivoReprovacao.trim()}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {savingReprovacao && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar Reprovação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Gerenciar Técnicos (gestor) */}
      <Dialog open={tecnicosModalOpen} onOpenChange={(o) => { if (!o) { setTecnicosModalOpen(false); setNovoTecnicoNome(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Técnicos da Oficina</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex gap-2">
              <Input
                value={novoTecnicoNome}
                onChange={(e) => setNovoTecnicoNome(e.target.value)}
                placeholder="Nome do novo técnico"
                onKeyDown={(e) => { if (e.key === "Enter") adicionarTecnico(); }}
              />
              <Button onClick={adicionarTecnico} disabled={savingNovoTecnico || !novoTecnicoNome.trim()}>
                {savingNovoTecnico ? <Loader2 className="h-4 w-4 animate-spin" /> : "Adicionar"}
              </Button>
            </div>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {todosOsTecnicos.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">Nenhum técnico cadastrado.</p>
              )}
              {todosOsTecnicos.map(t => (
                <div key={t.id} className="flex items-center justify-between px-3 py-2 rounded-md border bg-background">
                  <span className={`text-sm ${!t.ativo ? "text-muted-foreground line-through" : ""}`}>{t.nome}</span>
                  <button
                    onClick={() => toggleAtivoTecnico(t.id, t.ativo)}
                    disabled={togglingTecnicoId === t.id}
                    className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors disabled:opacity-50 ${
                      t.ativo
                        ? "bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 dark:bg-red-900/20 dark:border-red-700 dark:text-red-400"
                        : "bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 dark:bg-green-900/20 dark:border-green-700 dark:text-green-400"
                    }`}
                  >
                    {togglingTecnicoId === t.id
                      ? <Loader2 className="h-3 w-3 animate-spin inline" />
                      : t.ativo ? "Desativar" : "Reativar"}
                  </button>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setTecnicosModalOpen(false); setNovoTecnicoNome(""); }}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Concluir OS */}
      <Dialog open={!!confirmarConclusaoOS} onOpenChange={(o) => { if (!o) { setConfirmarConclusaoOS(null); setDataConclusao(""); setErroConclusao(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Aprovar e concluir OS</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Confirma que a solução foi verificada e a OS pode ser marcada como concluída?
            </p>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Data de conclusão</label>
              <input
                type="date"
                value={dataConclusao}
                max={hojeEmSP()}
                onChange={(e) => { setDataConclusao(e.target.value); setErroConclusao(""); }}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <p className="text-xs text-muted-foreground">
                Informe a data real de conclusão da manutenção (padrão: hoje).
              </p>
              {erroConclusao && (
                <p className="text-xs text-destructive flex items-center gap-1">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  {erroConclusao}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setConfirmarConclusaoOS(null); setDataConclusao(""); setErroConclusao(""); }}>
              Cancelar
            </Button>
            <Button
              disabled={savingConclusao}
              onClick={() => confirmarConclusaoOS && concluirOS(confirmarConclusaoOS)}
            >
              {savingConclusao && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar Conclusão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
