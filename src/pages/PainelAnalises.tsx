import { useState, useMemo, useCallback, useEffect, memo, createContext, useContext } from "react";
import { useAnalises, useParadasAnalises, useRegistrosDiariosAnalises } from "@/hooks/useOrdens";
import { parseHoras, cn } from "@/lib/utils";
import { OrdemCard, FIELDS as ORDEM_FIELDS } from '@/pages/ConsultaProducaoProduto';
import { supabase } from "@/integrations/supabase/client";
import { Loader2, TrendingUp, Gauge, Factory, BarChart2, CalendarRange, Clock, Search, X, XCircle as XCircleIcon, FileDown, ChevronDown } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  BarChart,
  Bar,
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  ReferenceLine,
} from "recharts";

// ── Theme palette (light/dark) ────────────────────────────────────────────────
function buildPalette(dark: boolean) {
  return {
    page:    dark ? "#111827" : "#faf9f7",
    card:    dark ? "#1f2937" : "#ffffff",
    cardAlt: dark ? "#374151" : "#e4ecf4",
    border:  dark ? "#374151" : "#a8b8c8",
    text:    dark ? "#f1f5f9" : "#0f172a",
    muted:   dark ? "#94a3b8" : "#64748b",
    cyan:    "#0891b2",
    grid:    dark ? "#374151" : "#c8d3de",
    emerald: "#059669",
    amber:   "#d97706",
    red:     "#dc2626",
  };
}

type Palette = ReturnType<typeof buildPalette>;
const PaletteCtx = createContext<Palette>(buildPalette(false));

// Placeholder — will be replaced by reactive value inside component
let D = buildPalette(false);

function makeCardStyle(d: ReturnType<typeof buildPalette>) {
  return {
    background: d.card,
    border: `1px solid ${d.border}`,
    borderRadius: "0.75rem",
    padding: "1rem",
  };
}

function makeTooltipStyle(d: ReturnType<typeof buildPalette>) {
  return {
    borderRadius: "0.5rem",
    border: `1px solid ${d.border}`,
    background: d.cardAlt,
    color: d.text,
    fontSize: 12,
    padding: "8px 12px",
  };
}

// Legacy aliases — overwritten in component render scope via closure
let cardStyle = makeCardStyle(D);
let tooltipStyle = makeTooltipStyle(D);

// ── Helpers ───────────────────────────────────────────────────────────────────

const CORES_LINHA = [
  "from-violet-500 to-violet-700",
  "from-sky-500 to-sky-700",
  "from-amber-500 to-amber-600",
  "from-rose-500 to-rose-700",
  "from-teal-500 to-teal-700",
];

type Atalho = "hoje" | "ontem" | "semana" | "mes" | "mes_anterior" | "ano" | null;

function toStr(d: Date) {
  return d.toISOString().split("T")[0];
}

function inicioSemana(d: Date) {
  const dow = d.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  const seg = new Date(d);
  seg.setDate(d.getDate() + diff);
  return seg;
}

function fmt(n: number, decimais = 1) {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: decimais });
}

