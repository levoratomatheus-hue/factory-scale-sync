import { useState, useCallback, useMemo, useEffect, memo, ReactNode, lazy, Suspense } from 'react';
import { TabIsActiveCtx } from '@/hooks/useOrdensRealtime';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { supabase } from '@/integrations/supabase/client';
import { LayoutDashboard, Scale, PlusCircle, History, FileUp, LogOut, Loader2, FlaskConical, Factory, ShieldCheck, CalendarDays, BarChart2, ChevronDown, Package, Briefcase, ClipboardList, Wrench, Settings, Home, Hammer, Sun, Moon, PauseCircle, Sheet, TestTube2, ShoppingCart, Recycle, Palette, Inbox, ArrowLeftRight, Search, Boxes, Hash, Truck, Printer, Users } from 'lucide-react';
import Login from './Login';

// Recarrega uma vez se um chunk JS não existir mais no servidor após deploy.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(() =>
    factory().catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      const isChunkError =
        msg.includes('Failed to fetch') ||
        msg.includes('Failed to load') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('error loading dynamically imported module') ||
        (err instanceof Error && err.name === 'ChunkLoadError');
      if (isChunkError && !sessionStorage.getItem('zc_chunk_reload')) {
        sessionStorage.setItem('zc_chunk_reload', '1');
        window.location.reload();
        return new Promise(() => {}) as unknown as Promise<{ default: T }>;
      }
      throw err;
    })
  );
}

const importPainelGestor             = () => import('./PainelGestor');
const importPainelProgramacao        = () => import('./PainelProgramacao');
const importPainelProgramacaoBalanca = () => import('./PainelProgramacaoBalanca');
const importPainelLinha              = () => import('./PainelLinha');
const importPainelAnalises           = () => import('./PainelAnalises');
const importPainelLiberacao          = () => import('./PainelLiberacao');
const importHistoricoBalancas        = () => import('./HistoricoBalancas');

const PainelGestor             = lazyWithRetry(importPainelGestor);
const PainelBalanca            = lazyWithRetry(() => import('./PainelBalanca'));
const CadastroOperadores       = lazyWithRetry(() => import('./CadastroOperadores'));
const HistoricoBalancas        = lazyWithRetry(importHistoricoBalancas);
const PainelMistura            = lazyWithRetry(() => import('./PainelMistura'));
const PainelLinha              = lazyWithRetry(importPainelLinha);
const CriarOrdem               = lazyWithRetry(() => import('./CriarOrdem'));
const PainelHistorico          = lazyWithRetry(() => import('./PainelHistorico'));
const PainelAnalises           = lazyWithRetry(importPainelAnalises);
const PainelLiberacao          = lazyWithRetry(importPainelLiberacao);
const ImportarProgramacao      = lazyWithRetry(() => import('./ImportarProgramacao'));
const ImportarExcelLab         = lazyWithRetry(() => import('./ImportarExcelLab'));
const PainelProgramacao        = lazyWithRetry(importPainelProgramacao);
const PainelProgramacaoBalanca = lazyWithRetry(importPainelProgramacaoBalanca);
const PainelConsultaFormula   = lazyWithRetry(() => import('./PainelConsultaFormula'));
const PainelComercial         = lazyWithRetry(() => import('./PainelComercial'));
const CadastroEquipamentos    = lazyWithRetry(() => import('./CadastroEquipamentos'));
const EstoqueManutencao       = lazyWithRetry(() => import('./EstoqueManutencao'));
const AbrirOS                 = lazyWithRetry(() => import('./AbrirOS'));
const PainelManutencao        = lazyWithRetry(() => import('./PainelManutencao'));
const PainelAnaliseManutencao   = lazyWithRetry(() => import('./PainelAnaliseManutencao'));
const FerramentasManutencao     = lazyWithRetry(() => import('./FerramentasManutencao'));
const PreventivasManutencao     = lazyWithRetry(() => import('./PreventivasManutencao'));
const HistoricoParadas          = lazyWithRetry(() => import('./HistoricoParadas'));
const ConsumoMP                 = lazyWithRetry(() => import('./ConsumoMPTabs'));
const ComprasConsumo            = lazyWithRetry(() => import('./ComprasConsumo'));
const ComprasMediaMensal        = lazyWithRetry(() => import('./ComprasMediaMensal'));
const Reaproveitamento              = lazyWithRetry(() => import('./Reaproveitamento'));
const PainelAnaliseReaproveitamento = lazyWithRetry(() => import('./PainelAnaliseReaproveitamento'));
const ControleMPTestada             = lazyWithRetry(() => import('./ControleMPTestada'));
const ControleCor                   = lazyWithRetry(() => import('./ControleCor'));
const PreProgramacao                = lazyWithRetry(() => import('./PreProgramacao'));
const EstoqueMP                     = lazyWithRetry(() => import('./EstoqueMP'));
const EstoqueMPPG                   = lazyWithRetry(() => import('./EstoqueMPPG'));
const HistoricoMovimentacoesMP      = lazyWithRetry(() => import('./HistoricoMovimentacoesMP'));
const ConferenciaEstoque            = lazyWithRetry(() => import('./ConferenciaEstoque'));
const CodigosInternosMP             = lazyWithRetry(() => import('./CodigosInternosMP'));
const ConsultaProducaoProduto       = lazyWithRetry(() => import('./ConsultaProducaoProduto'));
const ReunioesOperador              = lazyWithRetry(() => import('./ReunioesOperador'));
const GestaoReunioes                = lazyWithRetry(() => import('./GestaoReunioes'));
const GestaoRNC                     = lazyWithRetry(() => import('./GestaoRNC'));
const Faltas                        = lazyWithRetry(() => import('./Faltas'));
const PainelExpedicao               = lazyWithRetry(() => import('./PainelExpedicao'));
const PainelPigma                   = lazyWithRetry(() => import('./PainelPigma'));
const GeradorEtiqueta               = lazyWithRetry(() => import('./GeradorEtiqueta'));
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { useTemReuniaoAberta } from '@/hooks/useTemReuniaoAberta';
import { AlertaRelatorioMP } from '@/components/AlertaRelatorioMP';
import { cn } from '@/lib/utils';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';

type TabGestorId =
  | 'gestor' | 'programacao' | 'programacao_balanca' | 'pre_programacao' | 'criar' | 'historico' | 'importar' | 'importar_excel'
  | 'balanca1' | 'balanca2' | 'cadastro_operadores' | 'historico_balancas'
  | 'mistura'
  | 'linha1' | 'linha2' | 'linha3' | 'linha4' | 'linha5'
  | 'liberacao'
  | 'analises'
  | 'consulta_formula'
  | 'consulta_producao_produto'
  | 'comercial'
  | 'painel_manutencao' | 'cadastro_equipamentos' | 'abrir_os' | 'analise_manutencao' | 'estoque_manutencao' | 'ferramentas_manutencao' | 'preventivas_manutencao'
  | 'historico_paradas'
  | 'consumo_mp'
  | 'compras_consumo' | 'compras_media_mensal'
  | 'reaproveitamento'
  | 'analise_reaproveitamento'
  | 'mp_testadas'
  | 'controle_cor'
  | 'estoque_mp'
  | 'estoque_mp_pg'
  | 'historico_mov_mp'
  | 'conferencia_estoque'
  | 'codigos_internos_mp'
  | 'reunioes_gestao'
  | 'reunioes_operador'
  | 'faltas'
  | 'rnc'
  | 'expedicao'
  | 'pigma'
  | 'gerador_etiqueta';

