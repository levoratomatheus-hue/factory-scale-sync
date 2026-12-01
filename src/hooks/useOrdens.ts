import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";

export function useOrdens(date?: string) {
  const [ordens, setOrdens] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const today = useMemo(() => date || format(new Date(), 'yyyy-MM-dd'), [date]);
  const instanceId = useRef(`${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const fetchOrdens = useCallback(async () => {
    let query = supabase.from("ordens").select("id, produto, lote, quantidade, status, posicao, posicao_balanca, balanca, linha, obs, marca, requer_mistura, orientacoes, formula_id, tamanho_batelada, data_programacao, hora_inicio, hora_fim, obs_linha, motivo_reprovacao, data_reprovacao, quantidade_real, temperaturas, bateladas_feitas, obs_pausa, eh_acerto, liberada_linha, linha_iniciada").order("posicao", { ascending: true, nullsFirst: false }).limit(500);

    if (date) {
      query = query.eq("data_programacao", today);
    } else {
      query = query.neq("status", "concluido");
    }

    const { data, error } = await query;
    if (!error && data) setOrdens(data);
    setLoading(false);
  }, [today]);

  const fetchOrdensRef = useRef(fetchOrdens);
  fetchOrdensRef.current = fetchOrdens;

  useEffect(() => {
    fetchOrdensRef.current();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channelName = `ordens-realtime-${date ?? "all"}-${instanceId.current}`;
    const channel = supabase
      .channel(channelName)
      .on("postgres_changes", { event: "*", schema: "public", table: "ordens" }, () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchOrdensRef.current(), 1500);
      })
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [date]);

  // Called when weighing is done — next status depends on requer_mistura flag
  const concluirOrdem = useCallback(async (ordemId: string): Promise<string | null> => {
    const ordem = ordens.find((o) => o.id === ordemId);
    if (!ordem) return `Ordem ${ordemId} não encontrada no estado local`;

    // Lê as marcações direto do banco (a linha pode ter iniciado agora há pouco)
    const { data: fresh } = await (supabase as any)
      .from("ordens").select("liberada_linha, linha_iniciada").eq("id", ordemId).single();

    let proximoStatus = ordem.requer_mistura === false
      ? ((ordem as any).eh_acerto ? "aguardando_liberacao" : "aguardando_linha")
      : "aguardando_mistura";
    if (fresh?.liberada_linha) {
      // Liberada antes: se a linha já iniciou, continua em linha; senão vai pra fila da linha
      proximoStatus = fresh.linha_iniciada ? "em_linha" : "aguardando_linha";
    }

    const { error } = await supabase
      .from("ordens")
      .update({ status: proximoStatus, liberada_linha: false, linha_iniciada: false } as any)
      .eq("id", ordemId);

    if (error) return error.message;

    supabase.from("historico").insert({
      ordem_id: ordemId,
      status_anterior: ordem.status,
      status_novo: proximoStatus,
    });

    return null;
  }, [ordens]);

  const initBalanca = useCallback(async (balanca: number): Promise<string | null> => {
    const { data } = await supabase
      .from("ordens")
      .select("id, status, balanca, posicao_balanca, requer_mistura")
      .eq("balanca", balanca)
      .in("status", ["pendente", "em_pesagem"])
      .order("posicao_balanca", { ascending: true, nullsFirst: false });

    if (!data || data.length === 0) return null;

    const hasEmPesagem = data.some((o: any) => o.status === "em_pesagem");
    if (hasEmPesagem) return null;

    const firstPendente = data.find((o: any) => o.status === "pendente");
    if (!firstPendente) return null;

    const { error } = await supabase
      .from("ordens")
      .update({ status: "em_pesagem" })
      .eq("id", firstPendente.id);

    if (error) return error.message;

    supabase.from("historico").insert({
      ordem_id: firstPendente.id,
      status_anterior: "pendente",
      status_novo: "em_pesagem",
    });

    return null;
  }, []);

  return { ordens, loading, concluirOrdem, initBalanca, fetchOrdens };
}

export function useHistorico(dataInicio?: string, dataFim?: string) {
  const [ordens, setOrdens] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchHistorico = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from("ordens")
      .select("id, lote, produto, quantidade, hora_inicio, hora_fim, quantidade_real, linha, balanca, data_programacao, status, marca, data_conclusao, formula_id, obs, obs_laboratorio, obs_linha, motivo_reprovacao, data_reprovacao, temperaturas, conclusao_direta")
      .eq("status", "concluido")
      .neq("eh_acerto", true)
      .order("data_conclusao", { ascending: false })
      .limit(500);

    if (dataInicio) query = query.gte("data_programacao", dataInicio);
    if (dataFim) query = query.lte("data_programacao", dataFim);

    const { data, error } = await query;
    if (!error && data) setOrdens(data);
    setLoading(false);
  }, [dataInicio, dataFim]);

  const fetchHistoricoRef = useRef(fetchHistorico);
  fetchHistoricoRef.current = fetchHistorico;

  useEffect(() => {
    fetchHistoricoRef.current();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`historico-realtime-${dataInicio ?? "all"}-${dataFim ?? ""}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ordens" }, () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchHistoricoRef.current(), 1500);
      })
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [dataInicio, dataFim]);

  return { ordens, loading };
}

