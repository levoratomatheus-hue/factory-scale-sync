import { useEffect, useState, useRef } from "react";
import { useOrdensRealtimeSubscription } from "@/hooks/useOrdensRealtime";
import { supabase } from "@/integrations/supabase/client";
import { baixarEstoqueOP, verificarEstoqueOP, baixarEstoqueAcerto } from "@/lib/estoqueUtils";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { parseObsLinhaItems, formatObsLinha, parseObsItems, formatObsLine } from "@/lib/obsUtils";
import { formatKg, calcEmbalagens, formatEmbalagens, getClasse, type EmbalagemLinha } from "@/lib/utils";
import { AdtValidadeDialog } from "@/components/AdtValidadeDialog";
import { MarcaBadge } from "@/components/MarcaBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { CheckCircle2, XCircle, Loader2, ShieldCheck, Pencil, Plus, Printer, Trash2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { gerarZplLiberacao } from "@/lib/printZpl";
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

interface RegistroItemDraft { qty: string; peso: string; }
interface RegistroDraft {
  id: string;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  items: RegistroItemDraft[];
}
interface EditDraft {
  hora_inicio: string;
  hora_fim: string;
  quantidade_real: string;
  // used when no registros_diarios
  obs_linha_items: Array<{ qty: string; peso: string }>;
  // used when registros_diarios exist
  registros: RegistroDraft[];
  hasRegistros: boolean;
}

function calcQtdFromRegistros(regs: any[]): number | null {
  if (!regs.length) return null;
  let total = 0;
  regs.forEach((r) => {
    const items = r.registro_producao;
    if (Array.isArray(items)) {
      items.forEach((item: any) => { total += (item.qty || 0) * (item.peso || 0); });
    }
  });
  return total > 0 ? total : null;
}