const gruposGestor = [
  {
    id: 'pesagem',
    label: 'Pesagem',
    icon: Scale,
    items: [
      { id: 'balanca1'            as TabGestorId, label: 'Balança 1',         icon: Scale },
      { id: 'balanca2'            as TabGestorId, label: 'Balança 2',         icon: Scale },
      { id: 'historico_balancas'  as TabGestorId, label: 'Histórico',          icon: Scale },
    ],
  },
  {
    id: 'mistura',
    label: 'Mistura',
    icon: FlaskConical,
    items: [
      { id: 'mistura' as TabGestorId, label: 'Mistura', icon: FlaskConical },
    ],
  },
  {
    id: 'linhas',
    label: 'Linhas',
    icon: Factory,
    items: [
      { id: 'linha1' as TabGestorId, label: 'Linha 1', icon: Factory },
      { id: 'linha2' as TabGestorId, label: 'Linha 2', icon: Factory },
      { id: 'linha3' as TabGestorId, label: 'Linha 3', icon: Factory },
      { id: 'linha4' as TabGestorId, label: 'Linha 4', icon: Factory },
      { id: 'linha5' as TabGestorId, label: 'Linha 5', icon: Factory },
    ],
  },
  {
    id: 'qualidade',
    label: 'Qualidade',
    icon: ShieldCheck,
    items: [
      { id: 'liberacao'       as TabGestorId, label: 'Liberação',           icon: ShieldCheck  },
      { id: 'expedicao'       as TabGestorId, label: 'Expedição',           icon: Truck        },
      { id: 'pigma'           as TabGestorId, label: 'Pigma',               icon: Package      },
      { id: 'rnc'             as TabGestorId, label: 'Reclamações (RNC)',   icon: ClipboardList },
      { id: 'gerador_etiqueta' as TabGestorId, label: 'Gerador de Etiqueta', icon: Printer      },
    ],
  },
  {
    id: 'analises',
    label: 'Análises',
    icon: BarChart2,
    items: [
      { id: 'analises' as TabGestorId, label: 'Análises da Produção', icon: BarChart2 },
      { id: 'historico_paradas' as TabGestorId, label: 'Histórico de Paradas', icon: PauseCircle },
    ],
  },
  {
    id: 'gestao',
    label: 'Gestão',
    icon: LayoutDashboard,
    items: [
      { id: 'gestor'      as TabGestorId, label: 'Painel do Gestor', icon: LayoutDashboard },
      { id: 'pre_programacao'     as TabGestorId, label: 'Pré-Programação',       icon: Inbox },
      { id: 'programacao'         as TabGestorId, label: 'Programação',           icon: CalendarDays },
      { id: 'programacao_balanca' as TabGestorId, label: 'Programação Balanças',  icon: CalendarDays },
      { id: 'criar'               as TabGestorId, label: 'Nova Ordem',            icon: PlusCircle },
      { id: 'historico'           as TabGestorId, label: 'Histórico',             icon: History },
      { id: 'cadastro_operadores' as TabGestorId, label: 'Operadores',            icon: Users },
      { id: 'faltas'              as TabGestorId, label: 'Faltas',                icon: Users },
      { id: 'reunioes_gestao'     as TabGestorId, label: 'Reuniões',              icon: CalendarDays },
      { id: 'consulta_formula'          as TabGestorId, label: 'Consulta por Fórmula',  icon: ClipboardList },
      { id: 'consulta_producao_produto' as TabGestorId, label: 'Consulta por Produto',   icon: Search },
      { id: 'reunioes_operador'         as TabGestorId, label: 'Reuniões abertas',        icon: CalendarDays },
      { id: 'importar'                  as TabGestorId, label: 'Importar',               icon: FileUp },
      { id: 'importar_excel' as TabGestorId, label: 'Importar Excel Lab', icon: Sheet  },
    ],
  },
] as const;

const manutencaoItems = [
  { id: 'painel_manutencao'       as TabGestorId, label: 'Painel de Manutenção',    icon: Wrench    },
  { id: 'analise_manutencao'      as TabGestorId, label: 'Análise de Manutenção',   icon: BarChart2 },
  { id: 'preventivas_manutencao'  as TabGestorId, label: 'Preventivas',             icon: CalendarDays },
  { id: 'cadastro_equipamentos'   as TabGestorId, label: 'Equipamentos',            icon: Settings  },
  { id: 'abrir_os'                as TabGestorId, label: 'Abrir OS',                icon: PlusCircle },
  { id: 'estoque_manutencao'      as TabGestorId, label: 'Estoque',                 icon: Package   },
  { id: 'ferramentas_manutencao'  as TabGestorId, label: 'Ferramentas',             icon: Hammer    },
] as const;

// Mapa plano id→label para lookup O(1) no activeLabel
const ALL_TAB_LABELS = new Map<TabGestorId, string>([
  ...gruposGestor.flatMap((g) => g.items).map((i) => [i.id, i.label] as const),
  ...manutencaoItems.map((i) => [i.id, i.label] as const),
  ['cadastro_operadores'  as TabGestorId, 'Operadores'],
  ['historico_balancas'   as TabGestorId, 'Histórico de Balanças'],
  ['comercial' as TabGestorId, 'Painel Comercial'],
  ['consumo_mp' as TabGestorId, 'Consumo de MP'],
  ['compras_consumo' as TabGestorId, 'Consumo de MP'],
  ['compras_media_mensal' as TabGestorId, 'Consumo Médio Mensal'],

  ['preventivas_manutencao' as TabGestorId, 'Preventivas'],
  ['reaproveitamento' as TabGestorId, 'Reaproveitamento'],
  ['analise_reaproveitamento' as TabGestorId, 'Análise de Reaproveitamento'],
  ['mp_testadas' as TabGestorId, 'Controle de MP Testada'],
  ['controle_cor' as TabGestorId, 'Controle de Cor (CIELAB)'],
  ['estoque_mp' as TabGestorId, 'Estoque MP ZC'],
  ['estoque_mp_pg' as TabGestorId, 'Estoque MP PG'],
  ['historico_mov_mp' as TabGestorId, 'Histórico de Movimentações'],
  ['conferencia_estoque' as TabGestorId, 'Conferência de Estoque'],
  ['codigos_internos_mp' as TabGestorId, 'Códigos Internos MP'],
  ['expedicao' as TabGestorId, 'Expedição'],
]);

function resolveLinhaNumber(balanca: string | null): number | null {
  if (!balanca) return null;
  const match = balanca.match(/^linha(\d+)$/);
  return match ? parseInt(match[1]) : null;
}

const avatarColor: Record<string, string> = {
  gestor:       '#2563eb',
  operador:     '#16a34a',
  tecnico:      '#ea580c',
  comercial:    '#7c3aed',
  desenvolvimento: '#0891b2',
  compras:      '#059669',
  expedicao:    '#d97706',
  pigma:        '#db2777',
};
const papelLabel: Record<string, string> = {
  gestor:       'Gestor',
  operador:     'Operador',
  tecnico:      'Técnico',
  comercial:    'Comercial',
  desenvolvimento: 'Desenvolvimento',
  compras:      'Compras',
  expedicao:    'Expedição',
  pigma:        'Pigma',
};