export function useAnalises(dataInicio: string, dataFim: string) {
  const [ordens, setOrdens] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAnalises = useCallback(async () => {
    setLoading(true);
    const PAGE = 1000;
    const all: any[] = [];
    // OPs regulares: filtradas por data_programacao
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from("ordens")
        .select("id, quantidade, quantidade_real, conclusao_direta, hora_inicio, hora_fim, linha, data_programacao, formula_id, produto")
        .eq("status", "concluido")
        .neq("eh_acerto", true)
        .eq("conclusao_direta", false)
        .gte("data_programacao", dataInicio)
        .lte("data_programacao", dataFim)
        .order("data_programacao", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error || !data) break;
      all.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    // OPs concluídas direto (pré-programação): filtradas por data_conclusao
    from = 0;
    while (true) {
      const { data, error } = await supabase
        .from("ordens")
        .select("id, quantidade, quantidade_real, conclusao_direta, hora_inicio, hora_fim, linha, data_programacao, formula_id, produto")
        .eq("status", "concluido")
        .neq("eh_acerto", true)
        .eq("conclusao_direta", true)
        .gte("data_conclusao", dataInicio)
        .lte("data_conclusao", `${dataFim}T23:59:59.999`)
        .order("data_conclusao", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error || !data) break;
      all.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    setOrdens(all);
    setLoading(false);
  }, [dataInicio, dataFim]);

  useEffect(() => {
    fetchAnalises();
  }, [fetchAnalises]);

  return { ordens, loading };
}

export function useParadasLinha(linha: number, data: string) {
  const [paradas, setParadas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchParadas = useCallback(async () => {
    setLoading(true);
    const { data: rows, error } = await supabase
      .from("paradas")
      .select("id, linha, data, motivo, hora_inicio, hora_fim")
      .eq("linha", linha)
      .eq("data", data)
      .order("hora_inicio", { ascending: true });
    if (!error && rows) setParadas(rows);
    setLoading(false);
  }, [linha, data]);

  const fetchParadasRef = useRef(fetchParadas);
  fetchParadasRef.current = fetchParadas;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchParadasRef.current();
    const channel = supabase
      .channel(`paradas-linha-${linha}-${data}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "paradas", filter: `linha=eq.${linha}` }, () => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => fetchParadasRef.current(), 1500);
      })
      .subscribe();
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      supabase.removeChannel(channel);
    };
  }, [linha, data]);

  return { paradas, loading, fetchParadas };
}

export function useParadasAnalises(dataInicio: string | null, dataFim: string | null) {
  const [paradas, setParadas] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchParadas = useCallback(async () => {
    if (!dataInicio || !dataFim) { setParadas([]); setLoading(false); return; }
    setLoading(true);
    const PAGE = 1000;
    const all: any[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from("paradas")
        .select("linha, data, motivo, hora_inicio, hora_fim, ordem_id")
        .gte("data", dataInicio)
        .lte("data", dataFim)
        .range(from, from + PAGE - 1);
      if (error || !data) break;
      all.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    setParadas(all);
    setLoading(false);
  }, [dataInicio, dataFim]);

  useEffect(() => {
    fetchParadas();
  }, [fetchParadas]);

  return { paradas, loading };
}

export function useRegistrosDiariosOrdem(ordemId: string | null) {
  const [registros, setRegistros] = useState<any[]>([]);

  const fetchRegistros = useCallback(async () => {
    if (!ordemId) { setRegistros([]); return; }
    const { data } = await (supabase as any)
      .from("registros_diarios")
      .select("id, ordem_id, data, hora_inicio, hora_fim, registro_producao, reprovado")
      .eq("ordem_id", ordemId)
      .order("data", { ascending: true });
    setRegistros(data ?? []);
  }, [ordemId]);

  const fetchRegistrosRef = useRef(fetchRegistros);
  fetchRegistrosRef.current = fetchRegistros;

  useEffect(() => {
    fetchRegistrosRef.current();
    if (!ordemId) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`reg-diarios-${ordemId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "registros_diarios", filter: `ordem_id=eq.${ordemId}` }, () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => fetchRegistrosRef.current(), 1500);
      })
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [ordemId]);

  return { registros, fetchRegistros };
}

export function useRegistrosDiariosAnalises(dataInicio: string | null, dataFim: string | null) {
  const [registros, setRegistros] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchRegistros = useCallback(async () => {
    if (!dataInicio || !dataFim) { setRegistros([]); setLoading(false); return; }
    setLoading(true);
    const PAGE = 1000;
    const all: any[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await (supabase as any)
        .from("registros_diarios")
        .select("ordem_id, data, hora_inicio, hora_fim, registro_producao, reprovado, contou_volume, ordens(linha, quantidade, quantidade_real, formula_id, produto, lote, tipo_reprovacao, motivo_reprovacao)")
        .gte("data", dataInicio)
        .lte("data", dataFim)
        .or("reprovado.eq.false,contou_volume.eq.true")
        .range(from, from + PAGE - 1);
      if (error || !data) break;
      all.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    setRegistros(all);
    setLoading(false);
  }, [dataInicio, dataFim]);

  useEffect(() => {
    fetchRegistros();
  }, [fetchRegistros]);

  return { registros, loading };
}