function fmtHHMM(horas: number): string {
  const h = Math.floor(horas);
  const m = Math.round((horas - h) * 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

const FAIXAS = [
  { label: "0 – 36 kg",    min: 0,   max: 36  },
  { label: "36 – 70 kg",   min: 36,  max: 70  },
  { label: "70 – 200 kg",  min: 70,  max: 200 },
  { label: "> 200 kg",     min: 200, max: Infinity },
];

// Extrai a classe do nome do produto: texto antes do primeiro hífen
// Ex: "MBG-10-1869 AZUL-A" → "MBG", "PTA-01-2002 VERMELHO" → "PTA"
// Mapeamento explícito: "BORRA GERAL PRODUÇÃO" é classificada como CPT
const CLASSE_OVERRIDES: { match: RegExp; classe: string }[] = [
  { match: /^borra\s+geral\s+produ[çc][aã]o$/i, classe: "CPT" },
];
function getClasse(produto: string | null | undefined): string {
  if (!produto) return "Sem classe";
  const base = String(produto).split("-")[0].trim();
  const override = CLASSE_OVERRIDES.find(({ match }) => match.test(base));
  return override ? override.classe : base;
}

// ── Tooltips ──────────────────────────────────────────────────────────────────

const TooltipFaixa = memo(function TooltipFaixa({ active, payload }: any) {
  const D = useContext(PaletteCtx);
  const tooltipStyle = makeTooltipStyle(D);
  if (!active || !payload?.length) return null;
  const { faixa, media, ops } = payload[0].payload;
  return (
    <div style={tooltipStyle}>
      <p style={{ fontWeight: 700, margin: 0 }}>{faixa}</p>
      <p style={{ margin: "4px 0 0", color: D.cyan }}>
        {media > 0 ? media.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"} kg/h
      </p>
      <p style={{ margin: "2px 0 0", color: D.muted }}>{ops} OP{ops !== 1 ? "s" : ""}</p>
    </div>
  );
});

const TooltipFaixaKg = memo(function TooltipFaixaKg({ active, payload }: any) {
  const D = useContext(PaletteCtx);
  const tooltipStyle = makeTooltipStyle(D);
  if (!active || !payload?.length) return null;
  const { faixa, totalKg, ops } = payload[0].payload;
  return (
    <div style={tooltipStyle}>
      <p style={{ fontWeight: 700, margin: 0 }}>{faixa}</p>
      <p style={{ margin: "4px 0 0", color: D.emerald }}>
        {totalKg > 0 ? totalKg.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : "—"} kg
      </p>
      <p style={{ margin: "2px 0 0", color: D.muted }}>{ops} OP{ops !== 1 ? "s" : ""}</p>
    </div>
  );
});

const TooltipMensal = memo(function TooltipMensal({ active, payload, label }: any) {
  const D = useContext(PaletteCtx);
  const tooltipStyle = makeTooltipStyle(D);
  if (!active || !payload?.length) return null;
  return (
    <div style={tooltipStyle}>
      <p style={{ fontWeight: 700, margin: 0 }}>{label}</p>
      <p style={{ margin: "4px 0 0", color: D.cyan }}>
        {(payload[0].value as number).toLocaleString("pt-BR")} kg
      </p>
    </div>
  );
});

const TooltipProdutividade = memo(function TooltipProdutividade({ active, payload, label }: any) {
  const D = useContext(PaletteCtx);
  const tooltipStyle = makeTooltipStyle(D);
  if (!active || !payload?.length) return null;
  const val = payload[0].value;
  return (
    <div style={tooltipStyle}>
      <p style={{ fontWeight: 700, margin: 0 }}>{label}</p>
      <p style={{ margin: "4px 0 0", color: D.cyan }}>
        {val != null ? `${(val as number).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg/h` : "Sem dados"}
      </p>
    </div>
  );
});

// ── CardHorasLinha ────────────────────────────────────────────────────────────

type HorasLinha = {
  linha: number; diasAtivos: number; diasComOP: number;
  capacidadeBruta: number; capacidade: number; horasTrabalhadas: number;
  manutencao: number; sem_material: number; problema_processo: number; falta_energia: number;
  reuniao: number; outros: number;
  horasLimpeza: number; eficiencia: number;
};

const BREAKDOWN_DEFS = [
  { key: "horasTrabalhadas", emoji: "✅", label: "Trabalhadas",    color: "#10b981" },
  { key: "manutencao",       emoji: "🔧", label: "Manutenção",     color: "#f97316" },
  { key: "sem_material",     emoji: "📦", label: "Sem Material",   color: "#eab308" },
  { key: "problema_processo",emoji: "⚙️", label: "Prob. Processo", color: "#ef4444" },
  { key: "falta_energia",    emoji: "⚡", label: "Falta Energia",  color: "#b91c1c" },
  { key: "reuniao",          emoji: "👥", label: "Reunião",        color: "#8b5cf6" },
  { key: "outros",           emoji: "📋", label: "Outros",         color: "#6b7280" },
  { key: "horasLimpeza",     emoji: "🧹", label: "Limpeza",        color: "#3b82f6" },
] as const;

const CardHorasLinha = memo(function CardHorasLinha(h: HorasLinha) {
  const D = useContext(PaletteCtx);
  const cardStyle = makeCardStyle(D);
  const efCor = h.eficiencia >= 80 ? "#10b981" : h.eficiencia >= 60 ? "#f59e0b" : "#ef4444";
  return (
    <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div className={`inline-flex items-center justify-center h-8 w-8 rounded-lg bg-gradient-to-br ${CORES_LINHA[h.linha - 1]} text-white`}>
          <span className="text-xs font-bold">{h.linha}</span>
        </div>
        <span style={{ fontSize: 11, color: D.muted }}>{h.diasAtivos}d</span>
      </div>
      <p style={{ fontSize: 11, color: D.muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>
        Linha {h.linha}
      </p>
      <div style={{ background: D.cardAlt, borderRadius: "0.5rem", padding: "0.5rem 0.75rem", display: "flex", alignItems: "center", justifyContent: "space-between", border: `1px solid ${D.border}` }}>
        <span style={{ fontSize: 11, color: D.muted, fontWeight: 600 }}>🕐 Disponíveis</span>
        <span style={{ fontSize: 14, fontWeight: 800, fontFamily: "monospace", color: D.text }}>{fmtHHMM(h.capacidade)}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.375rem" }}>
        {BREAKDOWN_DEFS.map(({ key, emoji, label, color }) => {
          const val = h[key as keyof HorasLinha] as number;
          return (
            <div key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 11, color: D.muted }}>{emoji} {label}</span>
              <span style={{ fontSize: 11, fontWeight: 600, fontFamily: "monospace", color: val === 0 ? D.muted : color }}>
                {fmtHHMM(val)}
              </span>
            </div>
          );
        })}
      </div>
      <div style={{ borderTop: `1px solid ${D.border}`, paddingTop: "0.5rem", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 11, color: D.muted }}>Eficiência</span>
        <span style={{ fontSize: 14, fontWeight: 700, fontFamily: "monospace", color: efCor }}>{h.eficiencia.toFixed(1)}%</span>
      </div>
      <div style={{ height: 6, width: "100%", borderRadius: 9999, background: D.border, overflow: "hidden" }}>
        <div style={{ height: "100%", borderRadius: 9999, background: efCor, width: `${Math.min(100, h.eficiencia)}%` }} />
      </div>
    </div>
  );
});

// ── Atalhos ───────────────────────────────────────────────────────────────────

const atalhos: { id: Atalho; label: string }[] = [
  { id: "hoje",          label: "Hoje" },
  { id: "ontem",         label: "Ontem" },
  { id: "semana",        label: "Esta semana" },
  { id: "mes",           label: "Este mês" },
  { id: "mes_anterior",  label: "Mês anterior" },
  { id: "ano",           label: "Este ano" },
];

function calcAtalho(id: Atalho): { inicio: string; fim: string } {
  const hoje = new Date();
  switch (id) {
    case "hoje":
      return { inicio: toStr(hoje), fim: toStr(hoje) };
    case "ontem": {
      const ontem = new Date(hoje);
      ontem.setDate(hoje.getDate() - 1);
      return { inicio: toStr(ontem), fim: toStr(ontem) };
    }
    case "semana":
      return { inicio: toStr(inicioSemana(hoje)), fim: toStr(hoje) };
    case "mes":
      return { inicio: `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`, fim: toStr(hoje) };
    case "mes_anterior": {
      const primeiro = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
      const ultimo = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
      return { inicio: toStr(primeiro), fim: toStr(ultimo) };
    }
    case "ano":
      return { inicio: `${hoje.getFullYear()}-01-01`, fim: toStr(hoje) };
    default:
      return { inicio: toStr(hoje), fim: toStr(hoje) };
  }
}

// ── Section title helper ──────────────────────────────────────────────────────

const SectionTitle = memo(function SectionTitle({ icon: Icon, children }: { icon: any; children: React.ReactNode }) {
  const D = useContext(PaletteCtx);
  return (
    <h3 style={{ marginBottom: "1rem", fontSize: "0.9375rem", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.5rem", color: D.text }}>
      <Icon size={16} style={{ color: D.muted }} />
      {children}
    </h3>
  );
});

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PainelAnalises() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    obs.observe(document.documentElement, { attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  D = buildPalette(dark);
  cardStyle = makeCardStyle(D);
  tooltipStyle = makeTooltipStyle(D);

  const { hoje, primeiroDiaMes, hojeStr, inicioAnual } = useMemo(() => {
    const d = new Date();
    return {
      hoje: d,
      hojeStr: toStr(d),
      primeiroDiaMes: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`,
      inicioAnual: toStr(new Date(d.getFullYear(), d.getMonth() - 11, 1)),
    };
  }, []);

  const [dataInicio, setDataInicio] = useState(primeiroDiaMes);
  const [dataFim, setDataFim] = useState(hojeStr);
  const [atalhoAtivo, setAtalhoAtivo] = useState<Atalho>("mes");
  const [linhaFiltro, setLinhaFiltro] = useState<number>(0);
  const [classeFiltro, setClasseFiltro] = useState<string>("todas");
  const [materialFiltro, setMaterialFiltro] = useState("");
  const [materialInput, setMaterialInput] = useState("");
  const [sugestoes, setSugestoes] = useState<{ produto: string; formula_id: string | null }[]>([]);
  const [dropdownAberto, setDropdownAberto] = useState(false);

  useEffect(() => {
    if (!materialInput || materialFiltro) { setSugestoes([]); setDropdownAberto(false); return; }
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from("ordens")
        .select("produto, formula_id")
        .ilike("produto", `%${materialInput}%`)
        .eq("status", "concluido")
        .limit(20);
      if (data) {
        const seen = new Set<string>();
        const unique = data.filter((r: any) => {
          if (seen.has(r.produto)) return false;
          seen.add(r.produto);
          return true;
        }).map((r: any) => ({ produto: r.produto, formula_id: r.formula_id ?? null }));
        setSugestoes(unique);
        setDropdownAberto(unique.length > 0);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [materialInput, materialFiltro]);

  const [comparacaoAnualAberta, setComparacaoAnualAberta] = useState(false);

  const { ordens: ordensRaw, loading } = useAnalises(dataInicio, dataFim);
  const { paradas: paradasRaw } = useParadasAnalises(dataInicio, dataFim);
  const { registros: registrosDiariosRaw } = useRegistrosDiariosAnalises(dataInicio, dataFim);

  // Dados anuais: useAnalises carrega sempre (necessário para filtro por material/classe)
  // registros_diarios e paradas anuais são pesados — carregam apenas ao abrir a seção
  const { ordens: ordensAnuaisRaw } = useAnalises(inicioAnual, hojeStr);
  const { registros: registrosDiariosAnuaisRaw, loading: loadingAnualRegs } = useRegistrosDiariosAnalises(
    comparacaoAnualAberta ? inicioAnual : null,
    comparacaoAnualAberta ? hojeStr : null,
  );
  const { paradas: paradasAnuaisRaw } = useParadasAnalises(
    comparacaoAnualAberta ? inicioAnual : null,
    comparacaoAnualAberta ? hojeStr : null,
  );

  // Subconjunto para cálculo de kg/h: apenas registros não-reprovados.
  // Registros com reprovado=true, contou_volume=true (retrabalho) contam no volume
  // mas NÃO no kg/h — o tempo deles vira parada de problema_processo.
  const registrosDiariosKgH = useMemo(
    () => registrosDiariosRaw.filter((r: any) => !r.reprovado),
    [registrosDiariosRaw],
  );
  const registrosDiariosAnuaisKgH = useMemo(
    () => registrosDiariosAnuaisRaw.filter((r: any) => !r.reprovado),
    [registrosDiariosAnuaisRaw],
  );

  const matchesMaterial = useCallback((o: any) => {
    if (!materialFiltro) return true;
    const q = materialFiltro.toLowerCase();
    return (
      (o.produto ?? "").toLowerCase().includes(q) ||
      String(o.formula_id ?? "").toLowerCase().includes(q)
    );
  }, [materialFiltro]);

  const ordens = useMemo(
    () => ordensRaw.filter((o) => (linhaFiltro === 0 || Number(o.linha) === linhaFiltro) && matchesMaterial(o) && (classeFiltro === "todas" || getClasse(o.produto) === classeFiltro)),
    [ordensRaw, linhaFiltro, materialFiltro, classeFiltro],
  );
  const ordensAnuais = useMemo(
    () => ordensAnuaisRaw.filter((o) => (linhaFiltro === 0 || Number(o.linha) === linhaFiltro) && matchesMaterial(o) && (classeFiltro === "todas" || getClasse(o.produto) === classeFiltro)),
    [ordensAnuaisRaw, linhaFiltro, materialFiltro, classeFiltro],
  );

  const ordensAnuaisIds = useMemo(() => new Set(ordensAnuais.map((o) => o.id)), [ordensAnuais]);

  const [opsListaAberta, setOpsListaAberta] = useState(false);
  const [opsDetalhadas, setOpsDetalhadas] = useState<any[]>([]);
  const [loadingOpsLista, setLoadingOpsLista] = useState(false);
  const idsPeriodo = useMemo(() => ordens.map((o: any) => o.id), [ordens]);

  useEffect(() => {
    if (!opsListaAberta || idsPeriodo.length === 0) { setOpsDetalhadas([]); return; }
    setLoadingOpsLista(true);
    (supabase as any)
      .from('ordens')
      .select(ORDEM_FIELDS)
      .in('id', idsPeriodo)
      .order('criado_em', { ascending: false })
      .then(({ data }: any) => { setOpsDetalhadas(data ?? []); setLoadingOpsLista(false); });
  }, [opsListaAberta, idsPeriodo]);

  // Version without class filter — used for "Por Classe" comparison section
  const ordensAnuaisNoClasse = useMemo(
    () => ordensAnuaisRaw.filter((o) => (linhaFiltro === 0 || Number(o.linha) === linhaFiltro) && matchesMaterial(o)),
    [ordensAnuaisRaw, linhaFiltro, materialFiltro],
  );
  const ordensAnuaisIdsNoClasse = useMemo(() => new Set(ordensAnuaisNoClasse.map((o: any) => o.id)), [ordensAnuaisNoClasse]);

  // Classes distintas do período selecionado (sem filtro de classe, sem "Sem classe")
  const classesDisponiveis = useMemo(() => {
    const set = new Set<string>();
    ordensRaw
      .filter((o: any) => (linhaFiltro === 0 || Number(o.linha) === linhaFiltro) && matchesMaterial(o))
      .forEach((o: any) => {
        const c = getClasse(o.produto);
        if (c !== "Sem classe") set.add(c);
      });
    return [...set].sort();
  }, [ordensRaw, linhaFiltro, materialFiltro]);

  const paradasIdx = useMemo(() => {
    const idx = new Map<string, any[]>();
    paradasRaw.forEach((p: any) => {
      const key = `${p.linha}-${p.data}`;
      if (!idx.has(key)) idx.set(key, []);
      idx.get(key)!.push(p);
    });
    return idx;
  }, [paradasRaw]);

  const { horasMap, diasLinhaMap } = useMemo(() => {
    const hMap: Record<string, number> = {};
    const dMap: Record<number, Set<string>> = {};
    const toH = (s: string | null) => { if (!s) return 0; const [h, m] = s.split(":").map(Number); return (h || 0) + (m || 0) / 60; };
    // horasMap: apenas registros não-reprovados (retrabalho vira parada, não conta em horas de produção)
    registrosDiariosKgH.forEach((r: any) => {
      const linhaNum = Number(r.ordens?.linha);
      const h = parseHoras(r.hora_inicio, r.hora_fim);
      if (h !== null) {
        const paradasDoDia = (paradasIdx.get(`${linhaNum}-${r.data}`) ?? []);
        const paradasSobrepostas = paradasDoDia.filter((p: any) =>
          p.ordem_id
            ? p.ordem_id === r.ordem_id
            : (toH(p.hora_inicio) < toH(r.hora_fim) && toH(p.hora_fim) > toH(r.hora_inicio))
        );
        const horasParadas = paradasSobrepostas.reduce((acc: number, p: any) => acc + Math.min(toH(p.hora_fim), toH(r.hora_fim)) - Math.max(toH(p.hora_inicio), toH(r.hora_inicio)), 0);
        hMap[r.ordem_id] = (hMap[r.ordem_id] || 0) + Math.max(0, h - horasParadas);
      }
    });
    // diasLinhaMap: todos os registros (inclusive retrabalho — foram dias ativos na linha)
    registrosDiariosRaw.forEach((r: any) => {
      const linhaNum = Number(r.ordens?.linha);
      if (linhaNum) {
        if (!dMap[linhaNum]) dMap[linhaNum] = new Set();
        dMap[linhaNum].add(r.data);
      }
    });

    return { horasMap: hMap, diasLinhaMap: dMap };
  }, [registrosDiariosRaw, registrosDiariosKgH, paradasIdx]);

  const paradas = useMemo(
    () => linhaFiltro === 0 ? paradasRaw : paradasRaw.filter((p) => Number(p.linha) === linhaFiltro),
    [paradasRaw, linhaFiltro],
  );

  function aplicarAtalho(id: Atalho) {
    const { inicio, fim } = calcAtalho(id);
    setDataInicio(inicio);
    setDataFim(fim);
    setAtalhoAtivo(id);
  }

  function handleManualInicio(v: string) { setDataInicio(v); setAtalhoAtivo(null); }
  function handleManualFim(v: string)    { setDataFim(v);    setAtalhoAtivo(null); }

  const descPeriodo = useMemo(() => {
    if (dataInicio === dataFim)
      return format(new Date(dataInicio + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR });
    return `${format(new Date(dataInicio + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })} – ${format(new Date(dataFim + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}`;
  }, [dataInicio, dataFim]);

  const paradasAnuaisIdx = useMemo(() => {
    const idx = new Map<string, any[]>();
    paradasAnuaisRaw.forEach((p: any) => {
      const key = `${p.linha}-${p.data}`;
      if (!idx.has(key)) idx.set(key, []);
      idx.get(key)!.push(p);
    });
    return idx;
  }, [paradasAnuaisRaw]);

  const horasMapAnual = useMemo(() => {
    const hMap: Record<string, number> = {};
    const toH = (s: string | null) => { if (!s) return 0; const [h, m] = s.split(":").map(Number); return (h || 0) + (m || 0) / 60; };
    // Apenas registros não-reprovados — retrabalho não entra no kg/h anual
    registrosDiariosAnuaisKgH.forEach((r: any) => {
      const h = parseHoras(r.hora_inicio, r.hora_fim);
      if (h !== null) {
        const linhaNum = Number(r.ordens?.linha);
        const horasParadas = (paradasAnuaisIdx.get(`${linhaNum}-${r.data}`) ?? [])
          .filter((p: any) => toH(p.hora_inicio) < toH(r.hora_fim) && toH(p.hora_fim) > toH(r.hora_inicio))
          .reduce((acc: number, p: any) => acc + Math.min(toH(p.hora_fim), toH(r.hora_fim)) - Math.max(toH(p.hora_inicio), toH(r.hora_inicio)), 0);
        hMap[r.ordem_id] = (hMap[r.ordem_id] || 0) + Math.max(0, h - horasParadas);
      }
    });
    return hMap;
  }, [registrosDiariosAnuaisKgH, paradasAnuaisIdx]);

  const { dadosMensais, dadosProdutividadeMensal } = useMemo(() => {
    const meses = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - 11 + i, 1);
      return {
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: format(d, "MMM/yy", { locale: ptBR }),
      };
    });
    const regsAnuaisFiltrados = registrosDiariosAnuaisRaw.filter((r: any) => {
      if (linhaFiltro !== 0 && Number(r.ordens?.linha) !== linhaFiltro) return false;
      if ((materialFiltro || classeFiltro !== "todas") && !ordensAnuaisIds.has(r.ordem_id)) return false;
      return true;
    });

    // Somar kg pela data de cada registro — cada linha conta no mês da sua própria data.
    // A query já filtrou (reprovado=false OR contou_volume=true), então todo registro aqui é válido.
    const mapaKg: Record<string, number> = {};
    const mapaProd: Record<string, { kg: number; h: number }> = {};
    regsAnuaisFiltrados.forEach((r: any) => {
      const chave = String(r.data).slice(0, 7);
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      const kgDia = items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
      mapaKg[chave] = (mapaKg[chave] || 0) + kgDia;
      // Retrabalho (reprovado+contou_volume) conta no volume mensal mas não na produtividade
      if (!r.reprovado) {
        const h = parseHoras(r.hora_inicio, r.hora_fim);
        if (h !== null) {
          if (!mapaProd[chave]) mapaProd[chave] = { kg: 0, h: 0 };
          mapaProd[chave].kg += kgDia;
          mapaProd[chave].h += h;
        }
      }
    });

    const dadosMensais = meses.map(({ key, label }) => ({ mes: label, kg: Math.round(mapaKg[key] || 0) }));
    const dadosProdutividadeMensal = meses.map(({ key, label }) => {
      const m = mapaProd[key];
      const kgH = m && m.h > 0 ? parseFloat((m.kg / m.h).toFixed(1)) : null;
      return { mes: label, kgH };
    });
    return { dadosMensais, dadosProdutividadeMensal };
  }, [registrosDiariosAnuaisRaw, linhaFiltro, materialFiltro, classeFiltro, ordensAnuaisIds]);

  const { producaoTotal, mediaKgHora, porLinha, dadosFaixas, topProdutos, topRepetidas, horasPorLinha } = useMemo(() => {
    // Tipo B: OPs com registros só de horários (kg=0) e quantidade_real preenchida
    const kgPorOrdem: Record<string, number> = {};
    registrosDiariosRaw.forEach((r: any) => {
      if (linhaFiltro !== 0 && Number(r.ordens?.linha) !== linhaFiltro) return;
      if ((materialFiltro || classeFiltro !== "todas") && !ordensAnuaisIds.has(r.ordem_id)) return;
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      const kg = items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
      kgPorOrdem[r.ordem_id] = (kgPorOrdem[r.ordem_id] || 0) + kg;
    });
    // Para OPs onde kg dos itens = 0, usar quantidade_real se disponível
    registrosDiariosRaw.forEach((r: any) => {
      if (linhaFiltro !== 0 && Number(r.ordens?.linha) !== linhaFiltro) return;
      if ((materialFiltro || classeFiltro !== "todas") && !ordensAnuaisIds.has(r.ordem_id)) return;
      if ((kgPorOrdem[r.ordem_id] ?? 0) > 0) return; // já tem kg dos itens — não sobrescrever
      const qr = Number(r.ordens?.quantidade_real);
      if (qr > 0) kgPorOrdem[r.ordem_id] = qr;
    });

    // OPs concluídas direto (pré-programação) não têm registros_diarios,
    // então não entram pelos loops acima. Contam pela quantidade_real
    // apenas quando foram marcadas para contagem (quantidade_real > 0).
    // 'ordens' já está filtrado por linha/material/classe.
    ordens.forEach((o: any) => {
      if (!o.conclusao_direta) return;
      if ((kgPorOrdem[o.id] ?? 0) > 0) return; // já contada por registro
      const qr = Number(o.quantidade_real);
      if (qr > 0) kgPorOrdem[o.id] = qr;
    });

    const producaoTotal = Object.values(kgPorOrdem).reduce((s, v) => s + v, 0);

    // kg/hora e contagem de OPs baseados nos registros diários (inclui OPs em aberto)
    const uniqueIdsGeral = new Set<string>(Object.keys(kgPorOrdem));
    const linhaOrdemMap: Record<string, number> = {};
    registrosDiariosRaw.forEach((r: any) => { if (r.ordem_id) linhaOrdemMap[r.ordem_id] = Number(r.ordens?.linha); });

    let totalKgComHora = 0, totalHoras = 0;
    uniqueIdsGeral.forEach((id) => {
      const h = horasMap[id] ?? null;
      if (h !== null && linhaOrdemMap[id] !== 5) { totalKgComHora += kgPorOrdem[id] || 0; totalHoras += h; }
    });
    const mediaKgHora = totalHoras > 0 ? totalKgComHora / totalHoras : 0;

    // Pre-agrupar por linha — evita 10 varreduras completas (5 porLinha + 5 horasPorLinha)
    const regsPorLinha = new Map<number, any[]>();
    registrosDiariosRaw.forEach((r: any) => {
      const l = Number(r.ordens?.linha);
      if (!l) return;
      if (!regsPorLinha.has(l)) regsPorLinha.set(l, []);
      regsPorLinha.get(l)!.push(r);
    });

    const porLinha = [1, 2, 3, 4, 5].map((linha) => {
      const regsLinha = (regsPorLinha.get(linha) ?? []).filter((r: any) =>
        (!(materialFiltro || classeFiltro !== "todas") || ordensAnuaisIds.has(r.ordem_id))
      );
      const uniqueIds = new Set<string>(regsLinha.map((r: any) => r.ordem_id));
      const totalKg = [...uniqueIds].reduce((s, id) => s + (kgPorOrdem[id] || 0), 0);
      let kgH = 0, hH = 0;
      uniqueIds.forEach((id) => {
        const h = horasMap[id] ?? null;
        if (h !== null) { kgH += kgPorOrdem[id] || 0; hH += h; }
      });
      return { linha, totalKg, media: hH > 0 ? kgH / hH : 0, ops: uniqueIds.size };
    });

    // Monta mapa de quantidade por ordem a partir dos registros diários (mesma fonte do KPI)
    const quantidadeOrdem = new Map<string, number>();
    registrosDiariosRaw.forEach((r: any) => {
      if (!quantidadeOrdem.has(r.ordem_id)) {
        const q = r.ordens?.quantidade || 0;
        quantidadeOrdem.set(r.ordem_id, q);
      }
    });

    const dadosFaixas = FAIXAS.map(({ label, min, max }) => {
      const ids = [...quantidadeOrdem.entries()]
        .filter(([id, q]) => (id in kgPorOrdem) && q >= min && (max === Infinity ? true : q < max))
        .map(([id]) => id);
      let kgH = 0, hH = 0;
      ids.forEach((id) => {
        const h = horasMap[id] ?? null;
        if (h !== null) { kgH += kgPorOrdem[id] || 0; hH += h; }
      });
      const totalKg = ids.reduce((s, id) => s + (kgPorOrdem[id] || 0), 0);
      return { faixa: label, media: hH > 0 ? kgH / hH : 0, ops: ids.length, totalKg };
    });

    const ordemInfoMap = new Map<string, { formula_id: any; produto: string }>();
    registrosDiariosRaw.forEach((r: any) => {
      if (!ordemInfoMap.has(r.ordem_id))
        ordemInfoMap.set(r.ordem_id, { formula_id: r.ordens?.formula_id, produto: r.ordens?.produto || "Desconhecido" });
    });
    const mapaP: Record<string, { produto: string; ops: number; kg: number }> = {};
    for (const [ordemId, kg] of Object.entries(kgPorOrdem)) {
      const info = ordemInfoMap.get(ordemId);
      if (!info) continue;
      const chave = info.formula_id ? String(info.formula_id) : `sem_formula_${info.produto}`;
      if (!mapaP[chave]) mapaP[chave] = { produto: info.produto, ops: 0, kg: 0 };
      mapaP[chave].ops += 1;
      mapaP[chave].kg += kg;
    }
    const linhasAgrupadas = Object.entries(mapaP).map(([formulaId, v]) => ({
      formulaId, produto: v.produto, ops: v.ops, kg: v.kg,
    }));
    const topProdutos  = [...linhasAgrupadas].sort((a, b) => b.kg  - a.kg ).slice(0, 25);
    const topRepetidas = [...linhasAgrupadas].sort((a, b) => b.ops - a.ops).slice(0, 20);

    const TURNO_H = 9;
    const MOTIVOS_PARADA = ["manutencao", "sem_material", "problema_processo", "falta_energia", "reuniao", "outros"] as const;
    // Paradas que reduzem a capacidade disponível (planejadas/externas)
    const MOTIVOS_FORA_DISPONIBILIDADE = new Set(["reuniao", "falta_energia"]);
    const horasPorLinha = [1, 2, 3, 4, 5].map((linha) => {
      const diasComOP = diasLinhaMap[linha]?.size ?? 0;
      const toH = (t: string | null) => { if (!t) return 0; const [h, m] = t.split(":").map(Number); return (h || 0) + (m || 0) / 60; };
      const horasTrabalhadas = (regsPorLinha.get(linha) ?? [])
        .filter((r: any) => !(materialFiltro || classeFiltro !== "todas") || ordensAnuaisIds.has(r.ordem_id))
        .reduce((s: number, r: any) => {
          const h = parseHoras(r.hora_inicio, r.hora_fim);
          if (h === null) return s;
          const hp = (paradasIdx.get(`${linha}-${r.data}`) ?? [])
            .filter((p: any) =>
              p.ordem_id
                ? p.ordem_id === r.ordem_id
                : (toH(p.hora_inicio) < toH(r.hora_fim) && toH(p.hora_fim) > toH(r.hora_inicio))
            )
            .reduce((acc: number, p: any) => acc + Math.min(toH(p.hora_fim), toH(r.hora_fim)) - Math.max(toH(p.hora_inicio), toH(r.hora_inicio)), 0);
          return s + Math.max(0, h - hp);
        }, 0);
      const paradasLinha = paradas.filter((p) => Number(p.linha) === linha);
      // Dias com parada registrada (mesmo sem OP)
      const diasComParada = new Set(paradasLinha.map((p) => p.data));
      // Dias ativos = união de dias com OP e dias com parada
      const diasAtivoSet = new Set([...(diasLinhaMap[linha] ?? new Set()), ...diasComParada]);
      const diasAtivos = diasAtivoSet.size;
      const porMotivo = Object.fromEntries(
        MOTIVOS_PARADA.map((m) => [
          m,
          paradasLinha.filter((p) => p.motivo === m).reduce((s, p) => s + (parseHoras(p.hora_inicio, p.hora_fim) ?? 0), 0),
        ])
      ) as Record<typeof MOTIVOS_PARADA[number], number>;
      const totalParadasRegistradas = MOTIVOS_PARADA.reduce((s, m) => s + porMotivo[m], 0);
      // Capacidade bruta = dias ativos × 9h
      const capacidadeBruta = diasAtivos * TURNO_H;
      // Capacidade disponível = bruta − paradas planejadas (reunião + falta de energia)
      const horasForaDisponibilidade = MOTIVOS_PARADA
        .filter((m) => MOTIVOS_FORA_DISPONIBILIDADE.has(m))
        .reduce((s, m) => s + porMotivo[m], 0);
      const capacidade = Math.max(0, capacidadeBruta - horasForaDisponibilidade);
      // Limpeza = horas disponíveis não explicadas por produção nem pelas paradas internas
      // (reunião e falta_energia já saíram da disponibilidade, então não entram aqui)
      const paradasDentroDisponibilidade = MOTIVOS_PARADA
        .filter((m) => !MOTIVOS_FORA_DISPONIBILIDADE.has(m))
        .reduce((s, m) => s + porMotivo[m], 0);
      const horasLimpeza = Math.max(0, capacidade - horasTrabalhadas - paradasDentroDisponibilidade);
      const eficiencia = capacidade > 0 ? (horasTrabalhadas / capacidade) * 100 : 0;
      return { linha, diasAtivos, diasComOP, capacidadeBruta, capacidade, horasTrabalhadas, ...porMotivo, horasLimpeza, eficiencia };
    });

    return { producaoTotal, mediaKgHora, porLinha, dadosFaixas, topProdutos, topRepetidas, horasPorLinha };
  }, [ordens, paradas, horasMap, diasLinhaMap, registrosDiariosRaw, linhaFiltro, materialFiltro, classeFiltro, ordensAnuaisIds]);

  const dadosPorClasse = useMemo(() => {
    const kgPorOrdem: Record<string, number> = {};
    const ordemClasseMap = new Map<string, string>();
    const linhaOrdemMap: Record<string, number> = {};

    registrosDiariosRaw.forEach((r: any) => {
      if (linhaFiltro !== 0 && Number(r.ordens?.linha) !== linhaFiltro) return;
      if (materialFiltro && !ordensAnuaisIdsNoClasse.has(r.ordem_id)) return;
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      const kg = items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
      kgPorOrdem[r.ordem_id] = (kgPorOrdem[r.ordem_id] || 0) + kg;
      if (!ordemClasseMap.has(r.ordem_id)) ordemClasseMap.set(r.ordem_id, getClasse(r.ordens?.produto));
      if (!linhaOrdemMap[r.ordem_id]) linhaOrdemMap[r.ordem_id] = Number(r.ordens?.linha);
    });
    // Tipo B: OPs sem kg nos itens — usar quantidade_real
    registrosDiariosRaw.forEach((r: any) => {
      if (linhaFiltro !== 0 && Number(r.ordens?.linha) !== linhaFiltro) return;
      if (materialFiltro && !ordensAnuaisIdsNoClasse.has(r.ordem_id)) return;
      if ((kgPorOrdem[r.ordem_id] ?? 0) > 0) return;
      const qr = Number(r.ordens?.quantidade_real);
      if (qr > 0) kgPorOrdem[r.ordem_id] = qr;
    });

    const mapa: Record<string, { kg: number; kgComH: number; h: number; ops: Set<string> }> = {};
    for (const [ordemId, kg] of Object.entries(kgPorOrdem)) {
      const classe = ordemClasseMap.get(ordemId) ?? "Sem classe";
      if (!mapa[classe]) mapa[classe] = { kg: 0, kgComH: 0, h: 0, ops: new Set() };
      mapa[classe].kg += kg;
      mapa[classe].ops.add(ordemId);
      const h = horasMap[ordemId];
      if (h != null && linhaOrdemMap[ordemId] !== 5) {
        mapa[classe].kgComH += kg;
        mapa[classe].h += h;
      }
    }

    return Object.entries(mapa)
      .map(([classe, v]) => ({ classe, kg: v.kg, media: v.h > 0 ? v.kgComH / v.h : 0, ops: v.ops.size }))
      .sort((a, b) => b.kg - a.kg);
  }, [registrosDiariosRaw, linhaFiltro, materialFiltro, ordensAnuaisIdsNoClasse, horasMap]);

  // ── Capacidade produtiva / real (L1+L2+L4) ──────────────────────────────────
  const { capProdutivaMes, capRealMes } = useMemo(() => {
    const LINHAS_ATIVAS = [1, 2, 4] as const;
    const capP = LINHAS_ATIVAS.reduce((s, l) => {
      const media = porLinha.find((p) => p.linha === l)?.media ?? 0;
      return s + (media > 0 ? media * 9 * 20 : 0);
    }, 0);
    const capR = LINHAS_ATIVAS.reduce((s, l) => {
      const media = porLinha.find((p) => p.linha === l)?.media ?? 0;
      const h = horasPorLinha.find((p) => p.linha === l);
      if (!h || !media || h.diasAtivos === 0) return s;
      const horasUteis = Math.max(0, 9 - h.horasLimpeza / h.diasAtivos);
      return s + media * horasUteis * 20;
    }, 0);
    return { capProdutivaMes: capP, capRealMes: capR };
  }, [porLinha, horasPorLinha]);

  // ── Gerar relatório PDF ──────────────────────────────────────────────────────
  const gerarRelatorioPDF = useCallback(async () => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

    const mL = 15, cW = 180;
    const C = {
      cyan:    "#0891b2",
      text:    "#0f172a",
      muted:   "#64748b",
      border:  "#cbd5e1",
      grid:    "#e2e8f0",
      emerald: "#059669",
    };

    let curY = 15;

    const bld = (size: number) => { doc.setFont("helvetica", "bold");   doc.setFontSize(size); };
    const reg = (size: number) => { doc.setFont("helvetica", "normal"); doc.setFontSize(size); };
    const n2k = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));

    // ── Cabeçalho ──────────────────────────────────────────────────────────────
    doc.setFillColor(C.cyan);
    doc.rect(mL, curY, 3, 22, "F");

    bld(18); doc.setTextColor(C.text);
    doc.text("Relatorio de Producao", mL + 7, curY + 8);

    reg(10); doc.setTextColor(C.muted);
    doc.text(`Periodo: ${dataInicio.split("-").reverse().join("/") + " - " + dataFim.split("-").reverse().join("/")}`, mL + 7, curY + 15);
    if (linhaFiltro !== 0) doc.text(`Linha: ${linhaFiltro}`, mL + 7 + 90, curY + 15);

    const agora = new Date();
    reg(8);
    doc.text(
      `Gerado em: ${agora.toLocaleDateString("pt-BR")} ${agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
      mL + 7, curY + 21,
    );
    curY += 29;

    doc.setDrawColor(C.border); doc.setLineWidth(0.3);
    doc.line(mL, curY, mL + cW, curY);
    curY += 8;

    // ── KPIs ───────────────────────────────────────────────────────────────────
    const kpiW = (cW - 9) / 4;
    const kpiH = 28;
    const kpis = [
      { label: "Producao Total",    value: producaoTotal.toLocaleString("pt-BR", { maximumFractionDigits: 0 }), unit: "kg",           color: C.cyan    },
      { label: "Media kg/hora",     value: mediaKgHora.toLocaleString("pt-BR",   { maximumFractionDigits: 1 }), unit: "kg/h",         color: C.cyan    },
      { label: "Cap. Produtiva/mes",value: capProdutivaMes > 0 ? capProdutivaMes.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : "\u2014", unit: "kg/mes (L1+L2+L4)", color: C.emerald },
      { label: "Cap. Real/mes",     value: capRealMes     > 0 ? capRealMes.toLocaleString("pt-BR",     { maximumFractionDigits: 0 }) : "\u2014", unit: "kg/mes (L1+L2+L4)", color: C.emerald },
    ];
    kpis.forEach(({ label, value, unit, color }, i) => {
      const kx = mL + i * (kpiW + 3);
      doc.setDrawColor(C.border); doc.setLineWidth(0.3);
      doc.rect(kx, curY, kpiW, kpiH, "S");
      doc.setFillColor(color); doc.rect(kx, curY, kpiW, 1.5, "F");
      reg(9); doc.setTextColor(C.muted);
      doc.text(label, kx + kpiW / 2, curY + 9, { align: "center" });
      bld(14); doc.setTextColor(color);
      doc.text(value, kx + kpiW / 2, curY + 18, { align: "center" });
      reg(8); doc.setTextColor(C.muted);
      doc.text(unit, kx + kpiW / 2, curY + 25, { align: "center" });
    });
    curY += kpiH + 6;

    // ── Helpers de gráfico ─────────────────────────────────────────────────────
    function drawBars(title: string, data: { label: string; value: number }[], fillColor: string) {
      bld(11); doc.setTextColor(C.text); doc.text(title, mL, curY); curY += 5;
      const cH = 36, padB = 10, padT = 6, barsH = cH - padB - padT; // 20mm úteis
      const n = data.length; if (!n) { curY += cH + 4; return; }
      const maxV = Math.max(...data.map((d) => d.value), 1);
      const slotW = cW / n, bW = Math.max(1.5, slotW * 0.62), bOff = (slotW - bW) / 2;

      doc.setFillColor("#f8fafc"); doc.setDrawColor(C.border); doc.setLineWidth(0.2);
      doc.rect(mL, curY, cW, cH, "FD");
      doc.setDrawColor(C.grid); doc.setLineWidth(0.12);
      [1, 2].forEach((g) => doc.line(mL, curY + padT + (barsH / 2) * g, mL + cW, curY + padT + (barsH / 2) * g));

      data.forEach((d, i) => {
        const bh = Math.max(0.2, barsH * (d.value / maxV));
        const bx = mL + i * slotW + bOff;
        const by = curY + padT + barsH - bh;
        doc.setFillColor(fillColor); doc.rect(bx, by, bW, bh, "F");
        reg(8); doc.setTextColor(C.text);
        doc.text(n2k(d.value), bx + bW / 2, Math.max(by - 0.5, curY + padT - 0.5), { align: "center" });
        reg(8); doc.setTextColor(C.muted);
        doc.text(d.label, bx + bW / 2, curY + padT + barsH + 7, { align: "center" });
      });
      curY += cH + 5;
    }

    function drawLine(title: string, data: { label: string; value: number | null }[], lineColor: string, metaVal?: number) {
      bld(11); doc.setTextColor(C.text); doc.text(title, mL, curY); curY += 5;
      const cH = 40, padB = 10, padT = 8, padL = 6, padR = 6;
      const plotH = cH - padB - padT; // 22mm úteis
      const plotW = cW - padL - padR;  // 168mm úteis (recuo lateral p/ rótulos das pontas)
      const valid = data.map((d) => d.value).filter((v): v is number => v !== null);
      const maxV = Math.max(...valid, metaVal ?? 0, 1) * 1.35; // folga generosa acima da meta
      const slotW = data.length > 1 ? plotW / (data.length - 1) : plotW;

      doc.setFillColor("#f8fafc"); doc.setDrawColor(C.border); doc.setLineWidth(0.2);
      doc.rect(mL, curY, cW, cH, "FD");
      doc.setDrawColor(C.grid); doc.setLineWidth(0.12);
      [1, 2].forEach((g) => doc.line(mL, curY + padT + (plotH / 2) * g, mL + cW, curY + padT + (plotH / 2) * g));

      if (metaVal !== undefined) {
        const ry = curY + padT + plotH * (1 - metaVal / maxV);
        doc.setDrawColor("#ef4444"); doc.setLineWidth(0.5);
        doc.setLineDashPattern([2, 1.5], 0);
        doc.line(mL + padL, ry, mL + cW - padR, ry);
        doc.setLineDashPattern([], 0);
        bld(8); doc.setTextColor("#ef4444");
        doc.text(`Meta ${metaVal}`, mL + cW - padR - 1, ry - 1.5, { align: "right" });
      }

      const snapY = curY; // freeze current y for point calculations
      const pts = data
        .map((d, i) => ({ x: mL + padL + i * slotW, py: d.value !== null ? snapY + padT + plotH * (1 - d.value / maxV) : null }))
        .filter((p): p is { x: number; py: number } => p.py !== null);

      if (pts.length >= 2) {
        doc.setDrawColor(lineColor); doc.setLineWidth(0.7);
        for (let i = 0; i < pts.length - 1; i++) doc.line(pts[i].x, pts[i].py, pts[i + 1].x, pts[i + 1].py);
      }
      doc.setFillColor(lineColor);
      pts.forEach((p) => doc.circle(p.x, p.py, 0.7, "F"));

      data.forEach((d, i) => {
        reg(8); doc.setTextColor(C.muted);
        const lx = mL + padL + i * slotW;
        const align = i === 0 ? "left" : i === data.length - 1 ? "right" : "center";
        doc.text(d.label, lx, curY + padT + plotH + 7, { align });
      });
      curY += cH + 5;
    }

    // ── Produção Mensal ────────────────────────────────────────────────────────
    drawBars(
      "Producao Mensal (kg) - Ultimos 12 meses",
      dadosMensais.map((d) => ({ label: d.mes, value: d.kg })),
      C.cyan,
    );

    // ── Produtividade kg/h ────────────────────────────────────────────────────
    drawLine(
      "Media kg/hora por Mes - Ultimos 12 meses",
      dadosProdutividadeMensal.map((d) => ({ label: d.mes, value: d.kgH })),
      C.cyan,
      115,
    );

    // ── Por Classe ─────────────────────────────────────────────────────────────
    bld(11); doc.setTextColor(C.text);
    doc.text("Producao do Periodo por Classe", mL, curY);
    curY += 7;

    const kgTotalClasses = dadosPorClasse.reduce((s, c) => s + c.kg, 0);
    const cols = [25, 44, 30, 44, 37] as const; // Classe | kg | % | kg/h | OPs = 180mm
    const colHeaders = ["Classe", "kg produzidos", "% do total", "Media kg/h", "OPs"];
    const rowH = 7;
    const colX = (i: number) => mL + (cols.slice(0, i) as number[]).reduce((s, v) => s + v, 0);

    // Header row
    doc.setFillColor("#f1f5f9"); doc.setDrawColor(C.border); doc.setLineWidth(0.2);
    doc.rect(mL, curY, cW, rowH, "FD");
    colHeaders.forEach((h, i) => {
      bld(9.5); doc.setTextColor(C.muted);
      doc.text(h, colX(i) + cols[i] / 2, curY + 4.5, { align: "center" });
    });
    curY += rowH;

    dadosPorClasse.forEach(({ classe, kg, media, ops }, idx) => {
      if (curY + rowH > 282) { doc.addPage(); curY = 15; }
      const pct = kgTotalClasses > 0 ? (kg / kgTotalClasses) * 100 : 0;
      if (idx % 2 === 0) { doc.setFillColor("#f8fafc"); doc.rect(mL, curY, cW, rowH, "F"); }
      doc.setDrawColor(C.border); doc.setLineWidth(0.1);
      doc.line(mL, curY + rowH, mL + cW, curY + rowH);

      bld(10); doc.setTextColor(C.cyan);
      doc.text(classe, colX(0) + cols[0] / 2, curY + 4.5, { align: "center" });
      reg(10); doc.setTextColor(C.text);
      doc.text(kg.toLocaleString("pt-BR", { maximumFractionDigits: 0 }), colX(1) + cols[1] - 2, curY + 4.5, { align: "right" });
      doc.setTextColor(C.muted);
      doc.text(`${pct.toFixed(1)}%`, colX(2) + cols[2] / 2, curY + 4.5, { align: "center" });
      doc.text(
        media > 0 ? `${media.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg/h` : "\u2014",
        colX(3) + cols[3] / 2, curY + 4.5, { align: "center" },
      );
      doc.text(String(ops), colX(4) + cols[4] / 2, curY + 4.5, { align: "center" });
      curY += rowH;
    });

    // Linha de total
    if (dadosPorClasse.length > 0) {
      if (curY + rowH > 282) { doc.addPage(); curY = 15; }
      doc.setFillColor("#f1f5f9"); doc.setDrawColor(C.border); doc.setLineWidth(0.3);
      doc.rect(mL, curY, cW, rowH, "FD");
      bld(10); doc.setTextColor(C.text);
      doc.text("TOTAL", colX(0) + cols[0] / 2, curY + 4.5, { align: "center" });
      doc.text(kgTotalClasses.toLocaleString("pt-BR", { maximumFractionDigits: 0 }), colX(1) + cols[1] - 2, curY + 4.5, { align: "right" });
      reg(10); doc.setTextColor(C.muted);
      doc.text("100%", colX(2) + cols[2] / 2, curY + 4.5, { align: "center" });
      curY += rowH;
    }

    // Rodapé
    curY += 6;
    if (curY < 285) {
      doc.setDrawColor(C.border); doc.setLineWidth(0.2);
      doc.line(mL, curY, mL + cW, curY);
      curY += 4;
      reg(9); doc.setTextColor(C.muted);
      doc.text("Gerado automaticamente pelo sistema de gestao de producao", mL, curY);
    }

    doc.save(`relatorio-producao-${dataInicio}-${dataFim}.pdf`);
  }, [producaoTotal, mediaKgHora, capProdutivaMes, capRealMes, dadosMensais, dadosProdutividadeMensal, dadosPorClasse, dataInicio, dataFim, linhaFiltro]);

  // ── Reprovações ──────────────────────────────────────────────────────────────
  // Registros com reprovado=true e contou_volume=true: o kg conta no volume total
  // mas NÃO no kg/h (o tempo vira parada de problema_processo).
  // tipo_reprovacao = "reprocesso" → condição 1: voltou pra linha
  // tipo_reprovacao = "descarte"   → condição 2: ficou fora (ou legado sem tipo)
  type ReprovacaoRow = {
    ordem_id: string; produto: string; lote: string | null; linha: number;
    kg: number; data_min: string; data_max: string; motivo: string | null;
  };

  const { reprocessoRows, descarteRows } = useMemo(() => {
    const mapaReprocesso = new Map<string, ReprovacaoRow>();
    const mapaDescarte   = new Map<string, ReprovacaoRow>();
    registrosDiariosRaw.forEach((r: any) => {
      if (!r.reprovado || !r.contou_volume) return;
      if (linhaFiltro !== 0 && Number(r.ordens?.linha) !== linhaFiltro) return;
      const tipo = r.ordens?.tipo_reprovacao ?? "descarte"; // legado sem tipo → descarte
      const mapa = tipo === "reprocesso" ? mapaReprocesso : mapaDescarte;
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      const kgItems = items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
      const kg = kgItems > 0 ? kgItems : (Number(r.ordens?.quantidade_real) || 0);
      const existing = mapa.get(r.ordem_id);
      if (existing) {
        existing.kg += kgItems > 0 ? kgItems : 0;
        if (r.data < existing.data_min) existing.data_min = r.data;
        if (r.data > existing.data_max) existing.data_max = r.data;
      } else {
        mapa.set(r.ordem_id, {
          ordem_id: r.ordem_id,
          produto: r.ordens?.produto ?? "—",
          lote: r.ordens?.lote ?? null,
          linha: Number(r.ordens?.linha) || 0,
          kg,
          data_min: r.data,
          data_max: r.data,
          motivo: r.ordens?.motivo_reprovacao ?? null,
        });
      }
    });
    return {
      reprocessoRows: [...mapaReprocesso.values()].sort((a, b) => b.data_max.localeCompare(a.data_max)),
      descarteRows:   [...mapaDescarte.values()].sort((a, b) => b.data_max.localeCompare(a.data_max)),
    };
  }, [registrosDiariosRaw, linhaFiltro]);

  const totalKgReprocesso = useMemo(() => reprocessoRows.reduce((s, r) => s + r.kg, 0), [reprocessoRows]);
  const totalKgDescarte   = useMemo(() => descarteRows.reduce((s, r) => s + r.kg, 0), [descarteRows]);
  const totalKgReprovacoes = totalKgReprocesso + totalKgDescarte;
  const totalOpsReprovacoes = reprocessoRows.length + descarteRows.length;
  // mantém alias para compatibilidade com eventual uso externo
  const retrabalhoRows = descarteRows;
  const totalKgRetrabalho = totalKgDescarte;

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <PaletteCtx.Provider value={D}>
    <div style={{ background: D.page, minHeight: "calc(100vh - 3rem)", padding: "1.5rem", margin: "-1.5rem", width: "calc(100% + 3rem)", display: "flex", flexDirection: "column", gap: "2rem", overflowX: "hidden", boxSizing: "border-box" }}>

      {/* Cabeçalho */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 40, width: 40, borderRadius: "0.75rem", background: "#06B6D41a", flexShrink: 0 }}>
          <BarChart2 size={20} style={{ color: D.cyan }} />
        </div>
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 700, color: D.text, margin: 0 }}>Análises da Produção</h2>
          <p style={{ fontSize: "0.875rem", color: D.muted, margin: "0.25rem 0 0" }}>
            {ordens.length} OPs concluídas · {descPeriodo}
            {linhaFiltro !== 0 && <span style={{ marginLeft: "0.25rem", fontWeight: 600, color: D.cyan }}> · Linha {linhaFiltro}</span>}
            {materialFiltro && <span style={{ marginLeft: "0.25rem", fontWeight: 600, color: D.amber }}> · {materialFiltro}</span>}
            {classeFiltro !== "todas" && <span style={{ marginLeft: "0.25rem", fontWeight: 600, color: D.cyan }}> · {classeFiltro}</span>}
          </p>
        </div>
        <button
          onClick={gerarRelatorioPDF}
          style={{
            display: "inline-flex", alignItems: "center", gap: "0.4rem",
            padding: "0.5rem 1rem", borderRadius: "0.5rem",
            background: D.cyan, color: "#fff",
            border: "none", cursor: "pointer",
            fontSize: "0.8125rem", fontWeight: 600,
            flexShrink: 0,
            transition: "opacity 0.15s",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.opacity = "0.85")}
          onMouseLeave={(e) => (e.currentTarget.style.opacity = "1")}
        >
          <FileDown size={15} />
          Gerar Relatório PDF
        </button>
      </div>

      {/* Filtro de período */}
      <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", fontWeight: 500, color: D.muted }}>
          <CalendarRange size={16} />
          Período
        </div>

        {/* Atalhos */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {atalhos.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => aplicarAtalho(id)}
              style={{
                borderRadius: 9999,
                padding: "0.25rem 0.75rem",
                fontSize: 12,
                fontWeight: 500,
                border: `1px solid ${atalhoAtivo === id ? D.cyan : D.border}`,
                background: atalhoAtivo === id ? D.cyan : "transparent",
                color: atalhoAtivo === id ? "#000" : D.muted,
                cursor: "pointer",
                transition: "all 0.15s",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Inputs de data + filtro de linha */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1rem" }}>
          {[{ lbl: "De", val: dataInicio, max: dataFim, min: undefined, fn: handleManualInicio },
            { lbl: "Até", val: dataFim, max: undefined, min: dataInicio, fn: handleManualFim }].map(({ lbl, val, max, min, fn }) => (
            <div key={lbl} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <label style={{ fontSize: "0.875rem", color: D.muted, fontWeight: 500, width: 24 }}>{lbl}</label>
              <input
                type="date"
                value={val}
                max={max}
                min={min}
                onChange={(e) => fn(e.target.value)}
                style={{
                  borderRadius: "0.375rem",
                  border: `1px solid ${D.border}`,
                  background: D.cardAlt,
                  color: D.text,
                  padding: "0.375rem 0.75rem",
                  fontSize: "0.875rem",
                  outline: "none",
                  colorScheme: dark ? "dark" : "light",
                }}
              />
            </div>
          ))}
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginLeft: "auto", flexWrap: "wrap" }}>
            <Factory size={16} style={{ color: D.muted }} />
            <div style={{ display: "flex", border: `1px solid ${D.border}`, borderRadius: "0.375rem", overflow: "hidden", fontSize: 12 }}>
              {[{ v: 0, label: "Todas" }, ...[1,2,3,4,5].map((n) => ({ v: n, label: `L${n}` }))].map(({ v, label }) => (
                <button
                  key={v}
                  onClick={() => setLinhaFiltro(v)}
                  style={{
                    padding: "0.375rem 0.75rem",
                    fontWeight: 500,
                    borderLeft: v === 0 ? "none" : `1px solid ${D.border}`,
                    background: linhaFiltro === v ? D.cyan : "transparent",
                    color: linhaFiltro === v ? "#000" : D.muted,
                    cursor: "pointer",
                    transition: "all 0.15s",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          {classesDisponiveis.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ fontSize: 12, color: D.muted, fontWeight: 500, whiteSpace: "nowrap" }}>Classe</span>
              <select
                value={classeFiltro}
                onChange={(e) => setClasseFiltro(e.target.value)}
                style={{
                  borderRadius: "0.375rem",
                  border: `1px solid ${classeFiltro !== "todas" ? D.cyan : D.border}`,
                  background: D.cardAlt,
                  color: classeFiltro !== "todas" ? D.cyan : D.text,
                  padding: "0.375rem 0.625rem",
                  fontSize: 12,
                  fontWeight: classeFiltro !== "todas" ? 600 : 400,
                  outline: "none",
                  cursor: "pointer",
                }}
              >
                <option value="todas">Todas</option>
                {classesDisponiveis.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          )}
          </div>
        </div>

        {/* Filtro de material — autocomplete */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Search size={16} style={{ color: D.muted, flexShrink: 0 }} />
          <div style={{ position: "relative", flex: 1, maxWidth: 360 }}>
            <input
              type="text"
              placeholder="Buscar produto..."
              value={materialFiltro || materialInput}
              onChange={(e) => {
                setMaterialInput(e.target.value);
                if (materialFiltro) { setMaterialFiltro(""); }
              }}
              onFocus={() => { if (sugestoes.length > 0) setDropdownAberto(true); }}
              onBlur={() => setTimeout(() => setDropdownAberto(false), 150)}
              style={{
                width: "100%",
                borderRadius: "0.375rem",
                border: `1px solid ${materialFiltro ? D.amber : D.border}`,
                background: D.cardAlt,
                color: D.text,
                padding: "0.375rem 2rem 0.375rem 0.75rem",
                fontSize: "0.875rem",
                outline: "none",
                boxSizing: "border-box",
              }}
            />
            {(materialFiltro || materialInput) && (
              <button
                onClick={() => { setMaterialFiltro(""); setMaterialInput(""); setSugestoes([]); setDropdownAberto(false); }}
                style={{ position: "absolute", right: "0.5rem", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: D.muted, display: "flex", alignItems: "center", padding: 0 }}
              >
                <X size={14} />
              </button>
            )}
            {dropdownAberto && sugestoes.length > 0 && (
              <div style={{
                position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 50,
                background: D.cardAlt, border: `1px solid ${D.border}`, borderRadius: "0.5rem",
                boxShadow: "0 8px 24px rgba(0,0,0,0.4)", overflow: "hidden",
              }}>
                {sugestoes.map((s, i) => (
                  <button
                    key={i}
                    onMouseDown={() => {
                      setMaterialFiltro(s.produto);
                      setMaterialInput("");
                      setSugestoes([]);
                      setDropdownAberto(false);
                    }}
                    style={{
                      display: "block", width: "100%", textAlign: "left",
                      padding: "0.5rem 0.75rem", fontSize: "0.8125rem",
                      background: "none", border: "none", cursor: "pointer",
                      color: D.text, borderBottom: i < sugestoes.length - 1 ? `1px solid ${D.border}` : "none",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "#ffffff10")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
                  >
                    <span style={{ fontWeight: 500 }}>{s.produto}</span>
                    {s.formula_id && <span style={{ marginLeft: "0.5rem", fontSize: "0.75rem", color: D.muted }}>ID {s.formula_id}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {materialFiltro && (
        <div style={{ paddingInline: "1.5rem", paddingBottom: "0.5rem" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.375rem",
              background: `${D.amber}18`,
              color: D.amber,
              border: `1px solid ${D.amber}44`,
              borderRadius: "9999px",
              padding: "0.25rem 0.75rem",
              fontSize: "0.8125rem",
              fontWeight: 500,
            }}
          >
            {materialFiltro}
            <button
              onClick={() => { setMaterialFiltro(""); setMaterialInput(""); setSugestoes([]); }}
              style={{ background: "none", border: "none", cursor: "pointer", color: D.amber, display: "flex", alignItems: "center", padding: 0 }}
            >
              <X size={12} />
            </button>
          </span>
        </div>
      )}

      {materialFiltro && (
        <div className="rounded-xl border bg-card mx-6 mb-2">
          <button
            className="w-full flex items-center justify-between px-4 py-3 text-left"
            onClick={() => setOpsListaAberta((v) => !v)}
          >
            <span className="text-sm font-semibold">OPs do período ({ordens.length})</span>
            <ChevronDown className={cn('h-4 w-4 transition-transform', opsListaAberta && 'rotate-180')} />
          </button>
          {opsListaAberta && (
            <div className="px-3 pb-3 space-y-2">
              {loadingOpsLista ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground px-1 py-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando OPs…
                </div>
              ) : opsDetalhadas.length === 0 ? (
                <p className="text-sm text-muted-foreground px-1 py-2">Nenhuma OP no período.</p>
              ) : (
                opsDetalhadas.map((o) => <OrdemCard key={o.id} ordem={o} />)
              )}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "5rem 0" }}>
          <Loader2 size={32} style={{ color: D.cyan, animation: "spin 1s linear infinite" }} className="animate-spin" />
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1.25rem" }}>
            {/* Produção Total */}
            <div style={{ position: "relative", overflow: "hidden", borderRadius: "1rem", background: D.card, border: `1px solid ${D.border}`, padding: "1.5rem" }}>
              <div style={{ position: "absolute", right: -16, top: -16, height: 96, width: 96, borderRadius: 9999, background: `${D.cyan}15` }} />
              <div style={{ position: "absolute", right: -8, bottom: 8, height: 64, width: 64, borderRadius: 9999, background: `${D.cyan}10` }} />
              <div style={{ position: "relative" }}>
                <div style={{ marginBottom: "0.25rem", display: "flex", alignItems: "center", gap: "0.5rem", color: D.muted }}>
                  <TrendingUp size={16} />
                  <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>Produção Total do Período</span>
                </div>
                <div style={{ fontSize: "2.5rem", fontWeight: 800, letterSpacing: "-0.02em", color: D.text }}>
                  {fmt(producaoTotal, 0)}
                  <span style={{ marginLeft: "0.5rem", fontSize: "1.25rem", fontWeight: 600, color: D.cyan }}>kg</span>
                </div>
                <p style={{ marginTop: "0.25rem", fontSize: "0.875rem", color: D.muted }}>{descPeriodo}</p>
              </div>
            </div>

            {/* Média kg/h */}
            <div style={{ position: "relative", overflow: "hidden", borderRadius: "1rem", background: D.card, border: `1px solid ${D.border}`, padding: "1.5rem" }}>
              <div style={{ position: "absolute", right: -16, top: -16, height: 96, width: 96, borderRadius: 9999, background: `${D.cyan}15` }} />
              <div style={{ position: "absolute", right: -8, bottom: 8, height: 64, width: 64, borderRadius: 9999, background: `${D.cyan}10` }} />
              <div style={{ position: "relative" }}>
                <div style={{ marginBottom: "0.25rem", display: "flex", alignItems: "center", gap: "0.5rem", color: D.muted }}>
                  <Gauge size={16} />
                  <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>Média kg/hora Geral</span>
                </div>
                <div style={{ fontSize: "2.5rem", fontWeight: 800, letterSpacing: "-0.02em", color: D.cyan }}>
                  {fmt(mediaKgHora)}
                  <span style={{ marginLeft: "0.5rem", fontSize: "1.25rem", fontWeight: 600, color: D.muted }}>kg/h</span>
                </div>
                <p style={{ marginTop: "0.25rem", fontSize: "0.875rem", color: D.muted }}>Média de todas as linhas</p>
              </div>
            </div>
          </div>

          {/* Por Linha */}
          <div>
            <SectionTitle icon={Factory}>Por Linha de Produção</SectionTitle>
            {linhaFiltro === 0 ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: "1rem" }}>
                {porLinha.map(({ linha, totalKg, media, ops }) => (
                  <div key={linha} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    <div className={`inline-flex items-center justify-center h-9 w-9 rounded-lg bg-gradient-to-br ${CORES_LINHA[linha - 1]} text-white`}>
                      <span className="text-sm font-bold">{linha}</span>
                    </div>
                    <p style={{ fontSize: 11, color: D.muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>Linha {linha}</p>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.375rem" }}>
                      <div>
                        <p style={{ fontSize: "1.5rem", fontWeight: 700, color: D.text, lineHeight: 1.2, margin: 0 }}>{fmt(totalKg, 0)}</p>
                        <p style={{ fontSize: 11, color: D.muted, margin: 0 }}>kg produzidos</p>
                      </div>
                      <div style={{ borderTop: `1px solid ${D.border}`, paddingTop: "0.375rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", fontSize: 11 }}>
                        <div>
                          <p style={{ fontWeight: 600, color: D.text, margin: 0 }}>{fmt(media)} <span style={{ color: D.muted, fontWeight: 400 }}>kg/h</span></p>
                          <p style={{ color: D.muted, margin: 0 }}>média/hora</p>
                        </div>
                        <div>
                          <p style={{ fontWeight: 600, color: D.text, margin: 0 }}>{ops}</p>
                          <p style={{ color: D.muted, margin: 0 }}>OPs</p>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              (() => {
                const l = porLinha.find((p) => p.linha === linhaFiltro)!;
                return (
                  <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${CORES_LINHA[linhaFiltro - 1]} p-8 text-white shadow-lg max-w-sm`}>
                    <div className="absolute -right-6 -top-6 h-32 w-32 rounded-full bg-white/10" />
                    <div className="absolute -right-3 bottom-3 h-20 w-20 rounded-full bg-white/10" />
                    <div className="relative space-y-4">
                      <div>
                        <p className="text-sm font-medium opacity-80 uppercase tracking-wide">Linha {linhaFiltro}</p>
                        <p className="text-5xl font-extrabold tracking-tight mt-1">
                          {fmt(l.totalKg, 0)}
                          <span className="ml-2 text-2xl font-semibold opacity-70">kg</span>
                        </p>
                      </div>
                      <div className="border-t border-white/20 pt-4 grid grid-cols-2 gap-4">
                        <div>
                          <p className="text-2xl font-bold">{fmt(l.media)}</p>
                          <p className="text-sm opacity-70">kg/hora</p>
                        </div>
                        <div>
                          <p className="text-2xl font-bold">{l.ops}</p>
                          <p className="text-sm opacity-70">OPs</p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>

          {/* Horas por Linha */}
          <div>
            <SectionTitle icon={Clock}>Horas por Linha de Produção</SectionTitle>
            {linhaFiltro === 0 ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "1rem" }}>
                {horasPorLinha.map((h) => <CardHorasLinha key={h.linha} {...h} />)}
              </div>
            ) : (
              (() => {
                const h = horasPorLinha.find((p) => p.linha === linhaFiltro)!;
                const efCor = h.eficiencia >= 80 ? "#10b981" : h.eficiencia >= 60 ? "#f59e0b" : "#ef4444";
                return (
                  <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${CORES_LINHA[linhaFiltro - 1]} p-8 text-white shadow-lg max-w-md`}>
                    <div className="absolute -right-6 -top-6 h-32 w-32 rounded-full bg-white/10" />
                    <div className="absolute -right-3 bottom-3 h-20 w-20 rounded-full bg-white/10" />
                    <div className="relative space-y-5">
                      <p className="text-sm font-medium opacity-80 uppercase tracking-wide">Linha {linhaFiltro} · {h.diasComOP} dia{h.diasComOP !== 1 ? "s" : ""}</p>
                      <div className="rounded-lg bg-white/10 px-4 py-2.5 flex items-center justify-between">
                        <span className="text-sm opacity-80">🕐 Horas Disponíveis</span>
                        <span className="text-2xl font-extrabold font-mono">{fmtHHMM(h.capacidade)}</span>
                      </div>
                      <div className="space-y-2">
                        {BREAKDOWN_DEFS.map(({ key, emoji, label }) => {
                          const val = h[key as keyof HorasLinha] as number;
                          return (
                            <div key={key} className="flex items-center justify-between">
                              <span className="text-sm opacity-80">{emoji} {label}</span>
                              <span className={`text-base font-bold font-mono ${val === 0 ? "opacity-30" : "opacity-100"}`}>{fmtHHMM(val)}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="space-y-2 border-t border-white/20 pt-4">
                        <div className="flex items-center justify-between">
                          <span className="text-sm opacity-70">Eficiência</span>
                          <span style={{ fontSize: "1.5rem", fontWeight: 700, fontFamily: "monospace", color: efCor }}>{h.eficiencia.toFixed(1)}%</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-white/20 overflow-hidden">
                          <div style={{ height: "100%", borderRadius: 9999, background: efCor, width: `${Math.min(100, h.eficiencia)}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>

          {/* Capacidade Produtiva */}
          <div>
            <SectionTitle icon={Gauge}>Capacidade Produtiva</SectionTitle>
            {(() => {
              const LINHAS_ATIVAS = [1, 2, 4] as const;
              const caps = LINHAS_ATIVAS.map((l) => {
                const info = porLinha.find((p) => p.linha === l);
                const media = info?.media ?? 0;
                const temDados = media > 0;
                return {
                  linha: l,
                  media,
                  temDados,
                  dia:    temDados ? media * 9 : 0,
                  semana: temDados ? media * 9 * 5 : 0,
                  mes:    temDados ? media * 9 * 20 : 0,
                };
              });
              const totalDia    = caps.reduce((s, c) => s + c.dia, 0);
              const totalSemana = caps.reduce((s, c) => s + c.semana, 0);
              const totalMes    = caps.reduce((s, c) => s + c.mes, 0);
              const temTotal    = totalDia > 0;

              return (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: "1rem" }}>
                  {caps.map(({ linha, media, temDados, dia, semana, mes }) => (
                    <div key={linha} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                        <div className={`inline-flex items-center justify-center h-9 w-9 rounded-lg bg-gradient-to-br ${CORES_LINHA[linha - 1]} text-white flex-shrink-0`}>
                          <span className="text-sm font-bold">{linha}</span>
                        </div>
                        <div>
                          <p style={{ fontSize: 11, fontWeight: 600, color: D.muted, textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>Linha {linha}</p>
                          <p style={{ fontSize: 11, color: D.muted, margin: 0 }}>
                            {temDados
                              ? <><span style={{ color: D.text, fontWeight: 600 }}>{fmt(media)} kg/h</span> médio</>
                              : <span>sem dados</span>}
                          </p>
                        </div>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem", borderTop: `1px solid ${D.border}`, paddingTop: "0.625rem" }}>
                        {([["kg/dia", dia], ["kg/sem", semana], ["kg/mês", mes]] as const).map(([label, val]) => (
                          <div key={label}>
                            <p style={{ fontSize: "0.8125rem", fontWeight: 700, color: D.text, margin: 0 }}>{temDados ? fmt(val as number, 0) : "—"}</p>
                            <p style={{ fontSize: 10, color: D.muted, margin: 0 }}>{label}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}

                  {/* Card Total */}
                  <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem", borderColor: D.cyan }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                      <div className="inline-flex items-center justify-center h-9 w-9 rounded-lg bg-gradient-to-br from-cyan-500 to-cyan-700 text-white flex-shrink-0">
                        <Gauge size={15} />
                      </div>
                      <p style={{ fontSize: 11, fontWeight: 600, color: D.muted, textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>Total L1 + L2 + L4</p>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem", borderTop: `1px solid ${D.border}`, paddingTop: "0.625rem" }}>
                      {([["kg/dia", totalDia], ["kg/sem", totalSemana], ["kg/mês", totalMes]] as const).map(([label, val]) => (
                        <div key={label}>
                          <p style={{ fontSize: "0.8125rem", fontWeight: 700, color: D.cyan, margin: 0 }}>{temTotal ? fmt(val as number, 0) : "—"}</p>
                          <p style={{ fontSize: 10, color: D.muted, margin: 0 }}>{label}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Capacidade Real */}
          <div>
            <SectionTitle icon={Gauge}>Capacidade Real (descontando limpeza)</SectionTitle>
            {(() => {
              const LINHAS_ATIVAS = [1, 2, 4] as const;
              const caps = LINHAS_ATIVAS.map((l) => {
                const info  = porLinha.find((p) => p.linha === l);
                const h     = horasPorLinha.find((p) => p.linha === l);
                const media = info?.media ?? 0;
                const temDados = media > 0 && !!h && h.diasAtivos > 0;

                let horasUteis = 0;
                let perdasPorDia = 0;
                let limpezaPorDia = 0;

                if (temDados && h) {
                  limpezaPorDia  = h.horasLimpeza / h.diasAtivos;
                  perdasPorDia   = limpezaPorDia;
                  horasUteis     = Math.max(0, 9 - perdasPorDia);
                }

                return {
                  linha: l,
                  media,
                  temDados,
                  horasUteis,
                  limpezaPorDia,
                  dia:    temDados ? media * horasUteis : 0,
                  semana: temDados ? media * horasUteis * 5 : 0,
                  mes:    temDados ? media * horasUteis * 20 : 0,
                };
              });

              const totalDia    = caps.reduce((s, c) => s + c.dia, 0);
              const totalSemana = caps.reduce((s, c) => s + c.semana, 0);
              const totalMes    = caps.reduce((s, c) => s + c.mes, 0);
              const temTotal    = totalDia > 0;

              return (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "1rem" }}>
                  {caps.map(({ linha, media, temDados, horasUteis, limpezaPorDia, dia, semana, mes }) => (
                    <div key={linha} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                        <div className={`inline-flex items-center justify-center h-9 w-9 rounded-lg bg-gradient-to-br ${CORES_LINHA[linha - 1]} text-white flex-shrink-0`}>
                          <span className="text-sm font-bold">{linha}</span>
                        </div>
                        <div>
                          <p style={{ fontSize: 11, fontWeight: 600, color: D.muted, textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>Linha {linha}</p>
                          <p style={{ fontSize: 11, color: D.muted, margin: 0 }}>
                            {temDados
                              ? <><span style={{ color: D.text, fontWeight: 600 }}>{fmt(media)} kg/h</span> · <span style={{ color: D.emerald, fontWeight: 600 }}>{fmt(horasUteis, 1)}h</span> úteis/dia</>
                              : <span>sem dados</span>}
                          </p>
                        </div>
                      </div>

                      {temDados && (
                        <div style={{ fontSize: 10, color: D.muted, background: D.cardAlt, borderRadius: "0.375rem", padding: "0.375rem 0.5rem" }}>
                          <span>🧹 Limpeza: <strong>{fmt(limpezaPorDia, 1)}h</strong>/dia</span>
                        </div>
                      )}

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem", borderTop: `1px solid ${D.border}`, paddingTop: "0.625rem" }}>
                        {([["kg/dia", dia], ["kg/sem", semana], ["kg/mês", mes]] as const).map(([label, val]) => (
                          <div key={label}>
                            <p style={{ fontSize: "0.8125rem", fontWeight: 700, color: D.text, margin: 0 }}>{temDados ? fmt(val as number, 0) : "—"}</p>
                            <p style={{ fontSize: 10, color: D.muted, margin: 0 }}>{label}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}

                  {/* Card Total */}
                  <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "0.75rem", borderColor: D.emerald }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                      <div className="inline-flex items-center justify-center h-9 w-9 rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex-shrink-0">
                        <Gauge size={15} />
                      </div>
                      <p style={{ fontSize: 11, fontWeight: 600, color: D.muted, textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>Total Real L1 + L2 + L4</p>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem", borderTop: `1px solid ${D.border}`, paddingTop: "0.625rem" }}>
                      {([["kg/dia", totalDia], ["kg/sem", totalSemana], ["kg/mês", totalMes]] as const).map(([label, val]) => (
                        <div key={label}>
                          <p style={{ fontSize: "0.8125rem", fontWeight: 700, color: D.emerald, margin: 0 }}>{temTotal ? fmt(val as number, 0) : "—"}</p>
                          <p style={{ fontSize: 10, color: D.muted, margin: 0 }}>{label}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Por Classe */}
          {dadosPorClasse.length > 1 && (
            <div>
              <SectionTitle icon={BarChart2}>Por Classe de Material</SectionTitle>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "1rem", marginBottom: "1.25rem" }}>
                {dadosPorClasse.map(({ classe, kg, media, ops }) => {
                  const kgTotal = dadosPorClasse.reduce((s, c) => s + c.kg, 0);
                  const pct = kgTotal > 0 ? (kg / kgTotal) * 100 : 0;
                  return (
                    <button
                      key={classe}
                      onClick={() => setClasseFiltro(classeFiltro === classe ? "todas" : classe)}
                      style={{
                        ...cardStyle,
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.625rem",
                        cursor: "pointer",
                        textAlign: "left",
                        border: `1px solid ${classeFiltro === classe ? D.cyan : D.border}`,
                        outline: "none",
                        transition: "border-color 0.15s",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{
                          display: "inline-block",
                          padding: "0.125rem 0.5rem",
                          borderRadius: 9999,
                          background: classeFiltro === classe ? D.cyan : `${D.cyan}20`,
                          color: classeFiltro === classe ? "#000" : D.cyan,
                          fontSize: 11,
                          fontWeight: 700,
                          fontFamily: "monospace",
                        }}>{classe}</span>
                        <span style={{ fontSize: 10, color: D.muted }}>{ops} OP{ops !== 1 ? "s" : ""}</span>
                      </div>
                      <div>
                        <p style={{ fontSize: "1.25rem", fontWeight: 700, color: D.text, margin: 0, lineHeight: 1.2 }}>{fmt(kg, 0)}</p>
                        <p style={{ fontSize: 10, color: D.muted, margin: 0 }}>
                          kg · {pct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% do total
                        </p>
                      </div>
                      <div style={{ borderTop: `1px solid ${D.border}`, paddingTop: "0.375rem" }}>
                        <p style={{ fontSize: 12, fontWeight: 600, color: D.cyan, margin: 0 }}>{fmt(media)} <span style={{ fontSize: 10, color: D.muted, fontWeight: 400 }}>kg/h</span></p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Gráficos + Tabelas */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(360px, 100%), 1fr))", gap: "1.25rem", alignItems: "start" }}>

            {/* Coluna esquerda: gráficos */}
            <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>

              {/* Faixa de OP */}
              <div>
                <SectionTitle icon={BarChart2}>Média por Faixa de OP</SectionTitle>
                <div style={{ ...cardStyle }}>
                  <p style={{ fontSize: 11, color: D.muted, marginBottom: "0.75rem" }}>Média kg/hora · período selecionado</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <BarChart data={dadosFaixas} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={D.grid} />
                      <XAxis dataKey="faixa" tick={{ fontSize: 10, fill: D.muted }} tickLine={false} axisLine={false} />
                      <YAxis
                        tick={{ fontSize: 10, fill: D.muted }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `${v}`}
                        label={{ value: "kg/h", angle: -90, position: "insideLeft", fontSize: 10, fill: D.muted, dy: 20 }}
                      />
                      <Tooltip content={<TooltipFaixa />} cursor={{ fill: "#ffffff08" }} />
                      <Bar dataKey="media" fill={D.cyan} radius={[4, 4, 0, 0]} maxBarSize={60} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Volume por Faixa de OP */}
              <div>
                <SectionTitle icon={BarChart2}>Volume por Faixa de OP</SectionTitle>
                <div style={{ ...cardStyle }}>
                  <p style={{ fontSize: 11, color: D.muted, marginBottom: "0.75rem" }}>Total kg produzidos por faixa · período selecionado</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <BarChart data={dadosFaixas} margin={{ top: 20, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={D.grid} />
                      <XAxis dataKey="faixa" tick={{ fontSize: 10, fill: D.muted }} tickLine={false} axisLine={false} />
                      <YAxis
                        tick={{ fontSize: 10, fill: D.muted }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)}
                        label={{ value: "kg", angle: -90, position: "insideLeft", fontSize: 10, fill: D.muted, dy: 10 }}
                      />
                      <Tooltip content={<TooltipFaixaKg />} cursor={{ fill: "#ffffff08" }} />
                      <Bar dataKey="totalKg" fill={D.emerald} radius={[4, 4, 0, 0]} maxBarSize={60}>
                        <LabelList
                          dataKey="totalKg"
                          position="top"
                          formatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)}
                          style={{ fontSize: 9, fill: D.text, fontWeight: 600 }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Evolução Mensal — lazy: só carrega ao abrir */}
              <div>
                <button
                  onClick={() => setComparacaoAnualAberta((v) => !v)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    marginBottom: comparacaoAnualAberta ? "1rem" : 0,
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    padding: 0,
                    width: "100%",
                    textAlign: "left",
                  }}
                >
                  <h3 style={{ fontSize: "0.9375rem", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.5rem", color: D.text, margin: 0, flex: 1 }}>
                    <BarChart2 size={16} style={{ color: D.muted }} />
                    Evolução Mensal (últimos 12 meses)
                  </h3>
                  <ChevronDown
                    size={16}
                    style={{
                      color: D.muted,
                      transition: "transform 0.2s",
                      transform: comparacaoAnualAberta ? "rotate(180deg)" : "rotate(0deg)",
                      flexShrink: 0,
                    }}
                  />
                </button>

                {comparacaoAnualAberta && (
                  loadingAnualRegs ? (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "3rem 0", gap: "0.5rem", color: D.muted }}>
                      <Loader2 size={20} style={{ animation: "spin 1s linear infinite" }} className="animate-spin" />
                      <span style={{ fontSize: 13 }}>Carregando dados anuais…</span>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                      {/* Produção Mensal */}
                      <div>
                        <h3 style={{ marginBottom: "0.5rem", fontSize: "0.875rem", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.5rem", color: D.text }}>
                          <BarChart2 size={14} style={{ color: D.muted }} />
                          Produção Mensal (kg)
                        </h3>
                        <div style={{ ...cardStyle }}>
                          <p style={{ fontSize: 11, color: D.muted, marginBottom: "0.75rem" }}>Últimos 12 meses</p>
                          <ResponsiveContainer width="100%" height={160}>
                            <BarChart data={dadosMensais} margin={{ top: 20, right: 8, left: 0, bottom: 4 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={D.grid} />
                              <XAxis dataKey="mes" tick={{ fontSize: 10, fill: D.muted }} tickLine={false} axisLine={false} />
                              <YAxis
                                tick={{ fontSize: 10, fill: D.muted }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)}
                              />
                              <Tooltip content={<TooltipMensal />} cursor={{ fill: "#ffffff08" }} />
                              <Bar dataKey="kg" fill={D.cyan} radius={[4, 4, 0, 0]} maxBarSize={36}>
                                <LabelList
                                  dataKey="kg"
                                  position="top"
                                  formatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)}
                                  style={{ fontSize: 9, fill: D.text, fontWeight: 600 }}
                                />
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      {/* Produtividade kg/h por Mês */}
                      <div>
                        <h3 style={{ marginBottom: "0.5rem", fontSize: "0.875rem", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.5rem", color: D.text }}>
                          <TrendingUp size={14} style={{ color: D.muted }} />
                          Produtividade kg/h por Mês
                        </h3>
                        <div style={{ ...cardStyle }}>
                          <p style={{ fontSize: 11, color: D.muted, marginBottom: "0.75rem" }}>
                            Últimos 12 meses · média kg/h das OPs concluídas
                            {linhaFiltro !== 0 && <span style={{ color: D.cyan }}> · Linha {linhaFiltro}</span>}
                          </p>
                          <ResponsiveContainer width="100%" height={180}>
                            <AreaChart data={dadosProdutividadeMensal} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                              <defs>
                                <linearGradient id="gradCiano" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%"  stopColor={D.cyan} stopOpacity={0.35} />
                                  <stop offset="95%" stopColor={D.cyan} stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={D.grid} />
                              <XAxis dataKey="mes" tick={{ fontSize: 10, fill: D.muted }} tickLine={false} axisLine={false} />
                              <YAxis
                                tick={{ fontSize: 10, fill: D.muted }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => `${v}`}
                                label={{ value: "kg/h", angle: -90, position: "insideLeft", fontSize: 10, fill: D.muted, dy: 20 }}
                              />
                              <Tooltip content={<TooltipProdutividade />} cursor={{ stroke: D.border, strokeWidth: 1 }} />
                              <ReferenceLine
                                y={115}
                                stroke="#FACC15"
                                strokeDasharray="5 4"
                                strokeWidth={1.5}
                                label={{ value: "Meta 115", position: "right", fontSize: 10, fill: "#FACC15" }}
                              />
                              <Area
                                type="monotone"
                                dataKey="kgH"
                                stroke={D.cyan}
                                strokeWidth={2}
                                fill="url(#gradCiano)"
                                dot={{ r: 4, fill: D.cyan, strokeWidth: 0 }}
                                activeDot={{ r: 6, fill: D.cyan, stroke: D.card, strokeWidth: 2 }}
                                connectNulls={false}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Coluna direita: tabelas */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>

              {/* Top 25 por kg */}
              <div>
                <SectionTitle icon={TrendingUp}>Top 25 por kg</SectionTitle>
                <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, overflow: "hidden" }}>
                  <div style={{ overflowY: "auto", overflowX: "auto", maxHeight: 420 }}>
                    <table style={{ width: "100%", fontSize: "0.875rem", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: `1px solid ${D.border}`, background: D.cardAlt, position: "sticky", top: 0, zIndex: 10 }}>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11, width: 32 }}>#</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Produto</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "right", fontWeight: 600, color: D.muted, fontSize: 11 }}>kg</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topProdutos.length === 0 ? (
                          <tr>
                            <td colSpan={3} style={{ padding: "2rem", textAlign: "center", color: D.muted, fontSize: 11 }}>Sem dados</td>
                          </tr>
                        ) : topProdutos.map(({ formulaId, produto, kg }, i) => (
                          <tr key={formulaId} style={{ borderBottom: `1px solid ${D.border}` }}>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontFamily: "monospace", fontSize: 11 }}>
                              {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}º`}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem" }}>
                              <p style={{ fontWeight: 500, fontSize: 11, color: D.text, margin: 0 }}>{produto}</p>
                              <p style={{ fontSize: 11, color: D.muted, fontFamily: "monospace", margin: 0 }}>ID {formulaId}</p>
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 600, fontSize: 11, color: D.cyan }}>{fmt(kg, 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Top 20 OPs Repetidas */}
              <div>
                <SectionTitle icon={TrendingUp}>Top 20 OPs Repetidas</SectionTitle>
                <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, overflow: "hidden" }}>
                  <div style={{ overflowY: "auto", overflowX: "auto", maxHeight: 420 }}>
                    <table style={{ width: "100%", fontSize: "0.875rem", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: `1px solid ${D.border}`, background: D.cardAlt, position: "sticky", top: 0, zIndex: 10 }}>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11, width: 32 }}>#</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Produto</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "right", fontWeight: 600, color: D.muted, fontSize: 11 }}>OPs</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topRepetidas.length === 0 ? (
                          <tr>
                            <td colSpan={3} style={{ padding: "2rem", textAlign: "center", color: D.muted, fontSize: 11 }}>Sem dados</td>
                          </tr>
                        ) : topRepetidas.map(({ formulaId, produto, ops }, i) => (
                          <tr key={formulaId} style={{ borderBottom: `1px solid ${D.border}` }}>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontFamily: "monospace", fontSize: 11 }}>
                              {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}º`}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem" }}>
                              <p style={{ fontWeight: 500, fontSize: 11, color: D.text, margin: 0 }}>{produto}</p>
                              <p style={{ fontSize: 11, color: D.muted, fontFamily: "monospace", margin: 0 }}>ID {formulaId}</p>
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 600, fontSize: 11, color: D.cyan }}>{ops}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

            </div>
          </div>

          {/* ── Reprovações ── */}
          <div style={{ marginTop: "2rem" }}>
            {/* Cabeçalho + resumo geral */}
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 32, width: 32, borderRadius: "0.5rem", background: "#DC262618", flexShrink: 0 }}>
                <XCircleIcon size={16} style={{ color: D.red }} />
              </div>
              <div>
                <h3 style={{ fontSize: "1rem", fontWeight: 700, color: D.text, margin: 0 }}>Reprovações</h3>
                <p style={{ fontSize: 11, color: D.muted, margin: 0 }}>
                  OPs reprovadas no período — o kg conta no volume total mas não no kg/h · {descPeriodo}
                </p>
              </div>
              {totalOpsReprovacoes > 0 && (
                <div style={{ marginLeft: "auto", textAlign: "right" }}>
                  <p style={{ fontSize: 11, color: D.muted, margin: 0 }}>Total reprovado</p>
                  <p style={{ fontSize: "1.125rem", fontWeight: 700, color: D.red, margin: 0, fontFamily: "monospace" }}>
                    {totalKgReprovacoes.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg
                  </p>
                  <p style={{ fontSize: 11, color: D.muted, margin: 0 }}>{totalOpsReprovacoes} OP{totalOpsReprovacoes !== 1 ? "s" : ""}</p>
                </div>
              )}
            </div>

            {/* Cards resumo por tipo */}
            {totalOpsReprovacoes > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "1rem" }}>
                <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, background: D.card, padding: "0.875rem 1rem" }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: "#f97316", margin: "0 0 0.25rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>Reprocesso (voltou pra linha)</p>
                  <p style={{ fontSize: "1.5rem", fontWeight: 700, color: "#f97316", margin: 0, fontFamily: "monospace" }}>
                    {totalKgReprocesso.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg
                  </p>
                  <p style={{ fontSize: 11, color: D.muted, margin: "0.25rem 0 0" }}>{reprocessoRows.length} OP{reprocessoRows.length !== 1 ? "s" : ""} — material refeito</p>
                </div>
                <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, background: D.card, padding: "0.875rem 1rem" }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: D.red, margin: "0 0 0.25rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>Descarte (ficou fora)</p>
                  <p style={{ fontSize: "1.5rem", fontWeight: 700, color: D.red, margin: 0, fontFamily: "monospace" }}>
                    {totalKgDescarte.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg
                  </p>
                  <p style={{ fontSize: 11, color: D.muted, margin: "0.25rem 0 0" }}>{descarteRows.length} OP{descarteRows.length !== 1 ? "s" : ""} — sem reprocesso</p>
                </div>
              </div>
            )}

            {/* Tabela reprocesso */}
            {reprocessoRows.length > 0 && (
              <div style={{ marginBottom: "1rem" }}>
                <p style={{ fontSize: 12, fontWeight: 600, color: "#f97316", margin: "0 0 0.5rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  Reprocesso — voltou pra linha
                </p>
                <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, overflow: "hidden", background: D.card }}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", fontSize: "0.8125rem", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: `1px solid ${D.border}`, background: D.cardAlt }}>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Produto</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Lote</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "center", fontWeight: 600, color: D.muted, fontSize: 11 }}>Linha</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Data</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Motivo</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "right", fontWeight: 600, color: D.muted, fontSize: 11 }}>kg reprovado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reprocessoRows.map((row) => (
                          <tr key={row.ordem_id} style={{ borderBottom: `1px solid ${D.border}` }}>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.text, fontWeight: 500, fontSize: 12 }}>{row.produto}</td>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontFamily: "monospace", fontSize: 11 }}>{row.lote ?? "—"}</td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "center", color: D.muted, fontSize: 12 }}>{row.linha || "—"}</td>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontSize: 11, fontFamily: "monospace" }}>
                              {row.data_min === row.data_max
                                ? format(new Date(row.data_min + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })
                                : `${format(new Date(row.data_min + "T12:00:00"), "dd/MM", { locale: ptBR })} – ${format(new Date(row.data_max + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}`}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontSize: 11 }}>{row.motivo ?? "—"}</td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 700, color: "#f97316", fontSize: 12, fontFamily: "monospace" }}>
                              {row.kg.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ borderTop: `2px solid ${D.border}`, background: D.cardAlt }}>
                          <td colSpan={5} style={{ padding: "0.5rem 0.75rem", fontWeight: 600, color: D.muted, fontSize: 11 }}>
                            Total · {reprocessoRows.length} OP{reprocessoRows.length !== 1 ? "s" : ""}
                          </td>
                          <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 700, color: "#f97316", fontSize: 13, fontFamily: "monospace" }}>
                            {totalKgReprocesso.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Tabela descarte */}
            {descarteRows.length > 0 && (
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: D.red, margin: "0 0 0.5rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  Descarte — ficou fora sem reprocesso
                </p>
                <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, overflow: "hidden", background: D.card }}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", fontSize: "0.8125rem", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: `1px solid ${D.border}`, background: D.cardAlt }}>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Produto</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Lote</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "center", fontWeight: 600, color: D.muted, fontSize: 11 }}>Linha</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Data</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "left", fontWeight: 600, color: D.muted, fontSize: 11 }}>Motivo</th>
                          <th style={{ padding: "0.625rem 0.75rem", textAlign: "right", fontWeight: 600, color: D.muted, fontSize: 11 }}>kg reprovado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {descarteRows.map((row) => (
                          <tr key={row.ordem_id} style={{ borderBottom: `1px solid ${D.border}` }}>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.text, fontWeight: 500, fontSize: 12 }}>{row.produto}</td>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontFamily: "monospace", fontSize: 11 }}>{row.lote ?? "—"}</td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "center", color: D.muted, fontSize: 12 }}>{row.linha || "—"}</td>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontSize: 11, fontFamily: "monospace" }}>
                              {row.data_min === row.data_max
                                ? format(new Date(row.data_min + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })
                                : `${format(new Date(row.data_min + "T12:00:00"), "dd/MM", { locale: ptBR })} – ${format(new Date(row.data_max + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}`}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", color: D.muted, fontSize: 11 }}>{row.motivo ?? "—"}</td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 700, color: D.red, fontSize: 12, fontFamily: "monospace" }}>
                              {row.kg.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ borderTop: `2px solid ${D.border}`, background: D.cardAlt }}>
                          <td colSpan={5} style={{ padding: "0.5rem 0.75rem", fontWeight: 600, color: D.muted, fontSize: 11 }}>
                            Total · {descarteRows.length} OP{descarteRows.length !== 1 ? "s" : ""}
                          </td>
                          <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 700, color: D.red, fontSize: 13, fontFamily: "monospace" }}>
                            {totalKgDescarte.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {totalOpsReprovacoes === 0 && (
              <div style={{ borderRadius: "0.5rem", border: `1px solid ${D.border}`, background: D.card, padding: "2rem", textAlign: "center", color: D.muted, fontSize: 13 }}>
                Nenhuma reprovação no período{linhaFiltro !== 0 ? ` · Linha ${linhaFiltro}` : ""}
              </div>
            )}
          </div>
        </>
      )}
    </div>
    </PaletteCtx.Provider>
  );
}