// Abas que ficam no DOM após a primeira visita (keep-alive).
// Formulários/one-shot ficam de fora e sempre remontam.
// Abas que ficam no DOM após a primeira visita.
// Não incluir: consulta_formula, ferramentas_manutencao, historico_paradas
// (sem estado crítico a preservar — remontam rápido e liberam memória/subscriptions).
const KEEP_ALIVE_TABS = new Set<TabGestorId>([
  'gestor', 'programacao', 'programacao_balanca', 'pre_programacao', 'historico', 'liberacao',
  'analises', 'comercial',
  'balanca1', 'balanca2', 'mistura',
  'linha1', 'linha2', 'linha3', 'linha4', 'linha5',
  'painel_manutencao', 'analise_manutencao', 'preventivas_manutencao', 'cadastro_equipamentos',
  'estoque_manutencao',
  'consumo_mp',
  'compras_consumo', 'compras_media_mensal',
  'reaproveitamento',
  'analise_reaproveitamento',
  'mp_testadas',
  'controle_cor',
  'estoque_mp',
  'estoque_mp_pg',
  'historico_mov_mp',
  'conferencia_estoque',
  'codigos_internos_mp',
  'expedicao',
  'pigma',
]);

// Mantém o componente montado no DOM mas invisível quando a aba não está ativa.
const KeepAlive = memo(function KeepAlive({ active, children }: { active: boolean; children: ReactNode }) {
  return <div style={{ display: active ? '' : 'none' }}>{children}</div>;
});

const TAB_LOADING = (
  <div className="flex items-center justify-center h-64">
    <Loader2 className="h-8 w-8 animate-spin text-primary" />
  </div>
);

const UserProfile = memo(function UserProfile({ nome, papel, email }: { nome: string; papel: string; email: string | null }) {
  const inicial = nome?.trim()[0]?.toUpperCase() ?? '?';
  const bg = avatarColor[papel] ?? '#6b7280';
  return (
    <div className="flex items-center gap-3 px-3 py-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
      <div
        className="shrink-0 flex items-center justify-center rounded-full text-white font-bold text-sm"
        style={{ width: 32, height: 32, background: bg, fontFamily: 'Bebas Neue, sans-serif', fontSize: '1rem', letterSpacing: '0.05em' }}
      >
        {inicial}
      </div>
      <div className="flex flex-col min-w-0 group-data-[collapsible=icon]:hidden">
        <span className="text-sm font-bold text-foreground truncate leading-tight">{nome}</span>
        <span
          className="mt-0.5 self-start truncate rounded-full px-1.5 py-px text-[10px] font-semibold leading-none uppercase tracking-wide"
          style={{ background: `${bg}22`, color: bg }}
        >
          {papelLabel[papel] ?? papel}
        </span>
        {email && <span className="mt-0.5 text-[11px] text-muted-foreground truncate leading-tight">{email}</span>}
      </div>
    </div>
  );
});

