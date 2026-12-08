/**
 * formulasCache.ts
 *
 * Helper centralizado para carregar a tabela `formulas` inteira.
 *
 * Estratégia de cache em camadas:
 *  1. Memória (módulo JS) — mais rápido, dura enquanto a aba estiver aberta.
 *  2. IndexedDB (banco zc-cache, store kv, chave formulas_v2) — sobrevive a
 *     recarregamentos de página.
 *
 * Lógica de revalidação:
 *  - A cada 5 min faz uma contagem leve (head: true). Se o total não mudou
 *    e o cache tem menos de 12 h, reutiliza sem baixar nada.
 *  - Baixa tudo de novo se o total mudou ou se passou 12 h.
 *  - Páginas baixadas em lotes de 6 por vez, ordenadas por formula_id + sequencia.
 *  - Duas chamadas simultâneas compartilham a mesma Promise em andamento.
 *  - Se a contagem falhar, usa o cache existente.
 *  - Se uma página falhar, retorna o que veio mas não salva no IndexedDB.
 */
import { supabase } from "@/integrations/supabase/client";

export type FormulaRow = {
  formula_id: string;
  materia_prima: string;
  percentual: number;
  cod_mp: string | null;
};

const PAGE_SIZE      = 1_000;
const CHECK_TTL_MS   = 30 * 60 * 1_000;   // 30 min — intervalo de contagem leve
const HARD_TTL_MS    = 12 * 60 * 60 * 1_000; // 12 h — força re-download
const CONCURRENCY    = 6;                  // lotes de páginas por vez
const IDB_DB_NAME    = "zc-cache";
const IDB_STORE      = "kv";
const IDB_KEY        = "formulas_v2";

// ─── Cache em memória ────────────────────────────────────────────────────────

type MemCache = {
  rows: FormulaRow[];
  total: number;
  fetchedAt: number;
  checkedAt: number;
};

let _mem: MemCache | null = null;
let _inflight: Promise<FormulaRow[]> | null = null;

// ─── IndexedDB helpers ───────────────────────────────────────────────────────

async function idbGet(): Promise<MemCache | null> {
  try {
    const db = await openIdb();
    return new Promise((resolve) => {
      const tx  = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as MemCache) ?? null);
      req.onerror   = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbPut(value: MemCache): Promise<void> {
  try {
    const db = await openIdb();
    return new Promise((resolve) => {
      const tx  = db.transaction(IDB_STORE, "readwrite");
      const req = tx.objectStore(IDB_STORE).put(value, IDB_KEY);
      req.onsuccess = () => resolve();
      req.onerror   = () => resolve();
    });
  } catch {
    // sem IndexedDB — só memória
  }
}

async function idbDelete(): Promise<void> {
  try {
    const db = await openIdb();
    return new Promise((resolve) => {
      const tx  = db.transaction(IDB_STORE, "readwrite");
      const req = tx.objectStore(IDB_STORE).delete(IDB_KEY);
      req.onsuccess = () => resolve();
      req.onerror   = () => resolve();
    });
  } catch {
    // sem IndexedDB — ignora
  }
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = (e) => resolve((e.target as IDBOpenDBRequest).result);
    req.onerror   = () => reject(req.error);
  });
}

// ─── Download paginado ───────────────────────────────────────────────────────

async function downloadAll(numPages: number): Promise<{ rows: FormulaRow[]; partial: boolean }> {
  const rows: FormulaRow[] = [];
  let partial = false;

  for (let start = 0; start < numPages; start += CONCURRENCY) {
    const batch = Array.from(
      { length: Math.min(CONCURRENCY, numPages - start) },
      (_, j) => {
        const page = start + j;
        return (supabase as any)
          .from("formulas")
          .select("formula_id, materia_prima, percentual, cod_mp")
          .order("formula_id",  { ascending: true })
          .order("sequencia",   { ascending: true })
          .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      },
    );

    const results = await Promise.all(batch);
    for (const res of results) {
      if (res.error) {
        partial = true;
      } else if (res.data) {
        rows.push(...(res.data as FormulaRow[]));
      }
    }
  }

  return { rows, partial };
}

// ─── API pública ─────────────────────────────────────────────────────────────

export async function fetchAllFormulas(): Promise<FormulaRow[]> {
  // Se já tem download em andamento, espera o mesmo
  if (_inflight) return _inflight;

  _inflight = _fetchAllFormulasImpl().finally(() => {
    _inflight = null;
  });
  return _inflight;
}

async function _fetchAllFormulasImpl(): Promise<FormulaRow[]> {
  const now = Date.now();

  // 1. Carrega do IndexedDB se a memória estiver vazia (reload de página)
  if (!_mem) {
    _mem = await idbGet();
  }

  // 2. Se ainda não passou o intervalo de checagem, usa o cache direto
  if (_mem && now - _mem.checkedAt < CHECK_TTL_MS) {
    return _mem.rows;
  }

  // 3. Contagem leve para decidir se precisa baixar
  let total: number | null = null;
  try {
    const { count } = await (supabase as any)
      .from("formulas")
      .select("*", { count: "exact", head: true });
    total = count ?? 0;
  } catch {
    // falha na contagem — usa cache existente se houver
    if (_mem) {
      _mem = { ..._mem, checkedAt: now };
      return _mem.rows;
    }
    // sem cache nenhum: tenta baixar mesmo assim com total desconhecido
  }

  // 4. Decide se reutiliza o cache
  const cacheValida =
    _mem &&
    total !== null &&
    _mem.total === total &&
    now - _mem.fetchedAt < HARD_TTL_MS;

  if (cacheValida) {
    _mem = { ..._mem!, checkedAt: now };
    await idbPut(_mem);
    return _mem.rows;
  }

  // 5. Precisa baixar tudo
  if (total === 0) {
    const fresh: MemCache = { rows: [], total: 0, fetchedAt: now, checkedAt: now };
    _mem = fresh;
    await idbPut(fresh);
    return [];
  }

  const effectiveTotal = total ?? (_mem?.total ?? 0);
  const numPages = Math.ceil(effectiveTotal / PAGE_SIZE);

  const { rows, partial } = await downloadAll(numPages);

  if (!partial) {
    const fresh: MemCache = {
      rows,
      total: effectiveTotal,
      fetchedAt: now,
      checkedAt: now,
    };
    _mem = fresh;
    await idbPut(fresh);
  } else {
    // Alguma página falhou — guarda em memória mas não no IndexedDB
    _mem = {
      rows,
      total: effectiveTotal,
      fetchedAt: now,
      checkedAt: now,
    };
  }

  return rows;
}

/** Invalida o cache em memória e no IndexedDB. */
export function invalidateFormulasCache(): void {
  _mem = null;
  idbDelete(); // fire-and-forget
}
