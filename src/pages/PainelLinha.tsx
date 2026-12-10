import { useEffect, useState, useCallback, useMemo, memo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useOrdensRealtimeSubscription } from "@/hooks/useOrdensRealtime";
import { useFormula } from "@/hooks/useFormula";
import { useParadasLinha, useRegistrosDiariosOrdem } from "@/hooks/useOrdens";
import { parseObsItems, formatObsLine } from "@/lib/obsUtils";
import { formatKg, parseHoras, LINHAS_COM_SEPARACAO, QTD_MINIMA_SEPARACAO_KG } from "@/lib/utils";
import { proximoDiaUtil } from "@/lib/diasUteis";
import { avancarOPNaFrenteDoDia } from "@/lib/recalcularPosicoes";
import { MarcaBadge } from "@/components/MarcaBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { ArrowLeft, CalendarCheck2, CheckCircle2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Clock, ClipboardList, Loader2, Factory, Layers, PauseCircle, Play, Thermometer, Trash2, RefreshCw, Eye, Droplet, FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
const FormulaViewDialog = memo(function FormulaViewDialog({ ordem, onClose }: { ordem: any | null; onClose: () => void }) {
  const { itens, loading } = useFormula(ordem?.formula_id ?? null, ordem?.tamanho_batelada ?? null);
  if (!ordem) return null;
  const nbat = ordem.tamanho_batelada > 0 ? Math.round(ordem.quantidade / ordem.tamanho_batelada) : null;
  return (
    <Dialog open={!!ordem} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{ordem.produto}</DialogTitle>
        </DialogHeader>
        <div className="text-sm text-muted-foreground space-y-0.5 mb-2">
          <p>Lote <span className="font-medium text-foreground">{ordem.lote}</span></p>
          <p>
            Quantidade: <span className="font-semibold text-foreground">{formatKg(ordem.quantidade)} kg</span>
            {nbat && <> · <span className="font-semibold text-foreground">{nbat}</span> batelada{nbat !== 1 ? "s" : ""} de <span className="font-semibold text-foreground">{ordem.tamanho_batelada} kg</span></>}
          </p>
          {ordem.formula_id && <p>Fórmula: <span className="font-medium text-foreground">{ordem.formula_id}</span></p>}
        </div>
        {!ordem.formula_id ? (
          <p className="text-sm text-muted-foreground text-center py-6">Sem fórmula vinculada</p>
        ) : loading ? (
          <div className="flex items-center justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : itens.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">Fórmula sem itens cadastrados</p>
        ) : (
          <div className="overflow-y-auto flex-1 rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-muted-foreground sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2">Seq</th>
                  <th className="text-left px-3 py-2">Matéria-Prima</th>
                  <th className="text-left px-3 py-2">Un</th>
                  <th className="text-right px-3 py-2">%</th>
                  <th className="text-right px-3 py-2">Qtd (kg)</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((item) => (
                  <tr key={item.id} className="border-t">
                    <td className="px-3 py-2 text-muted-foreground">{item.sequencia ?? "-"}</td>
                    <td className="px-3 py-2 font-medium">{item.materia_prima}</td>
                    <td className="px-3 py-2 text-muted-foreground">{item.unidade ?? "-"}</td>
                    <td className="px-3 py-2 text-right">{item.percentual.toFixed(2).replace(".", ",")}%</td>
                    <td className="px-3 py-2 text-right font-bold">{formatKg(item.quantidade_kg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
});

const VerMisturaDialog = memo(function VerMisturaDialog({
  ordem,
  filaIdx,
  filaTotal,
  oleoRec,
  onFechar,
  onAnterior,
  onProxima,
}: {
  ordem: any | null;
  filaIdx: number;
  filaTotal: number;
  oleoRec: { oleo_litros: number; base_kg: number } | null;
  onFechar: () => void;
  onAnterior: () => void;
  onProxima: () => void;
}) {
  const nBateladas = useMemo(() => {
    if (!ordem?.tamanho_batelada || ordem.tamanho_batelada <= 0) return null;
    return ordem.quantidade / ordem.tamanho_batelada;
  }, [ordem?.quantidade, ordem?.tamanho_batelada]);

  const fmtBat = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const obsItems = useMemo(() => parseObsItems(ordem?.obs ?? null), [ordem?.obs]);

  const linhas = useMemo(() => {
    if (!ordem?.obs) return [] as { qty: number | null; mp: string }[];
    if (obsItems) return obsItems as { qty: number | null; mp: string }[];
    return [{ qty: null, mp: ordem.obs as string }];
  }, [ordem?.obs, obsItems]);

  return (
    <Dialog open={!!ordem} onOpenChange={(open) => { if (!open) onFechar(); }}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{ordem?.produto}</DialogTitle>
          <DialogDescription asChild>
            <div className="text-left space-y-0.5 text-sm text-muted-foreground">
              <div>Lote {ordem?.lote} · {formatKg(ordem?.quantidade ?? 0)} kg{ordem?.linha ? ` · Linha ${ordem.linha}` : ''}</div>
              {nBateladas !== null && (
                <div className="font-medium text-foreground">
                  {fmtBat(nBateladas)} batelada{nBateladas !== 1 ? "s" : ""} de {formatKg(ordem.tamanho_batelada)} kg
                  {" = "}{formatKg(ordem.quantidade)} kg
                </div>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-800 px-3 py-2 text-sm text-blue-800 dark:text-blue-300">
          👁 Visualização — OP ainda não iniciada · {filaIdx + 1}ª na fila da Linha {ordem?.linha}
        </div>

        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {linhas.length > 0 && (
            <div className="flex overflow-hidden rounded-lg border border-border">
              <div className="w-1 shrink-0 bg-amber-400 dark:bg-amber-500 rounded-l-lg" />
              <div className="flex-1 px-3 py-2 space-y-1.5">
                <p className="flex items-center gap-1 text-[11px] font-medium tracking-widest uppercase text-amber-600 dark:text-amber-400">
                  <FlaskConical className="h-3 w-3 shrink-0" />
                  Adições para Mistura
                </p>
                {obsItems ? (
                  <ul className="space-y-0.5">
                    {linhas.map((item, idx) => (
                      <li key={idx} className="flex items-baseline gap-2 text-sm">
                        {item.qty !== null && (
                          <span className="font-medium text-amber-500 dark:text-amber-400">{item.qty}×</span>
                        )}
                        <span className="text-foreground">{item.mp}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-foreground whitespace-pre-wrap">{ordem?.obs}</p>
                )}
              </div>
            </div>
          )}

          {(ordem?.orientacoes || oleoRec) && (
            <div className="rounded-lg border-2 border-green-700 bg-green-600 px-3 py-2 space-y-1 shadow-md">
              <p className="text-xs font-extrabold text-white uppercase tracking-widest">📋 Orientações de Produção</p>
              {ordem?.orientacoes && (
                <p className="text-sm font-bold text-white whitespace-pre-wrap">{ordem.orientacoes}</p>
              )}
              {oleoRec && (
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Droplet className="h-3.5 w-3.5 shrink-0" />
                  Óleo: {fmtL(oleoRec.oleo_litros)} L / {oleoRec.base_kg} kg → {calcOleoOP(oleoRec.oleo_litros, oleoRec.base_kg, ordem?.quantidade ?? 0)} L nesta OP
                </p>
              )}
            </div>
          )}

          {!ordem?.obs && !ordem?.orientacoes && !oleoRec && (
            <p className="text-sm text-muted-foreground text-center py-4">
              Sem orientação de mistura nesta OP.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2 border-t">
          <div className="flex-1 flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={onAnterior} disabled={filaIdx === 0} className="h-8 px-2">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-xs text-muted-foreground">{filaIdx + 1} / {filaTotal}</span>
            <Button variant="ghost" size="sm" onClick={onProxima} disabled={filaIdx >= filaTotal - 1} className="h-8 px-2">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button variant="outline" onClick={onFechar}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

function fmtL(n: number) {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}
function calcOleoOP(oleo_litros: number, base_kg: number, quantidade: number) {
  if (!base_kg) return '—';
  return fmtL((oleo_litros * quantidade) / base_kg);
}

const OrdemFilaCard = memo(function OrdemFilaCard({
  ordem,
  index,
  kgHoje,
  emLinha,
  oleoRec,
  onIniciar,
  onVerFormula,
  onVerMistura,
}: {
  ordem: any;
  index: number;
  kgHoje: number;
  emLinha: any;
  oleoRec: { oleo_litros: number; base_kg: number } | null;
  onIniciar: (o: any) => void;
  onVerFormula: (o: any) => void;
  onVerMistura: (idx: number) => void;
}) {
  const deveMisturarNaLinha = ordem.requer_mistura === false;
  return (
    <div className={`rounded-lg border p-3 space-y-2 cursor-pointer hover:bg-muted/40 transition-colors ${ordem.data_reprovacao ? 'bg-red-50 dark:bg-red-950/30 border-red-400 dark:border-red-700' : 'bg-card'}`}>
      <div className="flex items-center gap-3" onClick={() => onVerFormula(ordem)}>
        <div className="flex items-center justify-center h-8 w-8 rounded-full bg-muted text-muted-foreground font-bold text-sm shrink-0">
          {index + 1}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-medium truncate">{ordem.produto}</span>
            {aindaEmPesagem(ordem) && (
              <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap">Em pesagem</span>
            )}
            {ordem.data_reprovacao && (
              <span className="rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap">Reprocesso</span>
            )}
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
            Lote {ordem.lote} · {formatKg(ordem.quantidade)} kg
            {ordem.tamanho_batelada > 0 && (
              <> · {Math.round(ordem.quantidade / ordem.tamanho_batelada)} bat.</>
            )}
            <MarcaBadge marca={ordem.marca} size="sm" />
          </div>
          {kgHoje > 0 && (
            <div className="text-xs text-primary font-medium mt-0.5">
              {formatKg(kgHoje)} kg produzidos hoje
            </div>
          )}
          {ordem.data_reprovacao && ordem.motivo_reprovacao && (
            <div className="text-xs text-red-700 dark:text-red-400 mt-0.5 truncate">✖ {ordem.motivo_reprovacao}</div>
          )}
          {deveMisturarNaLinha && (
            <div className="space-y-0.5 mt-0.5">
              <div className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                <RefreshCw className="h-3 w-3 shrink-0" />
                Misturar na linha
                {oleoRec && (
                  <span className="text-muted-foreground font-normal">
                    {" · "}{calcOleoOP(oleoRec.oleo_litros, oleoRec.base_kg, ordem.quantidade)} L de óleo
                  </span>
                )}
              </div>
              {LINHAS_COM_SEPARACAO.includes(Number(ordem.linha)) && ordem.quantidade > QTD_MINIMA_SEPARACAO_KG && (
                ordem.separado_linha_em ? (
                  <div className="flex items-center gap-1 text-[11px] text-green-600 dark:text-green-400 font-medium">
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    Material separado ✓
                  </div>
                ) : (
                  <div className="text-[11px] text-muted-foreground">Aguardando separação</div>
                )
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onVerMistura(index)}
            className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
            title="Ver mistura"
          >
            <Eye className="h-4 w-4" />
          </Button>
          {!emLinha && (
            <Button variant="outline" onClick={() => onIniciar(ordem)} className="shrink-0 min-h-[44px] sm:min-h-0 sm:h-8 px-3 text-sm">
              <Play className="mr-1.5 h-4 w-4 sm:h-3 sm:w-3" />
              Iniciar
            </Button>
          )}
        </div>
      </div>

    </div>
  );
});

// OP liberada pelo gestor que ainda está na balança
const aindaEmPesagem = (o: any) => o?.status === "pendente" || o?.status === "em_pesagem";
// OP que a linha está produzindo (normal ou ainda em pesagem)
const isEmLinha = (o: any) => !o?.finalizacao_pendente && (o?.status === "em_linha" || (o?.linha_iniciada && aindaEmPesagem(o)));

const MOTIVOS: Record<string, string> = {
  manutencao: "Manutenção",
  sem_material: "Sem Material",
  problema_processo: "Problemas de Processo",
  falta_energia: "Falta de Energia",
  reuniao: "Reunião",
  outros: "Outros",
};

interface PainelLinhaProps {
  linha: number;
}

export default function PainelLinha({ linha }: PainelLinhaProps) {
  const today = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const [ordens, setOrdens] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [oleo, setOleo] = useState<Record<string, { oleo_litros: number; base_kg: number }>>({});
  // kg produzidos hoje por ordem (para exibir nos cards de fila)
  const [kgHoje, setKgHoje] = useState<Record<string, number>>({});

  // Etapa 1 — registrar hora início
  const [hhInicio, setHhInicio] = useState("");
  const [mmInicio, setMmInicio] = useState("");
  const [savingInicio, setSavingInicio] = useState(false);

  // Etapa 2 — form inline de conclusão
  const [horaFim, setHoraFim] = useState("");
  const [hhFim, setHhFim] = useState("");
  const [mmFim, setMmFim] = useState("");
  const [prodItems, setProdItems] = useState([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
  const [obsLinha, setObsLinha] = useState("");
  const [savingDia, setSavingDia] = useState(false);

  // Fluxo "Deixar secando / finalizar depois"
  const [secandoConfirmOpen, setSecandoConfirmOpen] = useState(false);
  const [secandoObs, setSecandoObs] = useState('');
  const [savingSecando, setSavingSecando] = useState(false);
  const [ordemFinalizando, setOrdemFinalizando] = useState<any | null>(null);
  const [finalizHhFim, setFinalizHhFim] = useState('');
  const [finalizMmFim, setFinalizMmFim] = useState('');
  const [finalizHoraFim, setFinalizHoraFim] = useState('');
  const [finalizProdItems, setFinalizProdItems] = useState([{ qty: '', peso: '' }, { qty: '', peso: '' }]);
  const [finalizObsLinha, setFinalizObsLinha] = useState('');
  const [savingFinaliz, setSavingFinaliz] = useState(false);

  useEffect(() => {
    const h = parseInt(hhFim, 10);
    const m = parseInt(mmFim, 10);
    if (!isNaN(h) && !isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      setHoraFim(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    } else {
      setHoraFim('');
    }
  }, [hhFim, mmFim]);

  useEffect(() => {
    const h = parseInt(finalizHhFim, 10);
    const m = parseInt(finalizMmFim, 10);
    if (!isNaN(h) && !isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59)
      setFinalizHoraFim(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);
    else setFinalizHoraFim('');
  }, [finalizHhFim, finalizMmFim]);

  useEffect(() => {
    if (!ordemFinalizando) return;
    setFinalizHhFim('');
    setFinalizMmFim('');
    setFinalizHoraFim('');
    setFinalizProdItems([{ qty: '', peso: '' }, { qty: '', peso: '' }]);
    setFinalizObsLinha('');
  }, [ordemFinalizando?.id]);

  // Temperaturas de Processo
  const [tempOpen, setTempOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [tempValues, setTempValues] = useState({ zona1: "", zona2: "", zona3: "", zona9: "", zona10: "", zona12: "", rpm: "" });
  const [savingTemp, setSavingTemp] = useState(false);

  const [opExpandida, setOpExpandida] = useState(true);

  const [ordemFormula, setOrdemFormula] = useState<any | null>(null);
  const handleVerFormula = useCallback((o: any) => setOrdemFormula(o), []);
  const [verMisturaIdx, setVerMisturaIdx] = useState<number | null>(null);

  // Paradas
  const { paradas, fetchParadas } = useParadasLinha(linha, today);
  const [paradaOpen, setParadaOpen] = useState(false);
  const [paradaMotivo, setParadaMotivo] = useState("manutencao");
  const [paradaInicio, setParadaInicio] = useState("");
  const [paradaFim, setParadaFim] = useState("");
  const [savingParada, setSavingParada] = useState(false);
  const [paradasListOpen, setParadasListOpen] = useState(false);

  const emLinha = useMemo(() => ordens.find((o) => isEmLinha(o)), [ordens]);
  const emAberto = useMemo(() => ordens.filter((o) => !isEmLinha(o) && !o.finalizacao_pendente), [ordens]);
  const emSecando = useMemo(() => ordens.filter((o) => o.status === "em_linha" && o.finalizacao_pendente), [ordens]);

  const { itens, loading: loadingFormula } = useFormula(
    emLinha?.formula_id ?? null,
    emLinha?.tamanho_batelada ?? null
  );

  const { registros, fetchRegistros } = useRegistrosDiariosOrdem(emLinha?.id ?? null);

  // Reset inline form when order changes
  useEffect(() => {
    setHhInicio("");
    setMmInicio("");
    setHhFim("");
    setMmFim("");
    setProdItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
    setObsLinha("");
    const t = emLinha?.temperaturas as Record<string, number | null> | null | undefined;
    setTempValues({
      zona1: t?.zona1 != null ? String(t.zona1) : "",
      zona2: t?.zona2 != null ? String(t.zona2) : "",
      zona3: t?.zona3 != null ? String(t.zona3) : "",
      zona9: t?.zona9 != null ? String(t.zona9) : "",
      zona10: t?.zona10 != null ? String(t.zona10) : "",
      zona12: t?.zona12 != null ? String(t.zona12) : "",
      rpm: t?.rpm != null ? String(t.rpm) : "",
    });
  }, [emLinha?.id]);

  const fetchOrdens = useCallback(async () => {
    const { data: allData } = await supabase
      .from("ordens")
      .select("id, produto, lote, quantidade, quantidade_real, status, posicao, linha, formula_id, tamanho_batelada, obs, orientacoes, obs_laboratorio, marca, requer_mistura, data_programacao, hora_inicio, hora_fim, temperaturas, obs_carga_extra, liberada_linha, linha_iniciada, separado_linha_em, separado_linha_por, finalizacao_pendente, finalizacao_pendente_em")
      .eq("linha", linha)
      .or("status.in.(em_linha,aguardando_linha),and(liberada_linha.eq.true,status.in.(pendente,em_pesagem))")
      .order("data_programacao", { ascending: true })
      .order("posicao", { ascending: true, nullsFirst: false });

    const emLinhaData = (allData ?? []).filter((o: any) => isEmLinha(o));
    const aguardandoData = (allData ?? []).filter((o: any) => !isEmLinha(o));

    const allIds = (allData ?? []).map((o: any) => o.id);
    const hasRegHoje = new Set<string>();
    const kgMap: Record<string, number> = {};

    if (allIds.length > 0) {
      const { data: regsHoje } = await (supabase as any)
        .from("registros_diarios")
        .select("ordem_id, registro_producao")
        .in("ordem_id", allIds)
        .eq("data", today);

      (regsHoje ?? []).forEach((r: any) => {
        hasRegHoje.add(r.ordem_id);
        const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
        kgMap[r.ordem_id] = (kgMap[r.ordem_id] || 0) +
          items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
      });
    }

    const emLinhaFiltradas = (emLinhaData ?? []);

    const combinadas = [...emLinhaFiltradas, ...(aguardandoData ?? [])];
    const ordenadas = [...combinadas].sort((a: any, b: any) => {
      if (isEmLinha(a) && !isEmLinha(b)) return -1;
      if (isEmLinha(b) && !isEmLinha(a)) return 1;
      return 0;
    });
    setOrdens(ordenadas);
    setKgHoje(kgMap);

    // Buscar referências de óleo para todos os formula_ids desta linha
    const formulaIds = [...new Set(ordenadas.map((o: any) => o.formula_id).filter(Boolean))];
    if (formulaIds.length > 0) {
      const { data: oleoData } = await (supabase as any)
        .from('oleo_mistura')
        .select('formula_id, oleo_litros, base_kg')
        .in('formula_id', formulaIds);
      const oleoMap: Record<string, { oleo_litros: number; base_kg: number }> = {};
      (oleoData ?? []).forEach((r: any) => { oleoMap[r.formula_id] = { oleo_litros: r.oleo_litros, base_kg: r.base_kg }; });
      setOleo(oleoMap);
    } else {
      setOleo({});
    }

    setLoading(false);
  }, [linha]);

  useEffect(() => { fetchOrdens(); }, [fetchOrdens]);

  const linhaIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    linhaIdsRef.current = new Set(ordens.map((o: any) => o.id));
  }, [ordens]);

  const linhaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOrdensRealtimeSubscription(
    (payload) => {
      if (payload.type === 'RESYNC') {
        if (linhaDebounceRef.current) clearTimeout(linhaDebounceRef.current);
        fetchOrdens();
        return;
      }
      if (linhaDebounceRef.current) clearTimeout(linhaDebounceRef.current);
      linhaDebounceRef.current = setTimeout(() => fetchOrdens(), 1500);
    },
    (payload) => {
      if (payload.eventType === 'DELETE') return true;
      const id = payload.new?.id ?? payload.old?.id;
      return payload.new?.linha == linha || linhaIdsRef.current.has(id);
    },
  );

  const iniciarOrdem = useCallback(async (ordem: any) => {
    const pesando = aindaEmPesagem(ordem);
    // Se ainda está na balança, só marca que a linha iniciou (a OP continua em pesagem)
    const payload: any = pesando ? { linha_iniciada: true } : { status: "em_linha" };
    const { error } = await supabase.from("ordens").update(payload).eq("id", ordem.id);

    if (error) {
      toast({ title: "Erro ao iniciar ordem", description: error.message, variant: "destructive" });
      return;
    }

    if (!pesando) {
      supabase.from("historico").insert({
        ordem_id: ordem.id,
        status_anterior: "aguardando_linha",
        status_novo: "em_linha",
      });
    }

    setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, ...payload } : o));
  }, []);

  const voltarInicioLinha = async (ordem: any) => {
    const pesando = aindaEmPesagem(ordem);
    const payload: any = pesando ? { linha_iniciada: false } : { status: "aguardando_linha" };
    const { error } = await supabase.from("ordens").update(payload).eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao voltar", description: error.message, variant: "destructive" });
      return;
    }
    if (!pesando) {
      supabase.from("historico").insert({
        ordem_id: ordem.id,
        status_anterior: "em_linha",
        status_novo: "aguardando_linha",
      });
    }
    setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, ...payload } : o));
    toast({ title: "OP voltou para a fila da linha" });
  };

  const salvarInicio = async () => {
    if (!emLinha) return;
    const h = parseInt(hhInicio.replace(/\D/g, ''), 10);
    const m = parseInt(mmInicio.replace(/\D/g, ''), 10);
    if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      toast({ title: "Hora inválida", description: "Hora 00–23 e minuto 00–59.", variant: "destructive" });
      return;
    }
    const hora = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    setSavingInicio(true);
    const { error } = await supabase.from("ordens").update({ hora_inicio: hora } as any).eq("id", emLinha.id);
    setSavingInicio(false);
    if (error) { toast({ title: "Erro ao salvar início", description: error.message, variant: "destructive" }); return; }
    setOrdens((prev) => prev.map((o) => o.id === emLinha.id ? { ...o, hora_inicio: hora } : o));
    toast({ title: "Hora de início registrada" });
  };

  const salvarTemperaturas = async () => {
    if (!emLinha) return;
    setSavingTemp(true);
    const parse = (v: string) => { const n = parseFloat(v.replace(",", ".")); return isNaN(n) ? null : n; };
    const payload = {
      zona1: parse(tempValues.zona1),
      zona2: parse(tempValues.zona2),
      zona3: parse(tempValues.zona3),
      zona9: parse(tempValues.zona9),
      zona10: parse(tempValues.zona10),
      zona12: parse(tempValues.zona12),
      rpm: parse(tempValues.rpm),
    };
    const { error } = await (supabase as any).from("ordens").update({ temperaturas: payload }).eq("id", emLinha.id);
    setSavingTemp(false);
    if (error) {
      toast({ title: "Erro ao salvar temperaturas", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Temperaturas salvas" });
    }
  };

  const salvarDia = async () => {
    if (!emLinha) return;
    if (!horaFim) {
      toast({ title: "Informe a hora de fim", variant: "destructive" });
      return;
    }
    const filledItems = prodItems.filter((r) => r.qty.trim() || r.peso.trim());
    if (filledItems.length === 0) {
      toast({ title: "Informe pelo menos um registro de produção", variant: "destructive" });
      return;
    }
    setSavingDia(true);

    const { error: errReg } = await (supabase as any).from("registros_diarios").insert({
      ordem_id: emLinha.id,
      data: today,
      hora_inicio: emLinha.hora_inicio ?? null,
      hora_fim: horaFim,
      registro_producao: filledItems.map((r) => ({
        qty: parseInt(r.qty) || 0,
        peso: parseFloat(r.peso.replace(",", ".")) || 0,
      })),
    });

    if (errReg) {
      toast({ title: "Erro ao salvar registro do dia", description: errReg.message, variant: "destructive" });
      setSavingDia(false);
      return;
    }

    const proximaData = proximoDiaUtil(today);
    try {
      await avancarOPNaFrenteDoDia(emLinha.id, linha, proximaData, emLinha.posicao ?? null);
    } catch (errUpdate: any) {
      setSavingDia(false);
      toast({ title: "Registro salvo, mas erro ao avançar data", description: errUpdate?.message ?? "Erro desconhecido", variant: "destructive" });
      return;
    }
    await supabase.from("ordens").update({ hora_inicio: null } as any).eq("id", emLinha.id);

    setOrdens((prev) => prev.map((o) => o.id === emLinha.id
      ? { ...o, hora_inicio: null, data_programacao: proximaData, posicao: emLinha.posicao ?? 9_999 }
      : o
    ));

    setSavingDia(false);
    setHhFim("");
    setMmFim("");
    setProdItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
    setObsLinha("");
    await Promise.all([fetchRegistros(), fetchOrdens()]);
    toast({ title: "Dia salvo! OP continua em andamento amanhã." });
  };

  const concluirOrdem = async (ordemId: string) => {
    if (emLinha && aindaEmPesagem(emLinha)) {
      toast({
        title: "A pesagem ainda não terminou",
        description: "Use Salvar Dia. A OP só pode ser concluída depois que a balança concluir a pesagem.",
        variant: "destructive",
      });
      return;
    }
    if (!horaFim) {
      toast({ title: "Informe a hora de fim antes de concluir", variant: "destructive" });
      return;
    }
    const filledItems = prodItems.filter((r) => r.qty.trim() || r.peso.trim());
    if (filledItems.length === 0) {
      toast({ title: "Informe pelo menos um registro de produção", variant: "destructive" });
      return;
    }

    // Salva registro do último dia
    const { error: errReg } = await (supabase as any).from("registros_diarios").insert({
      ordem_id: ordemId,
      data: today,
      hora_inicio: emLinha?.hora_inicio ?? null,
      hora_fim: horaFim,
      registro_producao: filledItems.map((r) => ({
        qty: parseInt(r.qty) || 0,
        peso: parseFloat(r.peso.replace(",", ".")) || 0,
      })),
    });
    if (errReg) {
      toast({ title: "Erro ao salvar registro de produção", description: errReg.message, variant: "destructive" });
      return;
    }

    // Calcula quantidade_real somando todos os registros_diarios
    const { data: todosRegistros } = await (supabase as any)
      .from("registros_diarios")
      .select("registro_producao")
      .eq("ordem_id", ordemId);

    let quantidadeReal = 0;
    (todosRegistros ?? []).forEach((r: any) => {
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      items.forEach((it: any) => { quantidadeReal += (it.qty || 0) * (it.peso || 0); });
    });

    const { error } = await supabase
      .from("ordens")
      .update({
        status: "aguardando_liberacao",
        hora_fim: horaFim,
        hora_inicio: null,
        obs_linha: obsLinha.trim() || null,
        motivo_reprovacao: null,
        ...(quantidadeReal > 0 ? { quantidade_real: quantidadeReal } : {}),
      } as any)
      .eq("id", ordemId);

    if (error) {
      toast({ title: "Erro ao concluir ordem", description: error.message, variant: "destructive" });
      return;
    }

    supabase.from("historico").insert({
      ordem_id: ordemId,
      status_anterior: "em_linha",
      status_novo: "aguardando_liberacao",
    });

    setOrdens((prev) => prev.filter((o) => o.id !== ordemId));
    toast({ title: "Ordem concluída com sucesso" });
  };

  const salvarParada = async () => {
    if (!paradaInicio || !paradaFim) {
      toast({ title: "Preencha hora início e hora fim", variant: "destructive" });
      return;
    }
    if (paradaFim <= paradaInicio) {
      toast({ title: "Hora fim deve ser após hora início", variant: "destructive" });
      return;
    }
    setSavingParada(true);
    const { error } = await supabase.from("paradas").insert({
      linha,
      data: today,
      motivo: paradaMotivo,
      hora_inicio: paradaInicio,
      hora_fim: paradaFim,
    });
    setSavingParada(false);
    if (error) {
      toast({ title: "Erro ao salvar parada", description: error.message, variant: "destructive" });
      return;
    }
    setParadaOpen(false);
    setParadaInicio("");
    setParadaFim("");
    setParadaMotivo("manutencao");
    toast({ title: "Parada registrada" });
  };

  const excluirParada = async (id: string) => {
    if (!window.confirm("Deseja excluir esta parada?")) return;
    const { error } = await supabase.from("paradas").delete().eq("id", id);
    if (error) toast({ title: "Erro ao excluir parada", description: error.message, variant: "destructive" });
    else await fetchParadas();
  };

  const excluirRegistro = async (id: string) => {
    if (!window.confirm("Deseja excluir este registro do dia?")) return;
    const { error } = await (supabase as any).from("registros_diarios").delete().eq("id", id);
    if (error) toast({ title: "Erro ao excluir registro", description: error.message, variant: "destructive" });
    else await Promise.all([fetchRegistros(), fetchOrdens()]);
  };

  const deixarSecando = async () => {
    if (!emLinha) return;
    setSavingSecando(true);
    const agora = new Date().toISOString();
    const { error } = await (supabase as any).from('ordens').update({
      finalizacao_pendente: true,
      finalizacao_pendente_em: agora,
    }).eq('id', emLinha.id);
    if (error) {
      toast({ title: 'Erro ao registrar', description: error.message, variant: 'destructive' });
      setSavingSecando(false);
      return;
    }
    await (supabase as any).from('historico').insert({
      ordem_id: emLinha.id,
      status_anterior: 'em_linha',
      status_novo: 'em_linha',
      observacao: `OP deixada para finalizar depois${secandoObs.trim() ? ': ' + secandoObs.trim() : ''}`,
    });
    setOrdens((prev) => prev.map((o) => o.id === emLinha.id ? { ...o, finalizacao_pendente: true, finalizacao_pendente_em: agora } : o));
    setSavingSecando(false);
    setSecandoConfirmOpen(false);
    setSecandoObs('');
    toast({ title: 'OP marcada para finalizar depois', description: 'A próxima OP da fila pode ser iniciada.' });
  };

  const voltarProducao = async (ordem: any) => {
    const { error } = await (supabase as any).from('ordens').update({
      finalizacao_pendente: false,
      finalizacao_pendente_em: null,
    }).eq('id', ordem.id);
    if (error) {
      toast({ title: 'Erro', description: error.message, variant: 'destructive' });
      return;
    }
    setOrdens((prev) => prev.map((o) => o.id === ordem.id ? { ...o, finalizacao_pendente: false, finalizacao_pendente_em: null } : o));
    if (ordemFinalizando?.id === ordem.id) setOrdemFinalizando(null);
    toast({ title: 'OP voltou para produção' });
  };

  const concluirOrdemSecando = async () => {
    if (!ordemFinalizando) return;
    if (!finalizHoraFim) {
      toast({ title: 'Informe a hora de fim antes de concluir', variant: 'destructive' });
      return;
    }
    const filledItems = finalizProdItems.filter((r) => r.qty.trim() || r.peso.trim());
    if (filledItems.length === 0) {
      toast({ title: 'Informe pelo menos um registro de produção', variant: 'destructive' });
      return;
    }
    setSavingFinaliz(true);
    const { error: errReg } = await (supabase as any).from('registros_diarios').insert({
      ordem_id: ordemFinalizando.id,
      data: today,
      hora_inicio: ordemFinalizando.hora_inicio ?? null,
      hora_fim: finalizHoraFim,
      registro_producao: filledItems.map((r) => ({
        qty: parseInt(r.qty) || 0,
        peso: parseFloat(r.peso.replace(',', '.')) || 0,
      })),
    });
    if (errReg) {
      toast({ title: 'Erro ao salvar registro de produção', description: errReg.message, variant: 'destructive' });
      setSavingFinaliz(false);
      return;
    }
    const { data: todosRegistros } = await (supabase as any)
      .from('registros_diarios')
      .select('registro_producao')
      .eq('ordem_id', ordemFinalizando.id);
    let quantidadeReal = 0;
    (todosRegistros ?? []).forEach((r: any) => {
      const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
      items.forEach((it: any) => { quantidadeReal += (it.qty || 0) * (it.peso || 0); });
    });
    const { error } = await supabase.from('ordens').update({
      status: 'aguardando_liberacao',
      hora_fim: finalizHoraFim,
      hora_inicio: null,
      obs_linha: finalizObsLinha.trim() || null,
      motivo_reprovacao: null,
      finalizacao_pendente: false,
      finalizacao_pendente_em: null,
      ...(quantidadeReal > 0 ? { quantidade_real: quantidadeReal } : {}),
    } as any).eq('id', ordemFinalizando.id);
    setSavingFinaliz(false);
    if (error) {
      toast({ title: 'Erro ao concluir ordem', description: error.message, variant: 'destructive' });
      return;
    }
    await (supabase as any).from('historico').insert({
      ordem_id: ordemFinalizando.id,
      status_anterior: 'em_linha',
      status_novo: 'aguardando_liberacao',
    });
    setOrdens((prev) => prev.filter((o) => o.id !== ordemFinalizando.id));
    setOrdemFinalizando(null);
    toast({ title: 'Ordem concluída com sucesso' });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-2.5 w-full pb-16">

      {/* Ordem atual em linha */}
      {emLinha ? (
        <>
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <Factory className="h-4 w-4 text-primary shrink-0" />
              <span className="text-sm font-semibold text-muted-foreground shrink-0">Linha {linha}</span>
              <span className="text-muted-foreground/40 shrink-0">·</span>
              <StatusBadge status="em_linha" />
              {aindaEmPesagem(emLinha) && (
                <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-xs font-semibold whitespace-nowrap">Em pesagem</span>
              )}
              {emLinha.requer_mistura === false && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 px-2 py-0.5 text-xs font-semibold whitespace-nowrap">
                  <RefreshCw className="h-3 w-3" />Misturado na linha
                </span>
              )}
            </div>
            <span className="text-sm text-muted-foreground shrink-0">Lote {emLinha.lote}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="outline" onClick={() => setParadaOpen(true)} className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 text-xs gap-1 text-red-600 border-red-300 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:border-red-700 dark:hover:bg-red-950/30">
                <PauseCircle className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden xs:inline">Nova Parada</span>
                <span className="xs:hidden">Parada</span>
              </Button>
              <Button variant="outline" onClick={() => setParadasListOpen(true)} className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 text-xs gap-1">
                <ClipboardList className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden xs:inline">Paradas do Dia</span>
                <span className="xs:hidden">Paradas</span>
                {paradas.length > 0 && (
                  <span className="ml-0.5 bg-orange-100 text-orange-700 rounded-full px-1.5 text-[10px] font-semibold">{paradas.length}</span>
                )}
              </Button>
            </div>
          </div>

          <div style={registros.some(r => r.reprovado) ? { background: '#fee2e2', borderColor: '#fca5a5' } : {}} className={`max-w-2xl mx-auto w-full rounded-xl border-2 p-3 sm:p-4 space-y-2.5 ${registros.some(r => r.reprovado) ? 'border-red-400' : 'bg-card border-status-line/40'}`}>
            <div className="flex items-baseline gap-3 flex-wrap">
              <div className="text-xl font-bold leading-tight">{emLinha.produto}</div>
              <MarcaBadge marca={emLinha.marca} />
              <div className="ml-auto flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSecandoConfirmOpen(true)}
                  className="flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 rounded-md border border-red-300 dark:border-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 px-2 py-1 transition-colors"
                >
                  <Clock className="h-3.5 w-3.5" />
                  Finalizar depois
                </button>
                <button
                  type="button"
                  onClick={() => setOpExpandida((v) => !v)}
                  className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground rounded-md border px-2 py-1 transition-colors"
                >
                  {opExpandida ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  {opExpandida ? "Minimizar" : "Expandir"}
                </button>
              </div>
            </div>

          <div className="text-3xl font-extrabold text-primary">
            {formatKg(emLinha.quantidade)}{" "}
            <span className="text-lg font-semibold text-muted-foreground">kg</span>
          </div>

          {emLinha.tamanho_batelada > 0 && (
            <div className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              <Layers className="h-4 w-4 shrink-0" />
              <span>
                <span className="text-foreground font-bold">
                  {Math.round(emLinha.quantidade / emLinha.tamanho_batelada)}
                </span>{" "}
                batelada{Math.round(emLinha.quantidade / emLinha.tamanho_batelada) !== 1 ? "s" : ""} de{" "}
                <span className="text-foreground font-bold">{formatKg(emLinha.tamanho_batelada)} kg</span> cada
              </span>
            </div>
          )}

          {opExpandida && (
          <>
          {emLinha.motivo_reprovacao && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 space-y-1">
              <p className="text-xs font-semibold text-red-700 uppercase tracking-wide">✖ Reprovada anteriormente</p>
              <p className="text-sm text-red-900 whitespace-pre-wrap">{emLinha.motivo_reprovacao}</p>
            </div>
          )}

          {emLinha.obs && (() => {
            const items = parseObsItems(emLinha.obs);
            return (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 space-y-1">
                <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide">⚠ Adições para Mistura</p>
                {items ? (
                  <ul className="space-y-0.5">
                    {items.map((item, i) => (
                      <li key={i} className="text-sm text-amber-900 font-mono">{formatObsLine(item)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-amber-900 whitespace-pre-wrap">{emLinha.obs}</p>
                )}
              </div>
            );
          })()}

          {(emLinha as any).obs_carga_extra && (() => {
            const items = parseObsItems((emLinha as any).obs_carga_extra);
            return (
              <div className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 space-y-1">
                <p className="text-xs font-semibold text-orange-700 uppercase tracking-wide">⚠ Mistura para carga extra</p>
                {items ? (
                  <ul className="space-y-0.5">
                    {items.map((item: any, i: number) => (
                      <li key={i} className="text-sm text-orange-900 font-mono">{formatObsLine(item)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-orange-900 whitespace-pre-wrap">{(emLinha as any).obs_carga_extra}</p>
                )}
              </div>
            );
          })()}

          {emLinha.orientacoes && (
            <div className="rounded-lg border-2 border-green-700 bg-green-600 px-3 py-2 space-y-2 shadow-md">
              <p className="text-sm font-extrabold text-white uppercase tracking-widest">📋 ORIENTAÇÕES DE PRODUÇÃO</p>
              <p className="text-base font-bold text-white whitespace-pre-wrap">{emLinha.orientacoes}</p>
            </div>
          )}

          {loadingFormula && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando fórmula...
            </div>
          )}

          {itens.length > 0 && (
            <div className="rounded-md border overflow-hidden">
              <button
                type="button"
                onClick={() => setFormulaOpen((o) => !o)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-semibold hover:bg-muted/60 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Layers className="h-4 w-4" />
                  Fórmula de pesagem ({itens.length} {itens.length === 1 ? "item" : "itens"})
                </span>
                <ChevronDown className={`h-4 w-4 transition-transform ${formulaOpen ? "rotate-180" : ""}`} />
              </button>
              {formulaOpen && (
                <div className="overflow-x-auto border-t">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-muted-foreground text-sm">
                      <tr>
                        <th className="text-left px-3 py-1.5">Seq</th>
                        <th className="text-left px-3 py-1.5">Matéria-Prima</th>
                        <th className="text-right px-3 py-1.5">Qtd (kg)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itens.map((item) => (
                        <tr key={item.id} className="border-t">
                          <td className="px-3 py-1.5 text-muted-foreground">{item.sequencia ?? "-"}</td>
                          <td className="px-3 py-1.5 font-medium">{item.materia_prima}</td>
                          <td className="px-3 py-1.5 text-right font-bold text-base">{formatKg(item.quantidade_kg)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ── Temperaturas de Processo ── */}
          <div className="rounded-lg border border-blue-200 bg-blue-50/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setTempOpen((o) => !o)}
              className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-semibold text-blue-800 hover:bg-blue-100/60 transition-colors"
            >
              <span className="flex items-center gap-2">
                <Thermometer className="h-4 w-4" />
                Temperaturas de Processo
              </span>
              <ChevronDown className={`h-4 w-4 transition-transform ${tempOpen ? "rotate-180" : ""}`} />
            </button>
            {tempOpen && (
              <div className="px-4 pb-3 pt-1 space-y-2 border-t border-blue-200">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                  {(["zona1", "zona2", "zona3", "zona9", "zona10", "zona12"] as const).map((z) => (
                    <div key={z} className="space-y-1">
                      <label className="text-xs font-medium text-blue-700 capitalize">
                        Zona {z.replace("zona", "")}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={tempValues[z]}
                        onChange={(e) => setTempValues((prev) => ({ ...prev, [z]: e.target.value.replace(/[^0-9,.]/g, "") }))}
                        placeholder="—"
                        className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  ))}
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-blue-700">RPM da rosca</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={tempValues.rpm}
                    onChange={(e) => setTempValues((prev) => ({ ...prev, rpm: e.target.value.replace(/[^0-9]/g, "") }))}
                    placeholder="—"
                    className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <Button size="sm" disabled={savingTemp} onClick={salvarTemperaturas} className="w-full">
                  {savingTemp && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Salvar Temperaturas
                </Button>
              </div>
            )}
          </div>

          {/* ── Etapa 1: registrar hora início ── */}
          {!emLinha.hora_inicio && (
            <div className="rounded-lg border-2 border-dashed border-primary/30 bg-primary/5 p-3 space-y-2">
              <p className="text-sm font-semibold text-primary">Registre o início da produção</p>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <div className="flex items-center justify-center gap-2">
                  <input
                    type="text" inputMode="numeric" maxLength={2} placeholder="HH"
                    value={hhInicio} onChange={(e) => setHhInicio(e.target.value)}
                    className="w-20 rounded-md border-2 border-input bg-background py-3 text-3xl text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="text-3xl font-bold text-muted-foreground">:</span>
                  <input
                    type="text" inputMode="numeric" maxLength={2} placeholder="MM"
                    value={mmInicio} onChange={(e) => setMmInicio(e.target.value)}
                    className="w-20 rounded-md border-2 border-input bg-background py-3 text-3xl text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => voltarInicioLinha(emLinha)}
                  className="min-h-[44px] sm:min-h-0 sm:h-8 text-sm"
                >
                  <ArrowLeft className="mr-1 h-4 w-4" />
                  Voltar
                </Button>
                <Button disabled={!hhInicio || !mmInicio || savingInicio} onClick={salvarInicio} className="flex-1 min-h-[44px] text-base">
                  {savingInicio && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Salvar Início
                </Button>
              </div>
            </div>
          )}

          {/* ── Etapa 2: concluir produção ── */}
          {emLinha.hora_inicio && (
            <div className="space-y-4">
              {/* Hora início — somente leitura */}
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Início:</span>
                <span className="font-semibold font-mono">{String(emLinha.hora_inicio).slice(0, 5)}</span>
              </div>

              {/* Hora fim */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <div className="flex items-center justify-center gap-2">
                  <input
                    type="text" inputMode="numeric" maxLength={2} placeholder="HH"
                    value={hhFim} onChange={(e) => setHhFim(e.target.value)}
                    className="w-20 rounded-md border-2 border-input bg-background py-3 text-3xl text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="text-3xl font-bold text-muted-foreground">:</span>
                  <input
                    type="text" inputMode="numeric" maxLength={2} placeholder="MM"
                    value={mmFim} onChange={(e) => setMmFim(e.target.value)}
                    className="w-20 rounded-md border-2 border-input bg-background py-3 text-3xl text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              {/* Registro de produção */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Registro de Produção</label>
                {prodItems.map((row, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.qty}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9]/g, "");
                        setProdItems((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r));
                      }}
                      placeholder="0"
                      className="w-16 sm:w-14 rounded-md border border-input bg-background px-2 py-2.5 sm:py-1.5 text-base sm:text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <span className="text-base font-semibold text-muted-foreground shrink-0">×</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.peso}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9,]/g, "");
                        setProdItems((prev) => prev.map((r, j) => j === i ? { ...r, peso: val } : r));
                      }}
                      placeholder="0,000 kg"
                      className="flex-1 sm:flex-none sm:w-32 rounded-md border border-input bg-background px-2 py-2.5 sm:py-1.5 text-base sm:text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                ))}
              </div>

              {/* Observações da linha */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Observações da Linha</label>
                <textarea
                  value={obsLinha}
                  onChange={(e) => setObsLinha(e.target.value)}
                  rows={2}
                  placeholder="Opcional"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-between items-stretch gap-4 sm:gap-10 pt-1">
                <Button
                  variant="outline"
                  disabled={savingDia}
                  onClick={salvarDia}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 sm:h-8 text-sm"
                >
                  {savingDia
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <CalendarCheck2 className="mr-2 h-4 w-4" />}
                  Salvar Dia
                </Button>
                <Button
                  className="bg-status-done hover:bg-status-done/90 text-primary-foreground w-full sm:w-auto min-h-[44px] sm:min-h-0 sm:h-8 text-sm"
                  onClick={() => setConfirmOpen(true)}
                  disabled={aindaEmPesagem(emLinha)}
                >
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  {aindaEmPesagem(emLinha) ? "Aguardando fim da pesagem" : "Concluir"}
                </Button>
              </div>
            </div>
          )}

          {/* Histórico de registros diários */}
          {registros.length > 0 && (
            <div className="space-y-2 pt-3 border-t">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Histórico de registros ({registros.length})
              </p>
              {registros.map((r) => {
                const items: any[] | null = Array.isArray(r.registro_producao) ? r.registro_producao : null;
                const filled = items?.filter((i: any) => i.qty || i.peso) ?? [];
                const total = filled.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
                const prodStr = filled.map((i: any) => `${i.qty}× ${formatKg(i.peso)} kg`).join(" + ");
                const horas = parseHoras(r.hora_inicio, r.hora_fim);
                return (
                  <div key={r.id} style={r.reprovado ? { background: '#fee2e2', borderColor: '#fca5a5' } : {}} className="rounded-lg border bg-muted/30 px-3 py-2 flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold">
                          {format(new Date(r.data + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
                        </span>
                        {r.hora_inicio && r.hora_fim && (
                          <span className="text-xs text-muted-foreground font-mono">
                            {String(r.hora_inicio).slice(0, 5)} – {String(r.hora_fim).slice(0, 5)}
                            {horas !== null && ` (${horas.toFixed(1)}h)`}
                          </span>
                        )}
                      </div>
                      {prodStr && (
                        <p className="text-sm font-mono text-foreground">
                          {prodStr}
                          {total > 0 && (
                            <span className="ml-2 text-xs font-semibold text-primary">= {formatKg(total)} kg</span>
                          )}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => excluirRegistro(r.id)}
                      className="text-muted-foreground hover:text-destructive transition-colors p-1 shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          </>
          )}

          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Concluir ordem</AlertDialogTitle>
                <AlertDialogDescription>
                  Deseja registrar a produção e marcar esta ordem como concluída?
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={() => concluirOrdem(emLinha.id)}>
                  Confirmar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={secandoConfirmOpen} onOpenChange={setSecandoConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Finalizar depois?</AlertDialogTitle>
                <AlertDialogDescription>
                  Deixar esta OP para finalizar depois? Você poderá iniciar a próxima OP.
                  <br />A OP continuará em andamento e aparecerá na seção "A finalizar".
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="px-1 py-2">
                <label className="text-sm font-medium">Observação (opcional)</label>
                <textarea
                  value={secandoObs}
                  onChange={(e) => setSecandoObs(e.target.value)}
                  rows={2}
                  placeholder="ex: material na mesa 2, secagem 2h"
                  className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={savingSecando}>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={deixarSecando} disabled={savingSecando} className="bg-orange-600 hover:bg-orange-700">
                  {savingSecando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirmar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          </div>
        </>
      ) : (
        <div className="max-w-2xl mx-auto w-full bg-card rounded-xl border p-6 text-center text-muted-foreground">
          <div className="flex items-center justify-between mb-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <Factory className="h-4 w-4 text-primary" />
              Linha {linha}
            </span>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" onClick={() => setParadaOpen(true)} className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 text-xs gap-1">
                <PauseCircle className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                Nova Parada
              </Button>
              <Button variant="outline" onClick={() => setParadasListOpen(true)} className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 text-xs gap-1">
                <ClipboardList className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                Paradas do Dia
                {paradas.length > 0 && (
                  <span className="ml-0.5 bg-orange-100 text-orange-700 rounded-full px-1.5 text-[10px] font-semibold">{paradas.length}</span>
                )}
              </Button>
            </div>
          </div>
          <p>Nenhuma ordem em andamento</p>
        </div>
      )}

      {/* Seção: OPs a finalizar (secando) */}
      {emSecando.length > 0 && (
        <div className="max-w-2xl mx-auto w-full">
          <h2 className="text-sm font-semibold text-orange-600 dark:text-orange-400 mb-3 flex items-center gap-2">
            <span>⏳ A finalizar ({emSecando.length})</span>
          </h2>
          <div className="space-y-2">
            {emSecando.map((ordem) => {
              const isAberta = ordemFinalizando?.id === ordem.id;
              const aguardandoDesde = ordem.finalizacao_pendente_em
                ? new Date(ordem.finalizacao_pendente_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                : null;
              return (
                <div key={ordem.id} className="bg-card rounded-lg border border-orange-200 dark:border-orange-800/50 p-3 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{ordem.produto}</span>
                        <MarcaBadge marca={ordem.marca} size="sm" />
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400 uppercase tracking-wide">
                          <Clock className="h-2.5 w-2.5" />A finalizar
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Lote {ordem.lote} · {formatKg(ordem.quantidade)} kg
                        {aguardandoDesde && <> · aguardando desde {aguardandoDesde}</>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!!emLinha}
                        title={emLinha ? 'Finalize ou use "Finalizar depois" na OP atual primeiro' : undefined}
                        onClick={() => setOrdemFinalizando(isAberta ? null : ordem)}
                        className="h-8 px-3 text-xs"
                      >
                        {isAberta ? 'Fechar' : 'Abrir para finalizar'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!!emLinha}
                        title={emLinha ? 'Finalize ou use "Finalizar depois" na OP atual primeiro' : undefined}
                        onClick={() => voltarProducao(ordem)}
                        className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        Voltar produção
                      </Button>
                    </div>
                  </div>

                  {/* Form de finalização expandido */}
                  {isAberta && (
                    <div className="border-t pt-3 space-y-4">
                      {/* hora_inicio somente leitura se existir */}
                      {ordem.hora_inicio && (
                        <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                          <span className="text-muted-foreground">Início:</span>
                          <span className="font-semibold font-mono">{String(ordem.hora_inicio).slice(0, 5)}</span>
                        </div>
                      )}

                      {/* Hora fim */}
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium">Hora Fim</label>
                        <div className="flex items-center justify-center gap-2">
                          <input
                            type="text" inputMode="numeric" maxLength={2} placeholder="HH"
                            value={finalizHhFim} onChange={(e) => setFinalizHhFim(e.target.value)}
                            className="w-20 rounded-md border-2 border-input bg-background py-3 text-3xl text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                          <span className="text-3xl font-bold text-muted-foreground">:</span>
                          <input
                            type="text" inputMode="numeric" maxLength={2} placeholder="MM"
                            value={finalizMmFim} onChange={(e) => setFinalizMmFim(e.target.value)}
                            className="w-20 rounded-md border-2 border-input bg-background py-3 text-3xl text-center font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                      </div>

                      {/* Registros de produção */}
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Registro de Produção</label>
                        {finalizProdItems.map((row, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <input
                              type="text" inputMode="numeric"
                              value={row.qty}
                              onChange={(e) => {
                                const val = e.target.value.replace(/[^0-9]/g, '');
                                setFinalizProdItems((prev) => prev.map((r, j) => j === i ? { ...r, qty: val } : r));
                              }}
                              placeholder="0"
                              className="w-16 sm:w-14 rounded-md border border-input bg-background px-2 py-2.5 sm:py-1.5 text-base sm:text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                            <span className="text-base font-semibold text-muted-foreground shrink-0">×</span>
                            <input
                              type="text" inputMode="decimal"
                              value={row.peso}
                              onChange={(e) => {
                                const val = e.target.value.replace(/[^0-9,]/g, '');
                                setFinalizProdItems((prev) => prev.map((r, j) => j === i ? { ...r, peso: val } : r));
                              }}
                              placeholder="0,000 kg"
                              className="flex-1 sm:flex-none sm:w-32 rounded-md border border-input bg-background px-2 py-2.5 sm:py-1.5 text-base sm:text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Observações */}
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium">Observações da Linha</label>
                        <textarea
                          value={finalizObsLinha}
                          onChange={(e) => setFinalizObsLinha(e.target.value)}
                          rows={2}
                          placeholder="Opcional"
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                        />
                      </div>

                      <Button
                        className="bg-status-done hover:bg-status-done/90 text-primary-foreground w-full min-h-[44px] sm:min-h-0 sm:h-9 text-sm"
                        onClick={concluirOrdemSecando}
                        disabled={savingFinaliz}
                      >
                        {savingFinaliz && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        Concluir finalização
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Próximas ordens */}
      {emAberto.length > 0 && (
        <div className="max-w-2xl mx-auto w-full">
          <h2 className="text-sm font-semibold text-muted-foreground mb-3">Próximas ordens</h2>
          <div className="space-y-2">
            {emAberto.map((ordem, i) => (
              <OrdemFilaCard
                key={ordem.id}
                ordem={ordem}
                index={i}
                kgHoje={kgHoje[ordem.id] ?? 0}
                emLinha={emLinha}
                oleoRec={ordem.formula_id ? (oleo[ordem.formula_id] ?? null) : null}
                onIniciar={iniciarOrdem}
                onVerFormula={handleVerFormula}
                onVerMistura={setVerMisturaIdx}
              />
            ))}
          </div>
        </div>
      )}

      <FormulaViewDialog ordem={ordemFormula} onClose={() => setOrdemFormula(null)} />

      {/* ── Dialog: Ver Mistura (read-only) ──────────────────────────────── */}
      <VerMisturaDialog
        ordem={verMisturaIdx !== null ? (emAberto[verMisturaIdx] ?? null) : null}
        filaIdx={verMisturaIdx ?? 0}
        filaTotal={emAberto.length}
        oleoRec={verMisturaIdx !== null && emAberto[verMisturaIdx]?.formula_id ? (oleo[emAberto[verMisturaIdx].formula_id] ?? null) : null}
        onFechar={() => setVerMisturaIdx(null)}
        onAnterior={() => setVerMisturaIdx((i) => Math.max(0, (i ?? 0) - 1))}
        onProxima={() => setVerMisturaIdx((i) => Math.min(emAberto.length - 1, (i ?? 0) + 1))}
      />

      {/* Dialog: Paradas do Dia */}
      <Dialog open={paradasListOpen} onOpenChange={setParadasListOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Paradas do Dia — Linha {linha}</DialogTitle>
          </DialogHeader>
          {paradas.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">Nenhuma parada registrada hoje</p>
          ) : (
            <div className="space-y-2 py-2">
              {paradas.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                  <div>
                    <p className="text-sm font-medium">{MOTIVOS[p.motivo] ?? p.motivo}</p>
                    <p className="text-xs text-muted-foreground font-mono">{p.hora_inicio.slice(0, 5)} – {p.hora_fim.slice(0, 5)}</p>
                  </div>
                  <button
                    onClick={() => excluirParada(p.id)}
                    className="text-muted-foreground hover:text-destructive transition-colors p-1"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setParadasListOpen(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Registrar Parada */}
      <Dialog open={paradaOpen} onOpenChange={setParadaOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Registrar Parada</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Motivo</label>
              <select
                value={paradaMotivo}
                onChange={(e) => setParadaMotivo(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {Object.entries(MOTIVOS).map(([v, label]) => (
                  <option key={v} value={v}>{label}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={paradaInicio}
                  onChange={(e) => setParadaInicio(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={paradaFim}
                  onChange={(e) => setParadaFim(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setParadaOpen(false)}>Cancelar</Button>
            <Button onClick={salvarParada} disabled={savingParada}>
              {savingParada && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar Parada
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