export default function Index() {
  const { perfil, email, loading, logout } = useAuth();
  const { theme, toggle: toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<TabGestorId | null>(null);
  const [prefillLote, setPrefillLote] = useState<number | undefined>(undefined);

  useEffect(() => {
    // Pré-carrega chunks prioritários em idle para eliminar spinner no primeiro clique
    const priorityImports = [
      importPainelGestor,
      importPainelProgramacao,
      importPainelProgramacaoBalanca,
      importPainelLinha,
      importPainelAnalises,
      importPainelLiberacao,
      importHistoricoBalancas,
    ];
    let handle: number | ReturnType<typeof setTimeout>;
    const prefetch = () => priorityImports.forEach(fn => fn().catch(() => {}));
    if ('requestIdleCallback' in window) {
      handle = requestIdleCallback(prefetch);
      return () => cancelIdleCallback(handle as number);
    } else {
      handle = setTimeout(prefetch, 2000);
      return () => clearTimeout(handle as ReturnType<typeof setTimeout>);
    }
  }, []);

  // Pré-aquece caches em background para evitar espera na primeira abertura das telas
  useEffect(() => {
    if (!perfil) return;
    if (perfil.papel === 'compras' || perfil.papel === 'gestor') {
      import('@/lib/formulasCache').then(({ fetchAllFormulas }) => fetchAllFormulas());
    }
    if (perfil.papel === 'gestor') {
      import('@/lib/deparaCache').then(({ fetchAllDepara }) => fetchAllDepara());
    }
  }, [perfil?.papel]);

  const goToTab = useCallback((tab: TabGestorId | null) => {
    setActiveTab(tab);
    // Atualiza mountedTabs junto com activeTab para evitar render duplo
    if (tab && KEEP_ALIVE_TABS.has(tab)) {
      setMountedTabs((prev) => prev.has(tab) ? prev : new Set([...prev, tab]));
    }
  }, []);
  const [openGroups, setOpenGroups] = useState<Set<string>>(
    () => new Set<string>()
  );

  const toggleGroup = useCallback((id: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const handleCriarOP = useCallback((lote: number) => {
    setPrefillLote(lote);
    goToTab('criar');
  }, [goToTab]);

  const activeLabel = useMemo(
    () => (activeTab === null ? '' : (ALL_TAB_LABELS.get(activeTab) ?? '')),
    [activeTab],
  );

  // Acumula as abas visitadas — atualizado dentro de goToTab para evitar render duplo
  const [mountedTabs, setMountedTabs] = useState<Set<TabGestorId>>(
    () => activeTab && KEEP_ALIVE_TABS.has(activeTab) ? new Set([activeTab]) : new Set(),
  );

  const temReuniaoCompras = useTemReuniaoAberta(perfil?.papel === 'compras' || perfil?.papel === 'desenvolvimento' || perfil?.papel === 'tecnico');
  useEffect(() => {
    if (!temReuniaoCompras && activeTab === 'reunioes_operador') goToTab(null);
  }, [temReuniaoCompras, activeTab, goToTab]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!perfil) return <Login />;

  const goHome = () => {
    goToTab(null);
    setOpenGroups(new Set());
  };

  if (perfil.papel === 'operador' && (perfil.balanca === '1' || perfil.balanca === '2')) {
    return (
      <OperadorLayout
        nome={perfil.nome}
        titulo={`Balança ${perfil.balanca}`}
        icon={<Scale className="h-4 w-4 shrink-0" />}
        onLogout={logout}
      >
        <ErrorBoundary>
          <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
            <PainelBalanca balanca={parseInt(perfil.balanca)} />
          </Suspense>
        </ErrorBoundary>
      </OperadorLayout>
    );
  }

  if (perfil.papel === 'operador' && perfil.balanca === 'mistura') {
    return (
      <OperadorLayout
        nome={perfil.nome}
        titulo="Mistura"
        icon={<FlaskConical className="h-4 w-4 shrink-0" />}
        onLogout={logout}
      >
        <ErrorBoundary>
          <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
            <PainelMistura perfilNome={perfil.nome} />
          </Suspense>
        </ErrorBoundary>
      </OperadorLayout>
    );
  }

  const linhaNum = resolveLinhaNumber(perfil.balanca);
  if (perfil.papel === 'operador' && linhaNum !== null) {
    return (
      <OperadorLayout
        nome={perfil.nome}
        titulo={`Linha ${linhaNum}`}
        icon={<Factory className="h-4 w-4 shrink-0" />}
        onLogout={logout}
      >
        <ErrorBoundary>
          <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
            <PainelLinha linha={linhaNum} />
          </Suspense>
        </ErrorBoundary>
      </OperadorLayout>
    );
  }

  if (perfil.papel === 'tecnico') {
    return (
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b">
            <div className="flex items-center">
              <SidebarTrigger className="shrink-0 ml-1 group-data-[collapsible=icon]:mx-auto" />
              <SidebarMenu className="group-data-[collapsible=icon]:hidden">
                <SidebarMenuItem>
                  <SidebarMenuButton size="lg" tooltip="Manutenção">
                    <Wrench className="h-5 w-5 text-primary shrink-0" />
                    <div className="flex flex-col leading-tight min-w-0">
                      <span className="font-bold text-sm truncate">Manutenção</span>
                      <span className="text-xs text-muted-foreground truncate">{perfil.nome}</span>
                    </div>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={activeTab === 'painel_manutencao'}
                      tooltip="Painel de Manutenção"
                      onClick={() => goToTab('painel_manutencao')}
                      size="sm"
                    >
                      <Wrench className="h-3.5 w-3.5 shrink-0" />
                      <span>Painel de Manutenção</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={activeTab === 'preventivas_manutencao'}
                      tooltip="Preventivas"
                      onClick={() => goToTab('preventivas_manutencao')}
                      size="sm"
                    >
                      <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                      <span>Preventivas</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={activeTab === 'abrir_os'}
                      tooltip="Abrir OS"
                      onClick={() => goToTab('abrir_os')}
                      size="sm"
                    >
                      <PlusCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Abrir OS</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={activeTab === 'ferramentas_manutencao'}
                      tooltip="Ferramentas"
                      onClick={() => goToTab('ferramentas_manutencao')}
                      size="sm"
                    >
                      <Hammer className="h-3.5 w-3.5 shrink-0" />
                      <span>Ferramentas</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {temReuniaoCompras && (
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'reunioes_operador'}
                        tooltip="Reuniões"
                        onClick={() => goToTab('reunioes_operador')}
                        size="sm"
                      >
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        <span>Reuniões</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="border-t">
            <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                  <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sair" onClick={logout}>
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sair</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="overflow-x-hidden">
          <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
            <SidebarTrigger />
          </div>
          <main className="p-3 sm:p-6 overflow-x-hidden">
            <ErrorBoundary>
              <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
                {activeTab === 'abrir_os'
                  ? <AbrirOS perfilNome={perfil.nome} onSuccess={() => goToTab('painel_manutencao')} />
                  : activeTab === 'ferramentas_manutencao'
                  ? <FerramentasManutencao papel={perfil.papel} perfilNome={perfil.nome} />
                  : activeTab === 'preventivas_manutencao'
                  ? <PreventivasManutencao isGestor={perfil.papel === 'gestor'} canExecutar={perfil.papel === 'gestor' || perfil.papel === 'tecnico'} />
                  : activeTab === 'reunioes_operador'
                  ? <ReunioesOperador />
                  : <PainelManutencao papel={perfil.papel} perfilId={perfil.id} perfilNome={perfil.nome} />}
              </Suspense>
            </ErrorBoundary>
          </main>
        </SidebarInset>
      </SidebarProvider>
    );
  }

  if (perfil.papel === 'comercial') {
    return (
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b">
            <div className="flex items-center">
              <SidebarTrigger className="shrink-0 ml-1 group-data-[collapsible=icon]:mx-auto" />
              <button onClick={goHome} className="flex-1 min-w-0 text-left px-2 py-2 hover:opacity-70 transition-opacity group-data-[collapsible=icon]:hidden">
                <div className="flex items-center gap-1.5">
                  <Factory className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span className="text-sm font-bold tracking-wide text-gray-800 dark:text-gray-200">
                    Gestão Industrial
                  </span>
                </div>
              </button>
              <button onClick={goHome} title="Início" className="shrink-0 mr-2 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors group-data-[collapsible=icon]:hidden">
                <Home className="h-4 w-4" />
              </button>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase px-2">
                <Briefcase className="h-3 w-3 shrink-0" />
                Comercial
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive tooltip="Painel Comercial" size="sm">
                      <Briefcase className="h-3.5 w-3.5 shrink-0" />
                      <span>Painel Comercial</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="border-t">
            <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                  <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sair" onClick={logout}>
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sair</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="overflow-x-hidden">
          <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
            <SidebarTrigger />
          </div>
          <main className="p-3 sm:p-6 overflow-x-hidden">
            <ErrorBoundary>
              <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
                <PainelComercial />
              </Suspense>
            </ErrorBoundary>
          </main>
        </SidebarInset>
      </SidebarProvider>
    );
  }

  if (perfil.papel === 'compras') {
    return (
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b">
            <div className="flex items-center gap-1 px-2 py-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-1">
              <SidebarTrigger className="shrink-0" />
              <Factory className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400 group-data-[collapsible=icon]:hidden" />
              <span className="ml-0.5 text-sm font-bold tracking-wide text-gray-800 dark:text-gray-200 group-data-[collapsible=icon]:hidden">
                Gestão Industrial
              </span>
            </div>
          </SidebarHeader>

          <SidebarContent>
            {/* ── Grupo Compras ── */}
            <SidebarGroup>
              <button
                onClick={() => toggleGroup('compras')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
              >
                <span className="flex items-center gap-1.5">
                  <ShoppingCart className="h-3 w-3 shrink-0" />
                  <span className="group-data-[collapsible=icon]:hidden">Compras</span>
                </span>
                <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('compras') && '-rotate-90')} />
              </button>
              {openGroups.has('compras') && (
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'compras_consumo'}
                        tooltip="Consumo de MP"
                        onClick={() => goToTab('compras_consumo')}
                        size="sm"
                      >
                        <BarChart2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Consumo de MP</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'compras_media_mensal'}
                        tooltip="Consumo Médio Mensal"
                        onClick={() => goToTab('compras_media_mensal')}
                        size="sm"
                      >
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        <span>Consumo Médio Mensal</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>

            {/* ── Comercial ── */}
            <SidebarGroup>
              <button
                onClick={() => toggleGroup('comercial')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
              >
                <span className="flex items-center gap-1.5">
                  <Briefcase className="h-3 w-3 shrink-0" />
                  <span className="group-data-[collapsible=icon]:hidden">Comercial</span>
                </span>
                <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('comercial') && '-rotate-90')} />
              </button>
              {openGroups.has('comercial') && (
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'comercial'}
                        tooltip="Painel Comercial"
                        onClick={() => goToTab('comercial')}
                        size="sm"
                      >
                        <Briefcase className="h-3.5 w-3.5 shrink-0" />
                        <span>Painel Comercial</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>

            {/* ── Estoque de MP ── */}
            <SidebarGroup>
              <button
                onClick={() => toggleGroup('estoque_mp_grp')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
              >
                <span className="flex items-center gap-1.5">
                  <Package className="h-3 w-3 shrink-0" />
                  <span className="group-data-[collapsible=icon]:hidden">Estoque</span>
                </span>
                <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('estoque_mp_grp') && '-rotate-90')} />
              </button>
              {openGroups.has('estoque_mp_grp') && (
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'estoque_mp'}
                        tooltip="Estoque MP ZC"
                        onClick={() => goToTab('estoque_mp')}
                        size="sm"
                      >
                        <Package className="h-3.5 w-3.5 shrink-0" />
                        <span>Estoque MP ZC</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'estoque_mp_pg'}
                        tooltip="Estoque MP PG"
                        onClick={() => goToTab('estoque_mp_pg')}
                        size="sm"
                      >
                        <Package className="h-3.5 w-3.5 shrink-0" />
                        <span>Estoque MP PG</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'historico_mov_mp'}
                        tooltip="Histórico de Movimentações"
                        onClick={() => goToTab('historico_mov_mp')}
                        size="sm"
                      >
                        <History className="h-3.5 w-3.5 shrink-0" />
                        <span>Histórico de Movimentações</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'conferencia_estoque'}
                        tooltip="Conferência de Estoque"
                        onClick={() => goToTab('conferencia_estoque')}
                        size="sm"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                        <span>Conferência de Estoque</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'codigos_internos_mp'}
                        tooltip="Códigos Internos MP"
                        onClick={() => goToTab('codigos_internos_mp')}
                        size="sm"
                      >
                        <Hash className="h-3.5 w-3.5 shrink-0" />
                        <span>Códigos Internos MP</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>

            {/* ── Laboratório ── */}
            <SidebarGroup>
              <button
                onClick={() => toggleGroup('laboratorio')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
              >
                <span className="flex items-center gap-1.5">
                  <TestTube2 className="h-3 w-3 shrink-0" />
                  <span className="group-data-[collapsible=icon]:hidden">Laboratório</span>
                </span>
                <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('laboratorio') && '-rotate-90')} />
              </button>
              {openGroups.has('laboratorio') && (
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'mp_testadas'}
                        tooltip="Controle de MP Testada"
                        onClick={() => goToTab('mp_testadas')}
                        size="sm"
                      >
                        <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                        <span>MP Testada</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>

            {/* ── Reuniões (só quando há reunião aberta) ── */}
            {temReuniaoCompras && (
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'reunioes_operador'}
                        tooltip="Reuniões"
                        onClick={() => goToTab('reunioes_operador')}
                        size="sm"
                      >
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        <span>Reuniões</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )}
          </SidebarContent>

          <SidebarFooter className="border-t">
            <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                  <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sair" onClick={logout}>
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sair</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>

        <SidebarInset className="overflow-x-hidden flex flex-col">
          <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
            <SidebarTrigger />
          </div>
          {!activeTab ? (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              Selecione uma opção no menu
            </div>
          ) : (
            <main className="p-3 sm:p-6 overflow-x-hidden">
              <ErrorBoundary>
                <Suspense fallback={TAB_LOADING}>
                  {activeTab === 'compras_consumo'     && <ComprasConsumo />}
                  {activeTab === 'compras_media_mensal' && <ComprasMediaMensal />}
                  {activeTab === 'comercial'           && <PainelComercial />}
                  {activeTab === 'mp_testadas'         && <ControleMPTestada perfilNome={perfil.nome} papel={perfil.papel} />}
                  {activeTab === 'estoque_mp'          && <EstoqueMP perfilNome={perfil.nome} papel={perfil.papel} />}
                  {activeTab === 'estoque_mp_pg'       && <EstoqueMPPG perfilNome={perfil.nome} papel={perfil.papel} />}
                  {activeTab === 'historico_mov_mp'    && <HistoricoMovimentacoesMP />}
                  {activeTab === 'conferencia_estoque' && <ConferenciaEstoque />}
                  {activeTab === 'codigos_internos_mp' && <CodigosInternosMP />}
                  {activeTab === 'reunioes_operador'   && <ReunioesOperador />}
                </Suspense>
              </ErrorBoundary>
            </main>
          )}
        </SidebarInset>
      </SidebarProvider>
    );
  }

  if (perfil.papel === 'expedicao') {
    return (
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b">
            <div className="flex items-center">
              <SidebarTrigger className="shrink-0 ml-1 group-data-[collapsible=icon]:mx-auto" />
              <button onClick={goHome} className="flex-1 min-w-0 text-left px-2 py-2 hover:opacity-70 transition-opacity group-data-[collapsible=icon]:hidden">
                <div className="flex items-center gap-1.5">
                  <Factory className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span className="text-sm font-bold tracking-wide text-gray-800 dark:text-gray-200">
                    Gestão Industrial
                  </span>
                </div>
              </button>
              <button onClick={goHome} title="Início" className="shrink-0 mr-2 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors group-data-[collapsible=icon]:hidden">
                <Home className="h-4 w-4" />
              </button>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase px-2">
                <Truck className="h-3 w-3 shrink-0" />
                Expedição
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive tooltip="Expedição" size="sm">
                      <Truck className="h-3.5 w-3.5 shrink-0" />
                      <span>Expedição</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="border-t">
            <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                  <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sair" onClick={logout}>
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sair</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="overflow-x-hidden">
          <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
            <SidebarTrigger />
          </div>
          <main className="p-3 sm:p-6 overflow-x-hidden">
            <ErrorBoundary>
              <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
                <PainelExpedicao perfilNome={perfil.nome} papel={perfil.papel} />
              </Suspense>
            </ErrorBoundary>
          </main>
        </SidebarInset>
      </SidebarProvider>
    );
  }

  if (perfil.papel === 'pigma') {
    return (
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b">
            <div className="flex items-center">
              <SidebarTrigger className="shrink-0 ml-1 group-data-[collapsible=icon]:mx-auto" />
              <button onClick={goHome} className="flex-1 min-w-0 text-left px-2 py-2 hover:opacity-70 transition-opacity group-data-[collapsible=icon]:hidden">
                <div className="flex items-center gap-1.5">
                  <Factory className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span className="text-sm font-bold tracking-wide text-gray-800 dark:text-gray-200">
                    Gestão Industrial
                  </span>
                </div>
              </button>
              <button onClick={goHome} title="Início" className="shrink-0 mr-2 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors group-data-[collapsible=icon]:hidden">
                <Home className="h-4 w-4" />
              </button>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase px-2">
                <Package className="h-3 w-3 shrink-0" />
                Pigma
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive tooltip="Pigma" size="sm">
                      <Package className="h-3.5 w-3.5 shrink-0" />
                      <span>Pigma</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="border-t">
            <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                  <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sair" onClick={logout}>
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sair</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="overflow-x-hidden">
          <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
            <SidebarTrigger />
          </div>
          <main className="p-3 sm:p-6 overflow-x-hidden">
            <ErrorBoundary>
              <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
                <PainelPigma perfilNome={perfil.nome} papel={perfil.papel} />
              </Suspense>
            </ErrorBoundary>
          </main>
        </SidebarInset>
      </SidebarProvider>
    );
  }

  if (perfil.papel === 'desenvolvimento') {
    return (
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b">
            <div className="flex items-center gap-1 px-2 py-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-1">
              <SidebarTrigger className="shrink-0" />
              <Factory className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400 group-data-[collapsible=icon]:hidden" />
              <span className="ml-0.5 text-sm font-bold tracking-wide text-gray-800 dark:text-gray-200 group-data-[collapsible=icon]:hidden">
                Gestão Industrial
              </span>
            </div>
          </SidebarHeader>

          <SidebarContent>
            <SidebarGroup>
              <button
                onClick={() => toggleGroup('laboratorio')}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
              >
                <span className="flex items-center gap-1.5">
                  <TestTube2 className="h-3 w-3 shrink-0" />
                  <span className="group-data-[collapsible=icon]:hidden">Laboratório</span>
                </span>
                <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('laboratorio') && '-rotate-90')} />
              </button>
              {openGroups.has('laboratorio') && (
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'consumo_mp'}
                        tooltip="Consumo de MP"
                        onClick={() => goToTab('consumo_mp')}
                        size="sm"
                      >
                        <TestTube2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Consumo de MP</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'reaproveitamento'}
                        tooltip="Reaproveitamento"
                        onClick={() => goToTab('reaproveitamento')}
                        size="sm"
                      >
                        <Recycle className="h-3.5 w-3.5 shrink-0" />
                        <span>Reaproveitamento</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'analise_reaproveitamento'}
                        tooltip="Análise de Reaproveitamento"
                        onClick={() => goToTab('analise_reaproveitamento')}
                        size="sm"
                      >
                        <BarChart2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Análise de Reaproveitamento</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'mp_testadas'}
                        tooltip="Controle de MP Testada"
                        onClick={() => goToTab('mp_testadas')}
                        size="sm"
                      >
                        <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                        <span>MP Testada</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'controle_cor'}
                        tooltip="Controle de Cor (CIELAB)"
                        onClick={() => goToTab('controle_cor')}
                        size="sm"
                      >
                        <Palette className="h-3.5 w-3.5 shrink-0" />
                        <span>Controle de Cor</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>

            {/* ── Reuniões (só quando há reunião aberta) ── */}
            {temReuniaoCompras && (
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={activeTab === 'reunioes_operador'}
                        tooltip="Reuniões"
                        onClick={() => goToTab('reunioes_operador')}
                        size="sm"
                      >
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        <span>Reuniões</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )}
          </SidebarContent>

          <SidebarFooter className="border-t">
            <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                  <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Sair" onClick={logout}>
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sair</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>

        <SidebarInset className="overflow-x-hidden flex flex-col">
          <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
            <SidebarTrigger />
          </div>
          {!activeTab ? (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
              Selecione uma opção no menu
            </div>
          ) : (
            <main className="p-3 sm:p-6 overflow-x-hidden">
              <ErrorBoundary>
                <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
                  {activeTab === 'consumo_mp' && <ConsumoMP perfilNome={perfil.nome} />}
                  {activeTab === 'reaproveitamento' && <Reaproveitamento perfilNome={perfil.nome} />}
                  {activeTab === 'analise_reaproveitamento' && <PainelAnaliseReaproveitamento />}
                  {activeTab === 'mp_testadas' && <ControleMPTestada perfilNome={perfil.nome} papel={perfil.papel} />}
                  {activeTab === 'controle_cor' && <ControleCor perfilNome={perfil.nome} />}
                  {activeTab === 'reunioes_operador' && <ReunioesOperador />}
                </Suspense>
              </ErrorBoundary>
            </main>
          )}
        </SidebarInset>
      </SidebarProvider>
    );
  }

  // Gestor — acesso completo
  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader className="border-b">
          <div className="flex items-center">
            <SidebarTrigger className="shrink-0 ml-1 group-data-[collapsible=icon]:mx-auto" />
            <button onClick={goHome} className="flex-1 min-w-0 text-left px-2 py-2 hover:opacity-70 transition-opacity group-data-[collapsible=icon]:hidden">
              <div className="flex items-center gap-1.5">
                <Factory className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <span className="text-sm font-bold tracking-wide text-gray-800 dark:text-gray-200">
                  Gestão Industrial
                </span>
              </div>
            </button>
            <button onClick={goHome} title="Início" className="shrink-0 mr-2 p-1.5 rounded-md text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors group-data-[collapsible=icon]:hidden">
              <Home className="h-4 w-4" />
            </button>
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <button
              onClick={() => toggleGroup('producao')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
            >
              <span className="flex items-center gap-1.5">
                <Package className="h-3 w-3 shrink-0" />
                <span className="group-data-[collapsible=icon]:hidden">Produção</span>
              </span>
              <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('producao') && '-rotate-90')} />
            </button>
            {openGroups.has('producao') && (
            <SidebarGroupContent>
              {gruposGestor.map((grupo: typeof gruposGestor[number]) => {
                const isOpen = openGroups.has(grupo.id);
                return (
                  <div key={grupo.id}>
                    <button
                      onClick={() => toggleGroup(grupo.id)}
                      className="group/grp flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-semibold text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
                    >
                      <span className="flex items-center gap-1.5 group-data-[collapsible=icon]:justify-center">
                        <grupo.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="group-data-[collapsible=icon]:hidden">{grupo.label}</span>
                      </span>
                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden',
                          !isOpen && '-rotate-90'
                        )}
                      />
                    </button>
                    {isOpen && (
                      <SidebarMenu className="ml-2 border-l border-sidebar-border pl-1 mb-1">
                        {grupo.items.map((item) => (
                          <SidebarMenuItem key={item.id}>
                            <SidebarMenuButton
                              isActive={activeTab === item.id}
                              tooltip={item.label}
                              onClick={() => goToTab(item.id)}
                              size="sm"
                            >
                              <item.icon className="h-3.5 w-3.5 shrink-0" />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    )}
                  </div>
                );
              })}
            </SidebarGroupContent>
            )}
          </SidebarGroup>

          <SidebarGroup>
            <button
              onClick={() => toggleGroup('manutencao')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
            >
              <span className="flex items-center gap-1.5">
                <Wrench className="h-3 w-3 shrink-0" />
                <span className="group-data-[collapsible=icon]:hidden">Manutenção</span>
              </span>
              <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('manutencao') && '-rotate-90')} />
            </button>
            {openGroups.has('manutencao') && (
            <SidebarGroupContent>
              <SidebarMenu>
                {manutencaoItems.map((item) => (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={activeTab === item.id}
                      tooltip={item.label}
                      onClick={() => goToTab(item.id)}
                      size="sm"
                    >
                      <item.icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
            )}
          </SidebarGroup>

          <SidebarGroup>
            <button
              onClick={() => toggleGroup('comercial')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
            >
              <span className="flex items-center gap-1.5">
                <Briefcase className="h-3 w-3 shrink-0" />
                <span className="group-data-[collapsible=icon]:hidden">Comercial</span>
              </span>
              <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('comercial') && '-rotate-90')} />
            </button>
            {openGroups.has('comercial') && (
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'comercial'}
                    tooltip="Painel Comercial"
                    onClick={() => goToTab('comercial')}
                    size="sm"
                  >
                    <Briefcase className="h-3.5 w-3.5 shrink-0" />
                    <span>Painel Comercial</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
            )}
          </SidebarGroup>

          <SidebarGroup>
            <button
              onClick={() => toggleGroup('laboratorio')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
            >
              <span className="flex items-center gap-1.5">
                <TestTube2 className="h-3 w-3 shrink-0" />
                <span className="group-data-[collapsible=icon]:hidden">Laboratório</span>
              </span>
              <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('laboratorio') && '-rotate-90')} />
            </button>
            {openGroups.has('laboratorio') && (
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'consumo_mp'}
                    tooltip="Consumo de MP"
                    onClick={() => goToTab('consumo_mp')}
                    size="sm"
                  >
                    <TestTube2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Consumo de MP</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'reaproveitamento'}
                    tooltip="Reaproveitamento"
                    onClick={() => goToTab('reaproveitamento')}
                    size="sm"
                  >
                    <Recycle className="h-3.5 w-3.5 shrink-0" />
                    <span>Reaproveitamento</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'analise_reaproveitamento'}
                    tooltip="Análise de Reaproveitamento"
                    onClick={() => goToTab('analise_reaproveitamento')}
                    size="sm"
                  >
                    <BarChart2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Análise de Reaproveitamento</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'mp_testadas'}
                    tooltip="Controle de MP Testada"
                    onClick={() => goToTab('mp_testadas')}
                    size="sm"
                  >
                    <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                    <span>MP Testada</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'controle_cor'}
                    tooltip="Controle de Cor (CIELAB)"
                    onClick={() => goToTab('controle_cor')}
                    size="sm"
                  >
                    <Palette className="h-3.5 w-3.5 shrink-0" />
                    <span>Controle de Cor</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
            )}
          </SidebarGroup>

          <SidebarGroup>
            <button
              onClick={() => toggleGroup('compras')}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] font-bold tracking-widest uppercase text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
            >
              <span className="flex items-center gap-1.5">
                <ShoppingCart className="h-3 w-3 shrink-0" />
                <span className="group-data-[collapsible=icon]:hidden">Compras</span>
              </span>
              <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-200 group-data-[collapsible=icon]:hidden', !openGroups.has('compras') && '-rotate-90')} />
            </button>
            {openGroups.has('compras') && (
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'estoque_mp'}
                    tooltip="Estoque MP ZC"
                    onClick={() => goToTab('estoque_mp')}
                    size="sm"
                  >
                    <Package className="h-3.5 w-3.5 shrink-0" />
                    <span>Estoque MP ZC</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'estoque_mp_pg'}
                    tooltip="Estoque MP PG"
                    onClick={() => goToTab('estoque_mp_pg')}
                    size="sm"
                  >
                    <Package className="h-3.5 w-3.5 shrink-0" />
                    <span>Estoque MP PG</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'historico_mov_mp'}
                    tooltip="Histórico de Movimentações"
                    onClick={() => goToTab('historico_mov_mp')}
                    size="sm"
                  >
                    <History className="h-3.5 w-3.5 shrink-0" />
                    <span>Histórico de Movimentações</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'compras_consumo'}
                    tooltip="Consumo de MP"
                    onClick={() => goToTab('compras_consumo')}
                    size="sm"
                  >
                    <BarChart2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Consumo de MP</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'compras_media_mensal'}
                    tooltip="Consumo Médio Mensal"
                    onClick={() => goToTab('compras_media_mensal')}
                    size="sm"
                  >
                    <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                    <span>Consumo Médio Mensal</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'conferencia_estoque'}
                    tooltip="Conferência de Estoque"
                    onClick={() => goToTab('conferencia_estoque')}
                    size="sm"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                    <span>Conferência de Estoque</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={activeTab === 'codigos_internos_mp'}
                    tooltip="Códigos Internos MP"
                    onClick={() => goToTab('codigos_internos_mp')}
                    size="sm"
                  >
                    <Hash className="h-3.5 w-3.5 shrink-0" />
                    <span>Códigos Internos MP</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
            )}
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t">
          <UserProfile nome={perfil.nome} papel={perfil.papel} email={email} />
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Sair" onClick={logout}>
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Sair</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="overflow-x-hidden flex flex-col">
        <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
          <SidebarTrigger />
        </div>
        <AlertaRelatorioMP
          isGestor={perfil.papel === 'gestor'}
          userId={perfil.id}
          onIrParaRelatorio={() => goToTab('consumo_mp')}
        />
        {activeTab === null ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
            Selecione uma opção no menu
          </div>
        ) : (
          <main className="p-3 sm:p-6 overflow-x-hidden">
            <ErrorBoundary>
              {/* ── Formulários/one-shot: sempre remontam ao abrir ── */}
              {activeTab === 'criar' && (
                <Suspense fallback={TAB_LOADING}>
                  <CriarOrdem prefillLote={prefillLote} onPrefillConsumed={() => setPrefillLote(undefined)} />
                </Suspense>
              )}
              {activeTab === 'importar' && (
                <Suspense fallback={TAB_LOADING}><ImportarProgramacao /></Suspense>
              )}
              {activeTab === 'importar_excel' && (
                <Suspense fallback={TAB_LOADING}><ImportarExcelLab /></Suspense>
              )}
              {activeTab === 'abrir_os' && (
                <Suspense fallback={TAB_LOADING}>
                  <AbrirOS perfilNome={perfil.nome} onSuccess={() => goToTab('painel_manutencao')} />
                </Suspense>
              )}

              {/* ── Keep-alive: monta na 1ª visita, permanece no DOM depois ── */}
              {mountedTabs.has('gestor') && (
                <KeepAlive active={activeTab === 'gestor'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'gestor'}>
                    <Suspense fallback={TAB_LOADING}><PainelGestor onCriarOP={handleCriarOP} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('programacao') && (
                <KeepAlive active={activeTab === 'programacao'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'programacao'}>
                    <Suspense fallback={TAB_LOADING}><PainelProgramacao /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('programacao_balanca') && (
                <KeepAlive active={activeTab === 'programacao_balanca'}>
                  <Suspense fallback={TAB_LOADING}><PainelProgramacaoBalanca /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('pre_programacao') && (
                <KeepAlive active={activeTab === 'pre_programacao'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'pre_programacao'}>
                    <Suspense fallback={TAB_LOADING}><PreProgramacao /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('balanca1') && (
                <KeepAlive active={activeTab === 'balanca1'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'balanca1'}>
                    <Suspense fallback={TAB_LOADING}><PainelBalanca balanca={1} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('balanca2') && (
                <KeepAlive active={activeTab === 'balanca2'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'balanca2'}>
                    <Suspense fallback={TAB_LOADING}><PainelBalanca balanca={2} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {activeTab === 'cadastro_operadores' && (
                <Suspense fallback={TAB_LOADING}><CadastroOperadores /></Suspense>
              )}
              {activeTab === 'historico_balancas' && (
                <Suspense fallback={TAB_LOADING}><HistoricoBalancas /></Suspense>
              )}
              {mountedTabs.has('mistura') && (
                <KeepAlive active={activeTab === 'mistura'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'mistura'}>
                    <Suspense fallback={TAB_LOADING}><PainelMistura perfilNome={perfil.nome} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('linha1') && (
                <KeepAlive active={activeTab === 'linha1'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'linha1'}>
                    <Suspense fallback={TAB_LOADING}><PainelLinha linha={1} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('linha2') && (
                <KeepAlive active={activeTab === 'linha2'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'linha2'}>
                    <Suspense fallback={TAB_LOADING}><PainelLinha linha={2} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('linha3') && (
                <KeepAlive active={activeTab === 'linha3'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'linha3'}>
                    <Suspense fallback={TAB_LOADING}><PainelLinha linha={3} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('linha4') && (
                <KeepAlive active={activeTab === 'linha4'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'linha4'}>
                    <Suspense fallback={TAB_LOADING}><PainelLinha linha={4} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('linha5') && (
                <KeepAlive active={activeTab === 'linha5'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'linha5'}>
                    <Suspense fallback={TAB_LOADING}><PainelLinha linha={5} /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('liberacao') && (
                <KeepAlive active={activeTab === 'liberacao'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'liberacao'}>
                    <Suspense fallback={TAB_LOADING}><PainelLiberacao /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('historico') && (
                <KeepAlive active={activeTab === 'historico'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'historico'}>
                    <Suspense fallback={TAB_LOADING}><PainelHistorico /></Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {activeTab === 'consulta_formula' && (
                <Suspense fallback={TAB_LOADING}><PainelConsultaFormula /></Suspense>
              )}
              {activeTab === 'consulta_producao_produto' && (
                <Suspense fallback={TAB_LOADING}><ConsultaProducaoProduto /></Suspense>
              )}
              {activeTab === 'reunioes_operador' && (
                <Suspense fallback={TAB_LOADING}><ReunioesOperador /></Suspense>
              )}
              {activeTab === 'reunioes_gestao' && (
                <Suspense fallback={TAB_LOADING}><GestaoReunioes perfilNome={perfil.nome} /></Suspense>
              )}
              {activeTab === 'faltas' && (
                <Suspense fallback={TAB_LOADING}><Faltas perfilNome={perfil.nome} /></Suspense>
              )}
              {activeTab === 'rnc' && (
                <Suspense fallback={TAB_LOADING}><GestaoRNC perfilNome={perfil.nome} /></Suspense>
              )}
              {mountedTabs.has('analises') && (
                <KeepAlive active={activeTab === 'analises'}>
                  <Suspense fallback={TAB_LOADING}><PainelAnalises /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('comercial') && (
                <KeepAlive active={activeTab === 'comercial'}>
                  <Suspense fallback={TAB_LOADING}><PainelComercial /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('painel_manutencao') && (
                <KeepAlive active={activeTab === 'painel_manutencao'}>
                  <Suspense fallback={TAB_LOADING}>
                    <PainelManutencao papel={perfil.papel} perfilId={perfil.id} perfilNome={perfil.nome} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('analise_manutencao') && (
                <KeepAlive active={activeTab === 'analise_manutencao'}>
                  <Suspense fallback={TAB_LOADING}><PainelAnaliseManutencao /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('preventivas_manutencao') && (
                <KeepAlive active={activeTab === 'preventivas_manutencao'}>
                  <Suspense fallback={TAB_LOADING}><PreventivasManutencao isGestor={perfil.papel === 'gestor'} canExecutar={perfil.papel === 'gestor' || perfil.papel === 'tecnico'} /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('cadastro_equipamentos') && (
                <KeepAlive active={activeTab === 'cadastro_equipamentos'}>
                  <Suspense fallback={TAB_LOADING}><CadastroEquipamentos /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('estoque_manutencao') && (
                <KeepAlive active={activeTab === 'estoque_manutencao'}>
                  <Suspense fallback={TAB_LOADING}>
                    <EstoqueManutencao papel={perfil.papel} perfilNome={perfil.nome} />
                  </Suspense>
                </KeepAlive>
              )}
              {activeTab === 'ferramentas_manutencao' && (
                <Suspense fallback={TAB_LOADING}>
                  <FerramentasManutencao papel={perfil.papel} perfilNome={perfil.nome} />
                </Suspense>
              )}
              {activeTab === 'historico_paradas' && (
                <Suspense fallback={TAB_LOADING}>
                  <HistoricoParadas papel={perfil.papel} />
                </Suspense>
              )}
              {mountedTabs.has('consumo_mp') && (
                <KeepAlive active={activeTab === 'consumo_mp'}>
                  <Suspense fallback={TAB_LOADING}>
                    <ConsumoMP perfilNome={perfil.nome} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('compras_consumo') && (
                <KeepAlive active={activeTab === 'compras_consumo'}>
                  <Suspense fallback={TAB_LOADING}><ComprasConsumo /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('compras_media_mensal') && (
                <KeepAlive active={activeTab === 'compras_media_mensal'}>
                  <Suspense fallback={TAB_LOADING}><ComprasMediaMensal /></Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('reaproveitamento') && (
                <KeepAlive active={activeTab === 'reaproveitamento'}>
                  <Suspense fallback={TAB_LOADING}>
                    <Reaproveitamento perfilNome={perfil.nome} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('analise_reaproveitamento') && (
                <KeepAlive active={activeTab === 'analise_reaproveitamento'}>
                  <Suspense fallback={TAB_LOADING}>
                    <PainelAnaliseReaproveitamento />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('mp_testadas') && (
                <KeepAlive active={activeTab === 'mp_testadas'}>
                  <Suspense fallback={TAB_LOADING}>
                    <ControleMPTestada perfilNome={perfil.nome} papel={perfil.papel} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('controle_cor') && (
                <KeepAlive active={activeTab === 'controle_cor'}>
                  <Suspense fallback={TAB_LOADING}>
                    <ControleCor perfilNome={perfil.nome} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('estoque_mp') && (
                <KeepAlive active={activeTab === 'estoque_mp'}>
                  <Suspense fallback={TAB_LOADING}>
                    <EstoqueMP perfilNome={perfil.nome} papel={perfil.papel} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('estoque_mp_pg') && (
                <KeepAlive active={activeTab === 'estoque_mp_pg'}>
                  <Suspense fallback={TAB_LOADING}>
                    <EstoqueMPPG perfilNome={perfil.nome} papel={perfil.papel} />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('historico_mov_mp') && (
                <KeepAlive active={activeTab === 'historico_mov_mp'}>
                  <Suspense fallback={TAB_LOADING}>
                    <HistoricoMovimentacoesMP />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('conferencia_estoque') && (
                <KeepAlive active={activeTab === 'conferencia_estoque'}>
                  <Suspense fallback={TAB_LOADING}>
                    <ConferenciaEstoque />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('codigos_internos_mp') && (
                <KeepAlive active={activeTab === 'codigos_internos_mp'}>
                  <Suspense fallback={TAB_LOADING}>
                    <CodigosInternosMP />
                  </Suspense>
                </KeepAlive>
              )}
              {mountedTabs.has('expedicao') && (
                <KeepAlive active={activeTab === 'expedicao'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'expedicao'}>
                    <Suspense fallback={TAB_LOADING}>
                      <PainelExpedicao perfilNome={perfil.nome} papel={perfil.papel} />
                    </Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {mountedTabs.has('pigma') && (
                <KeepAlive active={activeTab === 'pigma'}>
                  <TabIsActiveCtx.Provider value={activeTab === 'pigma'}>
                    <Suspense fallback={TAB_LOADING}>
                      <PainelPigma perfilNome={perfil.nome} papel={perfil.papel} />
                    </Suspense>
                  </TabIsActiveCtx.Provider>
                </KeepAlive>
              )}
              {activeTab === 'gerador_etiqueta' && (
                <Suspense fallback={TAB_LOADING}><GeradorEtiqueta /></Suspense>
              )}
            </ErrorBoundary>
          </main>
        )}
      </SidebarInset>
    </SidebarProvider>
  );
}

interface OperadorLayoutProps {
  nome: string;
  titulo: string;
  icon: ReactNode;
  onLogout: () => void;
  children: ReactNode;
}

function OperadorLayout({ nome, titulo, icon, onLogout, children }: OperadorLayoutProps) {
  const { theme, toggle: toggleTheme } = useTheme();
  const [view, setView] = useState<'painel' | 'reunioes'>('painel');
  const temReuniao = useTemReuniaoAberta();
  useEffect(() => { if (!temReuniao && view === 'reunioes') setView('painel'); }, [temReuniao, view]);
  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader className="border-b">
          <div className="flex items-center">
            <SidebarTrigger className="shrink-0 ml-1 group-data-[collapsible=icon]:mx-auto" />
            <SidebarMenu className="group-data-[collapsible=icon]:hidden">
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" tooltip={titulo}>
                  {icon}
                  <div className="flex flex-col leading-tight min-w-0">
                    <span className="font-bold text-sm truncate">{titulo}</span>
                    <span className="text-xs text-muted-foreground truncate">{nome}</span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={view === 'painel'} tooltip={titulo} onClick={() => setView('painel')} size="sm">
                    {icon}
                    <span>{titulo}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                {temReuniao && (
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive={view === 'reunioes'} tooltip="Reuniões abertas" onClick={() => setView('reunioes')} size="sm">
                      <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                      <span>Reuniões abertas</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip={theme === 'dark' ? 'Modo claro' : 'Modo escuro'} onClick={toggleTheme}>
                {theme === 'dark' ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
                <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Sair" onClick={onLogout}>
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Sair</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        <div className="flex items-center gap-2 px-3 h-12 border-b bg-background sticky top-0 z-10 md:hidden shrink-0">
          <SidebarTrigger />
        </div>
        <main className="p-3 sm:p-6">
          {view === 'painel' ? children : (
            <ErrorBoundary>
              <Suspense fallback={<div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
                <ReunioesOperador />
              </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