export default function PainelLiberacao() {
  const { perfil } = useAuth();
  const [ordens, setOrdens] = useState<any[]>([]);
  const ordensRef = useRef<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [registrosPorOrdem, setRegistrosPorOrdem] = useState<Record<string, any[]>>({});
  const [paradasPorOrdem, setParadasPorOrdem] = useState<Record<string, any[]>>({});
  const [qtdReal, setQtdReal] = useState<Record<string, string>>({});
  const [horaInicioEdit, setHoraInicioEdit] = useState<Record<string, string>>({});
  const [horaFimEdit, setHoraFimEdit] = useState<Record<string, string>>({});
  const [prodItemsEdit, setProdItemsEdit] = useState<Record<string, Array<{ qty: string; peso: string }>>>({});
  const [liberarOrdem, setLiberarOrdem] = useState<any | null>(null);
  const [reprovarOrdem, setReprovarOrdem] = useState<any | null>(null);
  const [reprovarTipo, setReprovarTipo] = useState<"normal" | "contando_volume">("normal");
  const [motivoReprovacao, setMotivoReprovacao] = useState("");
  const [editOrdem, setEditOrdem] = useState<any | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [deleteRegistro, setDeleteRegistro] = useState<{ id: string; ordemId: string } | null>(null);
  const [deletandoRegistro, setDeletandoRegistro] = useState(false);
  const [zplAtivo, setZplAtivo] = useState<string | null>(null);
  const [zplCopiado, setZplCopiado] = useState(false);
  const [bpEnviando, setBpEnviando] = useState(false);
  const [novoRegOrdem, setNovoRegOrdem] = useState<any | null>(null);
  const [novoRegData, setNovoRegData] = useState("");
  const [novoRegHoraInicio, setNovoRegHoraInicio] = useState("");
  const [novoRegHoraFim, setNovoRegHoraFim] = useState("");
  const [novoRegItems, setNovoRegItems] = useState<Array<{ qty: string; peso: string }>>(() => [{ qty: "", peso: "" }, { qty: "", peso: "" }]);
  const [novoRegSaving, setNovoRegSaving] = useState(false);
  const [confirmImpressaoProducao, setConfirmImpressaoProducao] = useState<{
    ordem: any; volumes: EmbalagemLinha[]; dataProd: string;
  } | null>(null);
  const [adtDialog, setAdtDialog] = useState<{ lote: string; dataProdISO: string; onConfirm: (v: string) => void } | null>(null);
  const [acertoItens, setAcertoItens] = useState<Record<string, { materia_prima: string; quantidade_kg: number }[]>>({});
  useEffect(() => {
    const acertoIds = ordens.filter((o: any) => o.eh_acerto).map((o) => o.id);
    if (acertoIds.length === 0) { setAcertoItens({}); return; }
    (supabase as any)
      .from('ordens_formula')
      .select('ordem_id, materia_prima, quantidade_kg, sequencia')
      .in('ordem_id', acertoIds)
      .order('sequencia', { ascending: true })
      .then(({ data }: any) => {
        const map: Record<string, any[]> = {};
        for (const r of (data ?? [])) { (map[r.ordem_id] ??= []).push(r); }
        setAcertoItens(map);
      });
  }, [ordens]);

  const fetchOrdens = async () => {
    const { data } = await supabase
      .from("ordens")
      .select("id, produto, lote, quantidade, quantidade_real, data_conclusao, status, posicao, linha, balanca, data_programacao, marca, hora_inicio, hora_fim, obs_linha, obs, motivo_reprovacao, formula_id, data_reprovacao, reaproveitamento_id, eh_acerto, acerto_lote, acerto_formula_id, tamanho_batelada")
      .eq("status", "aguardando_liberacao")
      .order("posicao", { ascending: true, nullsFirst: false });

    if (!data) { setLoading(false); return; }
    ordensRef.current = data;
    setOrdens(data);

    const ids = data.map((o: any) => o.id);
    let regMap: Record<string, any[]> = {};
    if (ids.length > 0) {
      const { data: regData } = await (supabase as any)
        .from("registros_diarios")
        .select("id, ordem_id, data, hora_inicio, hora_fim, registro_producao")
        .in("ordem_id", ids)
        .eq("reprovado", false)
        .order("data", { ascending: true });
      (regData ?? []).forEach((r: any) => {
        if (!regMap[r.ordem_id]) regMap[r.ordem_id] = [];
        regMap[r.ordem_id].push(r);
      });
    }
    setRegistrosPorOrdem(regMap);

    // Busca todas as paradas de uma vez e distribui por OP
    const paradaMap: Record<string, any[]> = {};
    const allDatasSet = new Set<string>();
    Object.values(regMap).forEach((regs) => regs.forEach((r: any) => allDatasSet.add(r.data)));
    const allDatas = [...allDatasSet];
    const allLinhas = [...new Set(data.map((o: any) => o.linha).filter(Boolean))];
    if (allDatas.length > 0 && allLinhas.length > 0) {
      const { data: todasParadas } = await (supabase as any)
        .from("paradas")
        .select("id, linha, data, motivo, hora_inicio, hora_fim")
        .in("linha", allLinhas)
        .in("data", allDatas)
        .order("hora_inicio", { ascending: true });
      for (const o of data) {
        const datas = new Set((regMap[o.id] ?? []).map((r: any) => r.data));
        const paradas = (todasParadas ?? []).filter((p: any) => p.linha === o.linha && datas.has(p.data));
        if (paradas.length > 0) paradaMap[o.id] = paradas;
      }
    }
    setParadasPorOrdem(paradaMap);

    setQtdReal((prev) => {
      const next = { ...prev };
      for (const o of data) {
        if (!(o.id in next)) {
          const regs = regMap[o.id] ?? [];
          const fromRegs = calcQtdFromRegistros(regs);
          if (fromRegs !== null) {
            next[o.id] = fromRegs.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
          } else {
            const items = parseObsLinhaItems(o.obs_linha);
            if (items && items.length > 0) {
              const total = items.reduce((acc, i) => acc + i.qty * i.peso, 0);
              next[o.id] = total.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
            } else {
              next[o.id] = "";
            }
          }
        }
      }
      return next;
    });

    setHoraInicioEdit((prev) => {
      const next = { ...prev };
      for (const o of data) {
        if (!(o.id in next)) next[o.id] = o.hora_inicio?.slice(0, 5) ?? "";
      }
      return next;
    });
    setHoraFimEdit((prev) => {
      const next = { ...prev };
      for (const o of data) {
        if (!(o.id in next)) next[o.id] = o.hora_fim?.slice(0, 5) ?? "";
      }
      return next;
    });
    setProdItemsEdit((prev) => {
      const next = { ...prev };
      for (const o of data) {
        if (!(o.id in next)) next[o.id] = [{ qty: "", peso: "" }, { qty: "", peso: "" }];
      }
      return next;
    });

    setLoading(false);
  };

  useEffect(() => { fetchOrdens(); }, []);

  const libDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOrdensRealtimeSubscription((payload) => {
    if (payload.type === 'RESYNC') {
      if (libDebounceRef.current) clearTimeout(libDebounceRef.current);
      fetchOrdens();
      return;
    }
    // Pular UPDATE de OPs que não estão (e não entrarão) nesta lista
    if (payload.eventType === 'UPDATE') {
      const newStatus = payload.new?.status;
      const isInList = ordensRef.current.some((o: any) => o.id === payload.new?.id);
      if (!isInList && newStatus !== 'aguardando_liberacao') return;
    }
    if (libDebounceRef.current) clearTimeout(libDebounceRef.current);
    libDebounceRef.current = setTimeout(() => fetchOrdens(), 1500);
  });

  const salvarNovoRegistro = async () => {
    if (!novoRegOrdem) return;
    setNovoRegSaving(true);

    const validItems = novoRegItems.filter((i) => i.qty.trim() !== "" || i.peso.trim() !== "");
    const registroProducao = validItems.map((i) => ({
      qty: parseInt(i.qty) || 0,
      peso: parseFloat(i.peso.replace(",", ".")) || 0,
    }));

    const { error } = await (supabase as any).from("registros_diarios").insert({
      ordem_id: novoRegOrdem.id,
      data: novoRegData || novoRegOrdem.data_programacao,
      hora_inicio: novoRegHoraInicio || null,
      hora_fim: novoRegHoraFim || null,
      registro_producao: registroProducao,
    });

    if (error) {
      toast({ title: "Erro ao salvar registro", description: error.message, variant: "destructive" });
      setNovoRegSaving(false);
      return;
    }

    const { data: allRegs } = await (supabase as any)
      .from("registros_diarios")
      .select("id, ordem_id, data, hora_inicio, hora_fim, registro_producao")
      .eq("ordem_id", novoRegOrdem.id)
      .eq("reprovado", false)
      .order("data", { ascending: true });

    const regsAtualizados = allRegs ?? [];
    setRegistrosPorOrdem((prev) => ({ ...prev, [novoRegOrdem.id]: regsAtualizados }));

    const total = calcQtdFromRegistros(regsAtualizados);
    if (total !== null) {
      setQtdReal((prev) => ({
        ...prev,
        [novoRegOrdem.id]: total.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
      }));
      await (supabase as any).from("ordens").update({ quantidade_real: total }).eq("id", novoRegOrdem.id);
    }

    toast({ title: "Registro adicionado" });
    setNovoRegOrdem(null);
    setNovoRegData("");
    setNovoRegHoraInicio("");
    setNovoRegHoraFim("");
    setNovoRegItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
    setNovoRegSaving(false);
  };

  const handleDeleteParada = async (paradaId: string, ordemId: string) => {
    if (!window.confirm("Excluir esta parada? Esta ação não pode ser desfeita.")) return;
    const { error } = await (supabase as any).from("paradas").delete().eq("id", paradaId);
    if (error) {
      toast({ title: "Erro ao excluir parada", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Parada excluída" });
      setParadasPorOrdem((prev) => ({
        ...prev,
        [ordemId]: (prev[ordemId] ?? []).filter((p: any) => p.id !== paradaId),
      }));
    }
  };

  const handleDeleteRegistro = async () => {
    if (!deleteRegistro) return;
    setDeletandoRegistro(true);
    const { error } = await (supabase as any)
      .from("registros_diarios")
      .delete()
      .eq("id", deleteRegistro.id);
    if (error) {
      toast({ title: "Erro ao excluir registro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Registro excluído" });
      setRegistrosPorOrdem((prev) => ({
        ...prev,
        [deleteRegistro.ordemId]: (prev[deleteRegistro.ordemId] ?? []).filter((r: any) => r.id !== deleteRegistro.id),
      }));
    }
    setDeletandoRegistro(false);
    setDeleteRegistro(null);
  };

  const openEdit = (ordem: any) => {
    const regs: any[] = registrosPorOrdem[ordem.id] ?? [];
    const hasRegistros = regs.length > 0;

    const rawQtd = qtdReal[ordem.id] ?? "";

    if (hasRegistros) {
      const registros: RegistroDraft[] = regs.map((r) => {
        const items: any[] = Array.isArray(r.registro_producao) ? r.registro_producao : [];
        const draftItems: RegistroItemDraft[] = items.length > 0
          ? items.map((it: any) => ({
              qty: String(it.qty ?? ""),
              peso: (it.peso ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
            }))
          : [{ qty: "", peso: "" }];
        return {
          id: r.id,
          data: r.data,
          hora_inicio: r.hora_inicio?.slice(0, 5) ?? "",
          hora_fim: r.hora_fim?.slice(0, 5) ?? "",
          items: draftItems,
        };
      });
      setEditDraft({
        hora_inicio: ordem.hora_inicio?.slice(0, 5) ?? "",
        hora_fim: ordem.hora_fim?.slice(0, 5) ?? "",
        quantidade_real: rawQtd,
        obs_linha_items: [],
        registros,
        hasRegistros: true,
      });
    } else {
      const obsItems = parseObsLinhaItems(ordem.obs_linha);
      const draftItems = obsItems && obsItems.length > 0
        ? obsItems.map((i) => ({
            qty: String(i.qty),
            peso: i.peso.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
          }))
        : [{ qty: "", peso: "" }];
      setEditDraft({
        hora_inicio: ordem.hora_inicio?.slice(0, 5) ?? "",
        hora_fim: ordem.hora_fim?.slice(0, 5) ?? "",
        quantidade_real: rawQtd,
        obs_linha_items: draftItems,
        registros: [],
        hasRegistros: false,
      });
    }
    setEditOrdem(ordem);
  };

  const saveEdit = async () => {
    if (!editOrdem || !editDraft) return;
    setEditSaving(true);

    const qtdParsed = parseFloat(editDraft.quantidade_real.replace(",", "."));

    if (editDraft.hasRegistros) {
      // Update registros_diarios FIRST so that when the ordens update triggers
      // realtime → fetchOrdens, the DB already has the updated registros
      for (const reg of editDraft.registros) {
        const validItems = reg.items.filter((i) => i.qty.trim() !== "" || i.peso.trim() !== "");
        const registroProducao = validItems.map((i) => ({
          qty: parseFloat(i.qty) || 0,
          peso: parseFloat(i.peso.replace(",", ".")) || 0,
        }));
        const { error: regError } = await (supabase as any)
          .from("registros_diarios")
          .update({
            hora_inicio: reg.hora_inicio || null,
            hora_fim: reg.hora_fim || null,
            registro_producao: registroProducao,
          })
          .eq("id", reg.id);
        if (regError) {
          setEditSaving(false);
          toast({ title: "Erro ao salvar registro", description: regError.message, variant: "destructive" });
          return;
        }
      }

      // Sync local registrosPorOrdem
      setRegistrosPorOrdem((prev) => ({
        ...prev,
        [editOrdem.id]: editDraft.registros.map((reg) => {
          const validItems = reg.items.filter((i) => i.qty.trim() !== "" || i.peso.trim() !== "");
          return {
            ...((prev[editOrdem.id] ?? []).find((r: any) => r.id === reg.id) ?? {}),
            hora_inicio: reg.hora_inicio,
            hora_fim: reg.hora_fim,
            registro_producao: validItems.map((i) => ({
              qty: parseFloat(i.qty) || 0,
              peso: parseFloat(i.peso.replace(",", ".")) || 0,
            })),
          };
        }),
      }));

      // Recalculate qtdReal from updated registros (registros reprovados já foram excluídos do fetch)
      const allItems = editDraft.registros
        .flatMap((reg) =>
          reg.items
            .filter((i) => i.qty.trim() !== "" || i.peso.trim() !== "")
            .map((i) => ({ qty: parseFloat(i.qty) || 0, peso: parseFloat(i.peso.replace(",", ".")) || 0 }))
        );
      const newTotal = allItems.reduce((acc, i) => acc + i.qty * i.peso, 0);
      if (newTotal > 0) {
        setQtdReal((prev) => ({
          ...prev,
          [editOrdem.id]: newTotal.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
        }));
      }
    }

    // Update ordens AFTER registros_diarios so the realtime fetch picks up fresh data
    const obsLinhaJson = !editDraft.hasRegistros
      ? (() => {
          const validItems = editDraft.obs_linha_items.filter((i) => i.qty.trim() !== "" || i.peso.trim() !== "");
          return validItems.length > 0
            ? JSON.stringify(validItems.map((i) => ({ qty: parseFloat(i.qty) || 0, peso: parseFloat(i.peso.replace(",", ".")) || 0 })))
            : null;
        })()
      : undefined;

    const { error: ordemError } = await supabase
      .from("ordens")
      .update({
        hora_inicio: editDraft.hora_inicio || null,
        hora_fim: editDraft.hora_fim || null,
        ...(isNaN(qtdParsed) ? {} : { quantidade_real: qtdParsed }),
        ...(obsLinhaJson !== undefined ? { obs_linha: obsLinhaJson } : {}),
      } as any)
      .eq("id", editOrdem.id);

    if (ordemError) {
      setEditSaving(false);
      toast({ title: "Erro ao salvar ordem", description: ordemError.message, variant: "destructive" });
      return;
    }

    setEditOrdem(null);
    setEditDraft(null);
    await fetchOrdens();
    setEditSaving(false);
    toast({ title: "Ordem atualizada com sucesso" });
  };

  const liberar = async (ordem: any) => {
    const regs = registrosPorOrdem[ordem.id] ?? [];
    const semDados = !ordem.hora_inicio && !ordem.hora_fim && regs.length === 0 && !ordem.obs_linha;

    if (semDados) {
      const hi = horaInicioEdit[ordem.id] ?? "";
      const hf = horaFimEdit[ordem.id] ?? "";
      const items = (prodItemsEdit[ordem.id] ?? []).filter((r) => r.qty.trim() || r.peso.trim());

      if (items.length > 0) {
        await (supabase as any).from("registros_diarios").insert({
          ordem_id: ordem.id,
          data: ordem.data_programacao,
          hora_inicio: hi || null,
          hora_fim: hf || null,
          registro_producao: items.map((r) => ({
            qty: parseInt(r.qty) || 0,
            peso: parseFloat(r.peso.replace(",", ".")) || 0,
          })),
        });
      } else if (hi || hf) {
        await supabase.from("ordens").update({ hora_inicio: hi || null, hora_fim: hf || null } as any).eq("id", ordem.id);
      }
    }

    const raw = qtdReal[ordem.id] ?? "";
    const parsed = parseFloat(raw.replace(",", "."));
    const { error } = await supabase
      .from("ordens")
      .update({
        status: "concluido",
        data_conclusao: new Date().toISOString(),
        ...(isNaN(parsed) ? {} : { quantidade_real: parsed }),
      } as any)
      .eq("id", ordem.id);

    if (error) {
      toast({ title: "Erro ao liberar ordem", description: error.message, variant: "destructive" });
      return;
    }

    // Baixa estoque na liberação (quantidade planejada)
    if (ordem.formula_id) {
      try {
        const faltantes = await verificarEstoqueOP(
          ordem.formula_id,
          ordem.quantidade,
          (ordem as any).reaproveitamento_id ?? null
        );
        await baixarEstoqueOP(
          ordem.id,
          ordem.formula_id,
          ordem.quantidade,
          ordem.lote,
          (perfil as any)?.nome ?? null,
          (ordem as any).reaproveitamento_id ?? null
        );
        if (faltantes.length > 0) {
          toast({
            title: 'Estoque insuficiente — OP liberada mesmo assim',
            description: faltantes.map(f => `${f.materia_prima}: faltam ${Math.abs(f.saldoApos).toFixed(1)} kg`).join(' · '),
            variant: 'destructive',
          });
        }
      } catch (err: any) {
        toast({
          title: 'Aviso: falha ao baixar estoque na liberação',
          description: err?.message,
          variant: 'destructive',
        });
      }
    } else if ((ordem as any).eh_acerto) {
      try {
        await baixarEstoqueAcerto(
          ordem.id,
          ordem.lote,
          (ordem as any).acerto_formula_id ?? null,
          (perfil as any)?.nome ?? null,
        );
      } catch (err: any) {
        toast({ title: 'Aviso: falha ao baixar estoque do acerto', description: err?.message, variant: 'destructive' });
      }
    }

    setOrdens((prev) => prev.filter((o) => o.id !== ordem.id));
    setQtdReal((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setRegistrosPorOrdem((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraInicioEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraFimEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setProdItemsEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });

    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: "aguardando_liberacao",
      status_novo: "concluido",
    });
  };

  const reprovar = async (ordem: any) => {
    const regs = registrosPorOrdem[ordem.id] ?? [];

    if (regs.length > 0) {
      const paradasPayload = regs
        .filter((r) => r.hora_inicio && r.hora_fim)
        .map((r) => ({
          linha: ordem.linha,
          data: r.data,
          motivo: "problema_processo",
          hora_inicio: r.hora_inicio,
          hora_fim: r.hora_fim,
          ordem_id: ordem.id,
        }));
      if (paradasPayload.length > 0) {
        await (supabase as any).from("paradas").insert(paradasPayload);
      }

      // Marcar todos os registros desta OP como reprovados e contando volume
      // (volta pra linha = reprocesso; o kg original entra no volume total mas não no kg/h)
      const idsRegs = regs.map((r: any) => r.id).filter(Boolean);
      if (idsRegs.length > 0) {
        await (supabase as any)
          .from("registros_diarios")
          .update({ reprovado: true, contou_volume: true })
          .in("id", idsRegs);
      }
    }

    const hoje = new Date().toISOString().split("T")[0];
    // data_reprovacao = data do último registro de produção reprovado; fallback: hoje
    const dataReprovacao = regs.length > 0
      ? regs.reduce((max: string, r: any) => (r.data && r.data > max ? r.data : max), regs[0].data as string)
      : hoje;
    const { error } = await supabase
      .from("ordens")
      .update({
        status: "aguardando_linha",
        motivo_reprovacao: motivoReprovacao.trim() || null,
        quantidade_real: null,
        hora_inicio: null,
        hora_fim: null,
        obs_linha: null,
        data_programacao: hoje,
        data_reprovacao: dataReprovacao,
        tipo_reprovacao: "reprocesso",
      } as any)
      .eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao reprovar ordem", description: error.message, variant: "destructive" });
      return;
    }

    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: "aguardando_liberacao",
      status_novo: "aguardando_linha",
    });

    setOrdens((prev) => prev.filter((o) => o.id !== ordem.id));
    setQtdReal((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setRegistrosPorOrdem((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraInicioEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraFimEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setProdItemsEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setMotivoReprovacao("");
  };

  const voltarParaLinha = async (ordem: any) => {
    if (!window.confirm(`Voltar a OP ${ordem.lote} para a linha? Ela sai da liberação.`)) return;
    const regs = registrosPorOrdem[ordem.id] ?? [];
    const ultimaData = regs.length > 0
      ? regs.reduce((max: string, r: any) => (r.data && r.data > max ? r.data : max), regs[0].data)
      : (ordem.data_programacao ?? new Date().toISOString().split("T")[0]);

    const { error } = await supabase
      .from("ordens")
      .update({
        status: "aguardando_linha",
        data_programacao: ultimaData,
        data_conclusao: null,
      } as any)
      .eq("id", ordem.id);
    if (error) {
      toast({ title: "Erro ao voltar para linha", description: error.message, variant: "destructive" });
      return;
    }

    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: "aguardando_liberacao",
      status_novo: "aguardando_linha",
    });

    toast({ title: "OP voltou para a linha", description: `Reprogramada para ${ultimaData.split("-").reverse().join("/")}` });
    setOrdens((prev) => prev.filter((o) => o.id !== ordem.id));
    setRegistrosPorOrdem((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setQtdReal((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraInicioEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraFimEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setProdItemsEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
  };

  // Reprovar contando volume: OP conclui (não volta pra linha), kg conta no volume total
  // mas NÃO no kg/h (o tempo vira parada de problema_processo, como na reprovação normal).
  const reprovarContandoVolume = async (ordem: any) => {
    const regs = registrosPorOrdem[ordem.id] ?? [];

    if (regs.length > 0) {
      // Gera paradas de problema_processo (igual à reprovação normal)
      const paradasPayload = regs
        .filter((r) => r.hora_inicio && r.hora_fim)
        .map((r) => ({
          linha: ordem.linha,
          data: r.data,
          motivo: "problema_processo",
          hora_inicio: r.hora_inicio,
          hora_fim: r.hora_fim,
          ordem_id: ordem.id,
        }));
      if (paradasPayload.length > 0) {
        await (supabase as any).from("paradas").insert(paradasPayload);
      }

      // Marca os registros como reprovado=true E contou_volume=true
      const idsRegs = regs.map((r: any) => r.id).filter(Boolean);
      if (idsRegs.length > 0) {
        await (supabase as any)
          .from("registros_diarios")
          .update({ reprovado: true, contou_volume: true })
          .in("id", idsRegs);
      }
    }

    const hoje = new Date().toISOString().split("T")[0];
    // data_reprovacao = data do último registro de produção reprovado; fallback: hoje
    const dataReprovacao = regs.length > 0
      ? regs.reduce((max: string, r: any) => (r.data && r.data > max ? r.data : max), regs[0].data as string)
      : hoje;
    const raw = qtdReal[ordem.id] ?? "";
    const parsed = parseFloat(raw.replace(",", "."));

    // OP conclui (status = concluido), preserva quantidade_real
    const { error } = await supabase
      .from("ordens")
      .update({
        status: "concluido",
        data_conclusao: new Date().toISOString(),
        motivo_reprovacao: motivoReprovacao.trim() || null,
        data_reprovacao: dataReprovacao,
        tipo_reprovacao: "descarte",
        ...(isNaN(parsed) ? {} : { quantidade_real: parsed }),
      } as any)
      .eq("id", ordem.id);

    if (error) {
      toast({ title: "Erro ao reprovar ordem", description: error.message, variant: "destructive" });
      return;
    }

    // Baixa estoque (igual à liberação — quantidade planejada)
    if (ordem.formula_id) {
      try {
        const faltantes = await verificarEstoqueOP(
          ordem.formula_id,
          ordem.quantidade,
          (ordem as any).reaproveitamento_id ?? null
        );
        await baixarEstoqueOP(
          ordem.id,
          ordem.formula_id,
          ordem.quantidade,
          ordem.lote,
          (perfil as any)?.nome ?? null,
          (ordem as any).reaproveitamento_id ?? null
        );
        if (faltantes.length > 0) {
          toast({
            title: 'Estoque insuficiente — OP concluída mesmo assim',
            description: faltantes.map(f => `${f.materia_prima}: faltam ${Math.abs(f.saldoApos).toFixed(1)} kg`).join(' · '),
            variant: 'destructive',
          });
        }
      } catch (err: any) {
        toast({
          title: 'Aviso: falha ao baixar estoque na conclusão',
          description: err?.message,
          variant: 'destructive',
        });
      }
    } else if ((ordem as any).eh_acerto) {
      try {
        await baixarEstoqueAcerto(
          ordem.id,
          ordem.lote,
          (ordem as any).acerto_formula_id ?? null,
          (perfil as any)?.nome ?? null,
        );
      } catch (err: any) {
        toast({ title: 'Aviso: falha ao baixar estoque do acerto', description: err?.message, variant: 'destructive' });
      }
    }

    supabase.from("historico").insert({
      ordem_id: ordem.id,
      status_anterior: "aguardando_liberacao",
      status_novo: "concluido",
    });

    setOrdens((prev) => prev.filter((o) => o.id !== ordem.id));
    setQtdReal((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setRegistrosPorOrdem((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraInicioEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setHoraFimEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setProdItemsEdit((prev) => { const n = { ...prev }; delete n[ordem.id]; return n; });
    setMotivoReprovacao("");

    toast({ title: "OP reprovada — volume contabilizado", description: "A OP foi concluída. O kg entra no volume total mas não no kg/h. Crie uma nova OP para refazer o material.", duration: 6000 });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-bold">Liberação de Qualidade</h1>
        {ordens.length > 0 && (
          <span className="ml-auto text-sm text-muted-foreground">
            {ordens.length} aguardando
          </span>
        )}
      </div>

      {ordens.length === 0 ? (
        <div className="bg-card dark:bg-gray-800 rounded-xl border dark:border-gray-700 p-10 text-center text-muted-foreground">
          Nenhuma ordem aguardando liberação
        </div>
      ) : (
        <div className="space-y-4">
          {ordens.map((ordem) => {
            const regs = registrosPorOrdem[ordem.id] ?? [];
            return (
              <div key={ordem.id} className={`rounded-xl border-2 p-5 space-y-3 ${ordem.motivo_reprovacao ? 'bg-red-50 dark:bg-red-950/30 border-red-400 dark:border-red-700' : 'bg-card dark:bg-gray-800 border-orange-200 dark:border-orange-800'}`}>
                {/* Cabeçalho */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusBadge status="aguardando_liberacao" />
                    <span className="text-sm text-muted-foreground shrink-0">Linha {ordem.linha}</span>
                    <span className="text-muted-foreground/40">·</span>
                    <span className="text-sm text-muted-foreground shrink-0">Lote {ordem.lote}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground shrink-0">
                      Prog.: {formatKg(ordem.quantidade)} kg
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                      onClick={() => openEdit(ordem)}
                      title="Editar ordem"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="flex items-baseline gap-3 flex-wrap">
                  <div className="text-lg font-bold leading-tight">{ordem.produto}</div>
                  <MarcaBadge marca={ordem.marca} />
                </div>

                {ordem.eh_acerto && (() => {
                  const nBat = ordem.tamanho_batelada ? Math.max(1, Math.round(ordem.quantidade / ordem.tamanho_batelada)) : 1;
                  const its = acertoItens[ordem.id] ?? [];
                  return (
                  <div className="rounded-md border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 overflow-hidden">
                    <div className="px-4 py-2 bg-red-100/60 dark:bg-red-900/30 flex items-center justify-between">
                      <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase tracking-wide">Materiais pesados (acerto)</p>
                      <span className="text-xs font-semibold text-red-700 dark:text-red-400">{nBat} batelada{nBat !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="divide-y divide-red-100 dark:divide-red-800">
                      {its.map((it, i) => (
                        <div key={i} className="px-4 py-2 flex items-center justify-between gap-3 text-sm">
                          <span className="font-medium">{it.materia_prima}</span>
                          <span className="font-semibold tabular-nums shrink-0">{formatKg(it.quantidade_kg * nBat)} kg</span>
                        </div>
                      ))}
                      <div className="px-4 py-2 flex items-center justify-between gap-3 text-sm font-semibold bg-red-100/40 dark:bg-red-900/20">
                        <span>Total</span>
                        <span className="tabular-nums">{formatKg(its.reduce((s, i) => s + (i.quantidade_kg || 0), 0) * nBat)} kg</span>
                      </div>
                    </div>
                  </div>
                  );
                })()}

                {/* Registros diários */}
                {!ordem.eh_acerto && (regs.length > 0 ? (
                  <div className="rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 overflow-hidden">
                    <div className="px-4 py-2.5 bg-blue-100/60 dark:bg-blue-900/30 flex items-center justify-between">
                      <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                        Registros Diários
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-blue-600 font-medium">
                          {regs.length} dia{regs.length !== 1 ? "s" : ""}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs gap-1 px-2 text-blue-700 hover:bg-blue-200"
                          onClick={() => {
                            setNovoRegOrdem(ordem);
                            setNovoRegData(ordem.data_programacao ?? "");
                            setNovoRegHoraInicio("");
                            setNovoRegHoraFim("");
                            setNovoRegItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
                          }}
                        >
                          <Plus className="h-3 w-3" /> Adicionar
                        </Button>
                      </div>
                    </div>
                    <div className="divide-y divide-blue-100 dark:divide-blue-800">
                      {regs.map((r, i) => {
                        const items: any[] | null = Array.isArray(r.registro_producao) ? r.registro_producao : null;
                        const filled = items?.filter((it: any) => it.qty || it.peso) ?? [];
                        const diaTotal = filled.reduce((s: number, it: any) => s + (it.qty || 0) * (it.peso || 0), 0);
                        const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
                        const horas = toMin(r.hora_fim) - toMin(r.hora_inicio);
                        return (
                          <div key={i} className="px-4 py-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-blue-900 dark:text-blue-300">
                                  {format(new Date(r.data + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
                                </span>
                                <span className="text-xs font-mono text-blue-600 dark:text-blue-400 bg-blue-100 dark:bg-blue-900/40 rounded px-1.5 py-0.5">
                                  {r.hora_inicio.slice(0, 5)} – {r.hora_fim.slice(0, 5)}
                                  {horas > 0 && <span className="ml-1 text-blue-500">({(horas / 60).toFixed(1)}h)</span>}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {diaTotal > 0 && (
                                  <span className="text-sm font-bold text-blue-800 dark:text-blue-300 font-mono">
                                    {formatKg(diaTotal)} kg
                                  </span>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 w-6 p-0 text-muted-foreground hover:text-red-500"
                                  title="Excluir registro"
                                  onClick={() => setDeleteRegistro({ id: r.id, ordemId: ordem.id })}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                            {filled.length > 0 && (
                              <p className="text-xs text-blue-700 dark:text-blue-400 font-mono pl-0.5">
                                {filled.map((it: any) => `${it.qty}× ${formatKg(it.peso)}`).join("  +  ")}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {(() => {
                      const regsParaTotal = ordem.data_reprovacao
                        ? regs.filter((r: any) => r.data > ordem.data_reprovacao)
                        : regs;
                      const total = calcQtdFromRegistros(regsParaTotal);
                      if (total !== null) {
                        return (
                          <div className="px-4 py-2.5 bg-blue-100/80 dark:bg-blue-900/40 border-t border-blue-200 dark:border-blue-800 flex items-center justify-between">
                            <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                              Total calculado
                            </span>
                            <span className="text-base font-extrabold text-blue-900 dark:text-blue-300 font-mono">
                              {formatKg(total)} kg
                            </span>
                          </div>
                        );
                      }
                      if (regsParaTotal.length === 0) return null;
                      // Todos os registros sem quantidade — pede ao gestor informar o total real
                      const nDias = regsParaTotal.length;
                      return (
                        <div className="px-4 py-3 bg-emerald-50 dark:bg-emerald-900/20 border-t border-emerald-200 dark:border-emerald-800 space-y-2">
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                            Quantidade total produzida nos {nDias} dia{nDias !== 1 ? "s" : ""} trabalhado{nDias !== 1 ? "s" : ""}
                          </p>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={qtdReal[ordem.id] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value.replace(/[^0-9,]/g, "");
                                setQtdReal((prev) => ({ ...prev, [ordem.id]: val }));
                              }}
                              placeholder="0,000"
                              className="w-40 rounded-md border border-emerald-300 dark:border-emerald-700 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            <span className="text-sm text-muted-foreground">kg</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <>
                    {ordem.obs_linha && (
                      <div className="rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 px-4 py-3 space-y-1">
                        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wide">Registro de Produção</p>
                        <p className="text-sm text-blue-900 dark:text-blue-300 font-mono">
                          {(() => { const items = parseObsLinhaItems(ordem.obs_linha); return items ? formatObsLinha(items) : ordem.obs_linha; })()}
                        </p>
                      </div>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full border-dashed border-blue-300 text-blue-600 hover:bg-blue-50 gap-1"
                      onClick={() => {
                        setNovoRegOrdem(ordem);
                        setNovoRegData(ordem.data_programacao ?? "");
                        setNovoRegHoraInicio("");
                        setNovoRegHoraFim("");
                        setNovoRegItems([{ qty: "", peso: "" }, { qty: "", peso: "" }]);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Adicionar Registro
                    </Button>
                  </>
                ))}

                {/* Paradas associadas à OP */}
                {(paradasPorOrdem[ordem.id] ?? []).length > 0 && (
                  <div className="rounded-md border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-900/20 overflow-hidden">
                    <div className="px-4 py-2.5 bg-orange-100/60 dark:bg-orange-900/30 flex items-center justify-between">
                      <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase tracking-wide">Paradas</p>
                      <span className="text-xs text-orange-600 dark:text-orange-400 font-medium">
                        {(paradasPorOrdem[ordem.id] ?? []).length} registro{(paradasPorOrdem[ordem.id] ?? []).length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="divide-y divide-orange-100 dark:divide-orange-800">
                      {(paradasPorOrdem[ordem.id] ?? []).map((p: any) => (
                        <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium text-orange-900 dark:text-orange-300">{p.motivo}</p>
                            <p className="text-xs font-mono text-orange-600 dark:text-orange-400">
                              {String(p.hora_inicio).slice(0, 5)} – {String(p.hora_fim).slice(0, 5)}
                              {" · "}{p.data}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0 text-muted-foreground hover:text-red-500 shrink-0"
                            title="Excluir parada"
                            onClick={() => handleDeleteParada(p.id, ordem.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Campos inline para gestor preencher quando dados estão vazios */}
                {!ordem.eh_acerto && !ordem.hora_inicio && !ordem.hora_fim && regs.length === 0 && !ordem.obs_linha && (
                  <div className="rounded-md border border-dashed border-orange-300 dark:border-orange-700 bg-orange-50/60 dark:bg-orange-900/10 p-3 space-y-3">
                    <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase tracking-wide">
                      Dados de produção (opcional — preencha antes de liberar)
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Hora Início</label>
                        <input
                          type="time"
                          value={horaInicioEdit[ordem.id] ?? ""}
                          onChange={(e) => setHoraInicioEdit((prev) => ({ ...prev, [ordem.id]: e.target.value }))}
                          className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Hora Fim</label>
                        <input
                          type="time"
                          value={horaFimEdit[ordem.id] ?? ""}
                          onChange={(e) => setHoraFimEdit((prev) => ({ ...prev, [ordem.id]: e.target.value }))}
                          className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-muted-foreground">Registro de Produção (qtd × peso)</label>
                      {(prodItemsEdit[ordem.id] ?? [{ qty: "", peso: "" }, { qty: "", peso: "" }]).map((row, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.qty}
                            onChange={(e) => {
                              const val = e.target.value.replace(/[^0-9]/g, "");
                              setProdItemsEdit((prev) => {
                                const items = [...(prev[ordem.id] ?? [{ qty: "", peso: "" }, { qty: "", peso: "" }])];
                                items[i] = { ...items[i], qty: val };
                                return { ...prev, [ordem.id]: items };
                              });
                            }}
                            placeholder="0"
                            className="w-14 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                          <span className="text-sm font-semibold text-muted-foreground shrink-0">×</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.peso}
                            onChange={(e) => {
                              const val = e.target.value.replace(/[^0-9,]/g, "");
                              setProdItemsEdit((prev) => {
                                const items = [...(prev[ordem.id] ?? [{ qty: "", peso: "" }, { qty: "", peso: "" }])];
                                items[i] = { ...items[i], peso: val };
                                return { ...prev, [ordem.id]: items };
                              });
                            }}
                            placeholder="0,000 kg"
                            className="flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quantidade real */}
                {!ordem.eh_acerto && (
                <div className="flex items-center gap-3">
                  <label className="text-sm font-medium shrink-0">Quantidade Real (kg)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={qtdReal[ordem.id] ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9,]/g, "");
                      setQtdReal((prev) => ({ ...prev, [ordem.id]: val }));
                    }}
                    placeholder="0,000"
                    className="w-36 rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {regs.length > 0 && (
                    <span className="text-xs text-muted-foreground">calculado automaticamente</span>
                  )}
                </div>
                )}

                {/* Vai para a Expedição — só para OPs normais */}
                {!ordem.eh_acerto && (() => {
                  const volumes = calcEmbalagens(regs);
                  const qtdStr = qtdReal[ordem.id] ?? "";
                  const qtdNum = qtdStr
                    ? parseFloat(qtdStr.replace(",", "."))
                    : typeof ordem.quantidade_real === "number"
                    ? ordem.quantidade_real
                    : null;
                  const somaVol = volumes.reduce((s, v) => s + v.qty * v.peso, 0);
                  const conferido = qtdNum != null && somaVol > 0 && Math.abs(somaVol - qtdNum) < 0.001;
                  const divergente = qtdNum != null && somaVol > 0 && !conferido;
                  return (
                    <div className={`rounded-md border p-3 space-y-2 ${
                      conferido ? "border-green-300 dark:border-green-700 bg-green-50 dark:bg-green-900/20"
                      : divergente ? "border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20"
                      : "border-muted bg-muted/30"
                    }`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className={`text-xs font-semibold uppercase tracking-wide ${
                          conferido ? "text-green-700 dark:text-green-400"
                          : divergente ? "text-red-700 dark:text-red-400"
                          : "text-muted-foreground"
                        }`}>
                          Vai para a Expedição
                        </p>
                        {conferido && (
                          <span className="flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Conferido
                          </span>
                        )}
                      </div>
                      {qtdNum != null && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground">Quantidade total</span>
                          <span className="text-sm font-bold font-mono">{formatKg(qtdNum)} kg</span>
                        </div>
                      )}
                      {volumes.length > 0 && (
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs text-muted-foreground shrink-0">Detalhamento</span>
                          <span className="text-xs font-mono text-right">{formatEmbalagens(volumes)}</span>
                        </div>
                      )}
                      {divergente && (
                        <p className="text-xs text-red-700 dark:text-red-400 font-medium">
                          ⚠ Atenção: a soma dos volumes ({formatKg(somaVol)} kg) não bate com a quantidade total ({formatKg(qtdNum!)} kg)
                        </p>
                      )}
                    </div>
                  );
                })()}

                {ordem.obs && (() => {
                  const items = parseObsItems(ordem.obs);
                  return (
                    <div className="rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 space-y-1">
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide">⚠ Adições para Mistura</p>
                      {items ? (
                        <ul className="space-y-0.5">
                          {items.map((item, i) => (
                            <li key={i} className="text-sm text-amber-900 dark:text-amber-300 font-mono">{formatObsLine(item)}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-amber-900 dark:text-amber-300 whitespace-pre-wrap">{ordem.obs}</p>
                      )}
                    </div>
                  );
                })()}

                {ordem.motivo_reprovacao && (
                  <div className="rounded-md border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-4 py-3 space-y-1">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase tracking-wide">✖ Motivo da Reprovação anterior</p>
                    <p className="text-sm text-red-900 dark:text-red-300 whitespace-pre-wrap">{ordem.motivo_reprovacao}</p>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1 flex-wrap">
                  {!ordem.eh_acerto && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => voltarParaLinha(ordem)}
                  >
                    <RotateCcw className="h-4 w-4 mr-1" /> Voltar para linha
                  </Button>
                  )}
                  {/* ── Imprimir p/ retém ── */}
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-gray-300 text-gray-700 hover:bg-gray-50"
                    onClick={async () => {
                      const regs = registrosPorOrdem[ordem.id] ?? [];
                      let peso: number = ordem.quantidade_real ?? 0;
                      if (!peso || peso <= 0) {
                        const fromRegs = calcQtdFromRegistros(regs);
                        peso = fromRegs ?? (ordem.quantidade ?? 0);
                      }
                      const ultimoReg = regs.length > 0 ? regs[regs.length - 1] : null;
                      const dataProd = ultimoReg?.data
                        ? new Date(ultimoReg.data + 'T12:00:00').toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                        : ordem.data_conclusao
                        ? new Date(ordem.data_conclusao).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                        : new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
                      const doPrint = async (validade?: string) => {
                        const { imprimirEtiquetaLiberacao } = await import('@/lib/printEtiqueta');
                        await imprimirEtiquetaLiberacao({ produto: ordem.produto, marca: ordem.marca, lote: ordem.lote, quantidade: peso, dataProd, validade });
                      };
                      if (getClasse(ordem.produto) === 'ADT') {
                        const iso = (() => { const [d, m, y] = dataProd.split('/'); return `${y}-${m}-${d}`; })();
                        setAdtDialog({ lote: ordem.lote, dataProdISO: iso, onConfirm: (v) => { setAdtDialog(null); doPrint(v); } });
                      } else {
                        await doPrint();
                      }
                    }}
                  >
                    <Printer className="mr-1 h-4 w-4" />
                    Imprimir p/ retém
                  </Button>
                  {/* ── Imprimir p/ produção ── */}
                  {(() => {
                    const regs = registrosPorOrdem[ordem.id] ?? [];
                    const volumes = calcEmbalagens(regs);
                    const ultimoReg = regs.length > 0 ? regs[regs.length - 1] : null;
                    const dataProd = ultimoReg?.data
                      ? new Date(ultimoReg.data + 'T12:00:00').toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                      : ordem.data_conclusao
                      ? new Date(ordem.data_conclusao).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                      : new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
                    return (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-gray-300 text-gray-700 hover:bg-gray-50"
                        disabled={volumes.length === 0}
                        title={volumes.length === 0 ? "Sem detalhamento de volumes nesta OP" : undefined}
                        onClick={() => setConfirmImpressaoProducao({ ordem, volumes, dataProd })}
                      >
                        <Printer className="mr-1 h-4 w-4" />
                        Imprimir p/ produção
                      </Button>
                    );
                  })()}
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-red-300 text-red-600 hover:bg-red-50"
                    onClick={() => { setReprovarOrdem(ordem); setReprovarTipo("normal"); setMotivoReprovacao(""); }}
                  >
                    <XCircle className="mr-1 h-4 w-4" />
                    Reprovar
                  </Button>
                  <Button
                    size="sm"
                    className="bg-status-done hover:bg-status-done/90 text-primary-foreground"
                    onClick={() => setLiberarOrdem(ordem)}
                  >
                    <CheckCircle2 className="mr-1 h-4 w-4" />
                    Liberar
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dialog — Editar ordem */}
      <Dialog open={!!editOrdem} onOpenChange={(open) => { if (!open) { setEditOrdem(null); setEditDraft(null); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Editar — {editOrdem?.produto} (Lote {editOrdem?.lote})
            </DialogTitle>
          </DialogHeader>

          {editDraft && (
            <div className="space-y-5 py-2">
              {/* Horários da ordem — só mostra quando não há registros_diários */}
              {!editDraft.hasRegistros && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Hora Início</label>
                    <input
                      type="time"
                      value={editDraft.hora_inicio}
                      onChange={(e) => setEditDraft((d) => d ? { ...d, hora_inicio: e.target.value } : d)}
                      className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Hora Fim</label>
                    <input
                      type="time"
                      value={editDraft.hora_fim}
                      onChange={(e) => setEditDraft((d) => d ? { ...d, hora_fim: e.target.value } : d)}
                      className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
              )}

              {/* Quantidade real */}
              <div className="space-y-1">
                <label className="text-sm font-medium">Quantidade Real (kg)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={editDraft.quantidade_real}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9,]/g, "");
                    setEditDraft((d) => d ? { ...d, quantidade_real: val } : d);
                  }}
                  placeholder="0,000"
                  className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {/* Registro de produção */}
              {editDraft.hasRegistros ? (
                <div className="space-y-4">
                  <p className="text-sm font-medium">Registros Diários</p>
                  {editDraft.registros.map((reg, ri) => (
                    <div key={reg.id} className="rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-3 space-y-3">
                      <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        {format(new Date(reg.data + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
                      </p>
                      {/* Horários do registro */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Início</label>
                          <input
                            type="time"
                            value={reg.hora_inicio}
                            onChange={(e) =>
                              setEditDraft((d) => {
                                if (!d) return d;
                                const regs = [...d.registros];
                                regs[ri] = { ...regs[ri], hora_inicio: e.target.value };
                                return { ...d, registros: regs };
                              })
                            }
                            className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Fim</label>
                          <input
                            type="time"
                            value={reg.hora_fim}
                            onChange={(e) =>
                              setEditDraft((d) => {
                                if (!d) return d;
                                const regs = [...d.registros];
                                regs[ri] = { ...regs[ri], hora_fim: e.target.value };
                                return { ...d, registros: regs };
                              })
                            }
                            className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                      </div>
                      {/* Itens */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs text-muted-foreground">Produção (qtd × peso)</label>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 text-xs gap-1 px-2"
                            onClick={() =>
                              setEditDraft((d) => {
                                if (!d) return d;
                                const regs = [...d.registros];
                                regs[ri] = { ...regs[ri], items: [...regs[ri].items, { qty: "", peso: "" }] };
                                return { ...d, registros: regs };
                              })
                            }
                          >
                            <Plus className="h-3 w-3" /> Linha
                          </Button>
                        </div>
                        {reg.items.map((item, ii) => (
                          <div key={ii} className="flex items-center gap-2">
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              value={item.qty}
                              onChange={(e) =>
                                setEditDraft((d) => {
                                  if (!d) return d;
                                  const regs = [...d.registros];
                                  const items = [...regs[ri].items];
                                  items[ii] = { ...items[ii], qty: e.target.value };
                                  regs[ri] = { ...regs[ri], items };
                                  return { ...d, registros: regs };
                                })
                              }
                              placeholder="Qtd"
                              className="w-20 rounded-md border border-input bg-background px-2 py-1 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                            <span className="text-muted-foreground text-sm">×</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.peso}
                              onChange={(e) => {
                                const val = e.target.value.replace(/[^0-9,]/g, "");
                                setEditDraft((d) => {
                                  if (!d) return d;
                                  const regs = [...d.registros];
                                  const items = [...regs[ri].items];
                                  items[ii] = { ...items[ii], peso: val };
                                  regs[ri] = { ...regs[ri], items };
                                  return { ...d, registros: regs };
                                });
                              }}
                              placeholder="Peso (kg)"
                              className="flex-1 rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                            {reg.items.length > 1 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-red-500"
                                onClick={() =>
                                  setEditDraft((d) => {
                                    if (!d) return d;
                                    const regs = [...d.registros];
                                    regs[ri] = { ...regs[ri], items: regs[ri].items.filter((_, i) => i !== ii) };
                                    return { ...d, registros: regs };
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium">Registro de Produção</label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs gap-1"
                      onClick={() =>
                        setEditDraft((d) =>
                          d ? { ...d, obs_linha_items: [...d.obs_linha_items, { qty: "", peso: "" }] } : d
                        )
                      }
                    >
                      <Plus className="h-3 w-3" /> Linha
                    </Button>
                  </div>
                  {editDraft.obs_linha_items.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={item.qty}
                        onChange={(e) =>
                          setEditDraft((d) => {
                            if (!d) return d;
                            const items = [...d.obs_linha_items];
                            items[idx] = { ...items[idx], qty: e.target.value };
                            return { ...d, obs_linha_items: items };
                          })
                        }
                        placeholder="Qtd"
                        className="w-20 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <span className="text-muted-foreground text-sm">×</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.peso}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9,]/g, "");
                          setEditDraft((d) => {
                            if (!d) return d;
                            const items = [...d.obs_linha_items];
                            items[idx] = { ...items[idx], peso: val };
                            return { ...d, obs_linha_items: items };
                          });
                        }}
                        placeholder="Peso (kg)"
                        className="flex-1 rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {editDraft.obs_linha_items.length > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-red-500"
                          onClick={() =>
                            setEditDraft((d) => {
                              if (!d) return d;
                              return { ...d, obs_linha_items: d.obs_linha_items.filter((_, i) => i !== idx) };
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => { setEditOrdem(null); setEditDraft(null); }}>
              Cancelar
            </Button>
            <Button onClick={saveEdit} disabled={editSaving}>
              {editSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog — Confirmar liberação */}
      <AlertDialog open={!!liberarOrdem} onOpenChange={(open) => !open && setLiberarOrdem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar liberação</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Produto</span>
                  <span className="font-semibold text-foreground">{liberarOrdem?.produto}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Lote</span>
                  <span className="font-semibold text-foreground">{liberarOrdem?.lote}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Qtd. programada</span>
                  <span className="text-foreground">{liberarOrdem ? formatKg(liberarOrdem.quantidade) : ""} kg</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="text-muted-foreground">Qtd. real produzida</span>
                  <span className="font-bold text-foreground">
                    {liberarOrdem ? (qtdReal[liberarOrdem.id] ?? liberarOrdem.quantidade) : ""} kg
                  </span>
                </div>
                {liberarOrdem && !liberarOrdem.eh_acerto && (() => {
                  const regsLib = registrosPorOrdem[liberarOrdem.id] ?? [];
                  const volsLib = calcEmbalagens(regsLib);
                  const qtdStr = qtdReal[liberarOrdem.id] ?? "";
                  const qtdNum = qtdStr
                    ? parseFloat(qtdStr.replace(",", "."))
                    : typeof liberarOrdem.quantidade_real === "number"
                    ? liberarOrdem.quantidade_real
                    : null;
                  const somaVol = volsLib.reduce((s, v) => s + v.qty * v.peso, 0);
                  const divergente = qtdNum != null && somaVol > 0 && Math.abs(somaVol - qtdNum) >= 0.001;
                  return (
                    <>
                      <div className="border-t pt-2 space-y-1">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Será enviado para a Expedição</p>
                        <p className="font-semibold text-foreground">
                          {qtdNum != null ? formatKg(qtdNum) : "—"} kg
                          {volsLib.length > 0 && (
                            <span className="font-normal text-muted-foreground"> ({formatEmbalagens(volsLib)})</span>
                          )}
                        </p>
                      </div>
                      {divergente && (
                        <div className="rounded-md bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 px-3 py-2">
                          <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                            ⚠ Os valores não batem. Deseja liberar mesmo assim?
                          </p>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-status-done hover:bg-status-done/90"
              onClick={async () => { await liberar(liberarOrdem); setLiberarOrdem(null); }}
            >
              Confirmar Liberação
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog — Excluir registro diário */}
      <AlertDialog open={!!deleteRegistro} onOpenChange={(open) => { if (!open) setDeleteRegistro(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir registro?</AlertDialogTitle>
            <AlertDialogDescription>
              Este registro de produção será deletado permanentemente. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletandoRegistro}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={handleDeleteRegistro}
              disabled={deletandoRegistro}
            >
              {deletandoRegistro && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog — Confirmar impressão p/ produção */}
      <AlertDialog open={!!confirmImpressaoProducao} onOpenChange={(open) => { if (!open) setConfirmImpressaoProducao(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar impressão</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                {confirmImpressaoProducao && (() => {
                  const total = confirmImpressaoProducao.volumes.reduce((s, v) => s + v.qty, 0);
                  const resumo = confirmImpressaoProducao.volumes
                    .map((v) => `${v.qty} × ${formatKg(v.peso)} kg`)
                    .join(" + ");
                  return <span>Serão impressas <strong>{total}</strong> etiqueta{total !== 1 ? "s" : ""}: {resumo}.</span>;
                })()}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!confirmImpressaoProducao) return;
                const { ordem, volumes, dataProd } = confirmImpressaoProducao;
                setConfirmImpressaoProducao(null);
                const doPrint = async (validade?: string) => {
                  const { imprimirEtiquetasProducao } = await import('@/lib/printEtiqueta');
                  await imprimirEtiquetasProducao(
                    { produto: ordem.produto, marca: ordem.marca, lote: ordem.lote, dataProd, validade },
                    volumes,
                  );
                };
                if (getClasse(ordem.produto) === 'ADT') {
                  const iso = (() => { const [d, m, y] = dataProd.split('/'); return `${y}-${m}-${d}`; })();
                  setAdtDialog({ lote: ordem.lote, dataProdISO: iso, onConfirm: (v) => { setAdtDialog(null); doPrint(v); } });
                } else {
                  await doPrint();
                }
              }}
            >
              Imprimir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog — ZPL Etiqueta Zebra */}
      <Dialog open={!!zplAtivo} onOpenChange={(open) => { if (!open) { setZplAtivo(null); setZplCopiado(false); } }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Printer className="h-4 w-4" />
              Etiqueta ZPL — Zebra ZD220
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <p className="text-xs text-muted-foreground">
              Copie o código abaixo e envie para a impressora via BrowserPrint, Zebra Setup Utilities ou outro método de impressão raw.
            </p>
            <textarea
              readOnly
              value={zplAtivo ?? ""}
              rows={14}
              className="w-full rounded-md border dark:border-gray-600 bg-muted/40 dark:bg-gray-800 dark:text-gray-300 px-3 py-2 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-ring resize-none"
              onClick={(e) => (e.target as HTMLTextAreaElement).select()}
            />
          </div>
          <DialogFooter className="gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (!zplAtivo) return;
                await navigator.clipboard.writeText(zplAtivo);
                setZplCopiado(true);
                setTimeout(() => setZplCopiado(false), 2500);
              }}
            >
              {zplCopiado ? "Copiado ✓" : "Copiar ZPL"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={bpEnviando}
              onClick={async () => {
                if (!zplAtivo) return;
                const bp = (window as any).BrowserPrint;
                if (!bp) {
                  toast({ title: "BrowserPrint não encontrado", description: "Instale o Zebra BrowserPrint e recarregue a página.", variant: "destructive" });
                  return;
                }
                setBpEnviando(true);
                bp.getLocalDevices(
                  (devices: any) => {
                    const printer = devices?.printer?.[0];
                    if (!printer) {
                      toast({ title: "Nenhuma impressora encontrada via BrowserPrint", variant: "destructive" });
                      setBpEnviando(false);
                      return;
                    }
                    printer.send(
                      zplAtivo,
                      () => { toast({ title: "Etiqueta enviada para a impressora!" }); setBpEnviando(false); },
                      (err: any) => { toast({ title: "Erro ao enviar", description: String(err), variant: "destructive" }); setBpEnviando(false); }
                    );
                  },
                  () => { toast({ title: "Erro ao conectar ao BrowserPrint", variant: "destructive" }); setBpEnviando(false); },
                  "printer"
                );
              }}
            >
              {bpEnviando && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
              Enviar via BrowserPrint
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { setZplAtivo(null); setZplCopiado(false); }}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog — Adicionar Registro Diário */}
      <Dialog open={!!novoRegOrdem} onOpenChange={(open) => { if (!open) setNovoRegOrdem(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adicionar Registro — {novoRegOrdem?.produto}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <label className="text-sm font-medium">Data</label>
              <input
                type="date"
                value={novoRegData}
                onChange={(e) => setNovoRegData(e.target.value)}
                className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-sm font-medium">Hora Início</label>
                <input
                  type="time"
                  value={novoRegHoraInicio}
                  onChange={(e) => setNovoRegHoraInicio(e.target.value)}
                  className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Hora Fim</label>
                <input
                  type="time"
                  value={novoRegHoraFim}
                  onChange={(e) => setNovoRegHoraFim(e.target.value)}
                  className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Itens de Produção (qtd × peso)</label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 text-xs gap-1 px-2"
                  onClick={() => setNovoRegItems((prev) => [...prev, { qty: "", peso: "" }])}
                >
                  <Plus className="h-3 w-3" /> Linha
                </Button>
              </div>
              {novoRegItems.map((item, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={item.qty}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "");
                      setNovoRegItems((prev) => prev.map((it, idx) => idx === i ? { ...it, qty: val } : it));
                    }}
                    placeholder="Qtd"
                    className="w-20 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="text-muted-foreground text-sm shrink-0">×</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={item.peso}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9,]/g, "");
                      setNovoRegItems((prev) => prev.map((it, idx) => idx === i ? { ...it, peso: val } : it));
                    }}
                    placeholder="Peso (kg)"
                    className="flex-1 rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {novoRegItems.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-red-500"
                      onClick={() => setNovoRegItems((prev) => prev.filter((_, idx) => idx !== i))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNovoRegOrdem(null)} disabled={novoRegSaving}>
              Cancelar
            </Button>
            <Button onClick={salvarNovoRegistro} disabled={novoRegSaving}>
              {novoRegSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog — Reprovar */}
      <AlertDialog open={!!reprovarOrdem} onOpenChange={(open) => !open && setReprovarOrdem(null)}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Reprovar ordem</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p>
                  <strong>{reprovarOrdem?.produto}</strong> (Lote {reprovarOrdem?.lote}) — escolha como reprovar:
                </p>
                {/* Opção 1 */}
                <button
                  type="button"
                  onClick={() => setReprovarTipo("normal")}
                  className={`w-full text-left rounded-lg border-2 p-3 transition-colors ${reprovarTipo === "normal" ? "border-red-500 bg-red-50 dark:bg-red-900/20" : "border-muted hover:border-red-300 dark:border-gray-600"}`}
                >
                  <p className="font-semibold text-red-700 dark:text-red-400">Reprovar — volta pra linha</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    kg <strong>não conta</strong> em nenhum lugar. OP retorna para Aguardando Linha para reprocesso. Parada de processo registrada automaticamente.
                  </p>
                </button>
                {/* Opção 2 */}
                <button
                  type="button"
                  onClick={() => setReprovarTipo("contando_volume")}
                  className={`w-full text-left rounded-lg border-2 p-3 transition-colors ${reprovarTipo === "contando_volume" ? "border-orange-500 bg-orange-50 dark:bg-orange-900/20" : "border-muted hover:border-orange-300 dark:border-gray-600"}`}
                >
                  <p className="font-semibold text-orange-700 dark:text-orange-400">Reprovar e concluir — contar volume</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    O material foi extrusado e <strong>existe fisicamente</strong>. kg conta no volume total (mas <strong>não</strong> no kg/h). OP é <strong>concluída</strong> (não volta pra linha). Crie uma nova OP manualmente para refazer.
                  </p>
                </button>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="px-6 pb-2 space-y-1">
            <label className="text-sm font-medium">Motivo da reprovação</label>
            <textarea
              value={motivoReprovacao}
              onChange={(e) => setMotivoReprovacao(e.target.value)}
              placeholder="Descreva o motivo..."
              rows={3}
              className="w-full rounded-md border border-input dark:border-gray-600 bg-background dark:bg-gray-800 dark:text-white px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <AlertDialogFooter className="gap-2 flex-wrap">
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {reprovarTipo === "normal" ? (
              <AlertDialogAction
                className="bg-red-600 hover:bg-red-700"
                onClick={async () => { await reprovar(reprovarOrdem); setReprovarOrdem(null); }}
              >
                <XCircle className="mr-1 h-4 w-4" />
                Reprovar — volta pra linha
              </AlertDialogAction>
            ) : (
              <AlertDialogAction
                className="bg-orange-600 hover:bg-orange-700"
                onClick={async () => { await reprovarContandoVolume(reprovarOrdem); setReprovarOrdem(null); }}
              >
                <XCircle className="mr-1 h-4 w-4" />
                Reprovar e concluir — contar volume
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {adtDialog && (
        <AdtValidadeDialog
          open={true}
          lote={adtDialog.lote}
          dataProdISO={adtDialog.dataProdISO}
          onConfirm={adtDialog.onConfirm}
          onCancel={() => setAdtDialog(null)}
        />
      )}
    </div>
  );
}
