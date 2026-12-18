// Impressão de etiqueta — HTML (iframe) ou PDF (jsPDF) conforme USAR_IMPRESSAO_HTML.
//
// USAR_IMPRESSAO_HTML = true  → HTML em iframe oculto (Zebra ZD220, 106×65 mm)  ← padrão
// USAR_IMPRESSAO_HTML = false → PDF via jsPDF (legado; usar se houver problema)

import { jsPDF } from "jspdf";
import { ANTON_FONT_BASE64 } from "./antonFont";
import { formatKg, getClasse, type EmbalagemLinha } from "./utils";
import { nomeProdutoEtiqueta } from "./nomeProdutoEtiqueta";

export type { EtiquetaData, EtiquetaLiberacaoData } from "./printZpl";
export { gerarZplLiberacao, gerarZplBalancaMistura, sanitizeZpl } from "./printZpl";
import type { EtiquetaData } from "./printZpl";

export interface EtiquetaLiberacaoPDFData {
  produto: string;
  marca: string | null | undefined;
  lote: string | number;
  quantidade: number;
  dataProd: string; // dd/mm/aaaa
  validade?: string; // dd/mm/aaaa — se fornecida sobrescreve o cálculo automático
}

/** Interruptor: true = HTML+iframe (padrão) | false = jsPDF legado */
export const USAR_IMPRESSAO_HTML = true;

// ─── Helpers compartilhados ───────────────────────────────────────────────────

/** Escapa caracteres HTML especiais. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Carrega uma imagem de `src` e devolve { base64: data-URL, natW, natH }. */
function carregarImagemBase64(src: string): Promise<{ base64: string; natW: number; natH: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width  = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")!.drawImage(img, 0, 0);
      resolve({ base64: canvas.toDataURL("image/png"), natW: img.naturalWidth, natH: img.naturalHeight });
    };
    img.onerror = () => reject(new Error(`Falha ao carregar ${src}`));
    img.src = src;
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMPLEMENTAÇÃO HTML
// ═══════════════════════════════════════════════════════════════════════════════

// ─── Estilos compartilhados entre TODAS as etiquetas ─────────────────────────
// Altere aqui para mudar o visual de todas de uma vez.

/** Estilo do rótulo de campo (ex.: "LOTE", "VALIDADE"). */
const STY_LABEL =
  "font-family:Anton,sans-serif;font-size:10pt;color:#000;" +
  "line-height:1;font-weight:700;";

/** Estilo do valor de campo (ex.: "2410001", "24 meses"). */
const STY_VALUE =
  "font-family:Anton,sans-serif;font-size:16pt;color:#000;" +
  "line-height:1.1;font-weight:900;";

/** Estilo do nome do produto (linha de destaque principal). */
const STY_PRODUTO =
  "font-family:Anton,sans-serif;font-size:20pt;color:#000;" +
  "line-height:1.1;font-weight:900;";

/** Célula única da grade 2×2: label em cima, valor em baixo, centralizado. */
function htmlCelula(label: string, value: string): string {
  return (
    `<div style="display:flex;flex-direction:column;align-items:center;` +
    `justify-content:center;flex:1;min-height:0">` +
    `<span style="${STY_LABEL}">${esc(label)}</span>` +
    `<span style="${STY_VALUE}">${esc(value)}</span>` +
    `</div>`
  );
}

/**
 * Cabeçalho com logo — fundo branco, sem bordas.
 * Usado por TODAS as etiquetas.
 * Fallback em texto caso o logo não carregue.
 */
function htmlLogoHeader(logoDataUrl: string, marca: string | null | undefined): string {
  let inner: string;
  if (logoDataUrl) {
    inner =
      `<img src="${logoDataUrl}" ` +
      `style="max-width:102mm;max-height:16mm;object-fit:contain;display:block;margin:0 auto;">`;
  } else if (marca === "Zan Collor") {
    inner =
      `<span style="font-family:Anton,sans-serif;font-size:20pt;font-weight:900">` +
      `<span style="color:#6d28d9">ZAN </span><span style="color:#1d4ed8">COLLOR</span></span>`;
  } else if (marca === "Pigma") {
    inner =
      `<span style="font-family:Anton,sans-serif;font-size:20pt;font-weight:900;color:#be185d">` +
      `PIGMA</span>`;
  } else {
    inner =
      `<span style="font-family:Anton,sans-serif;font-size:18pt;font-weight:700;color:#000">` +
      esc(marca ?? "") + `</span>`;
  }
  return (
    `<div style="height:20mm;flex-shrink:0;background:#fff;` +
    `display:flex;align-items:center;justify-content:center;padding:2mm">` +
    inner +
    `</div>`
  );
}

/** CSS base embutido no <head> do documento de impressão. */
function cssPaginaBase(): string {
  return (
    `@font-face{font-family:'Anton';` +
    `src:url('data:font/truetype;base64,${ANTON_FONT_BASE64}')format('truetype');` +
    `font-weight:normal;font-style:normal;}` +
    `@page{size:106mm 65mm;margin:0}` +
    `*{box-sizing:border-box;-webkit-print-color-adjust:exact;` +
    `print-color-adjust:exact;margin:0;padding:0}` +
    `html,body{width:106mm;background:#fff;overflow:visible}`
  );
}

/**
 * Recebe um array com o HTML interno de cada etiqueta,
 * monta um único documento e imprime via iframe oculto.
 * Aguarda fontes + imagens antes de chamar print(); remove o iframe ao fechar o diálogo.
 */
async function imprimirViaHtml(paginas: string[]): Promise<void> {
  const paginasHtml = paginas
    .map((conteudo, i) => {
      const pageBreak = i < paginas.length - 1 ? "page-break-after:always;" : "";
      return (
        `<div style="width:106mm;height:65mm;display:flex;flex-direction:column;` +
        `overflow:hidden;background:#fff;${pageBreak}">` +
        conteudo +
        `</div>`
      );
    })
    .join("\n");

  const docHtml =
    `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<style>${cssPaginaBase()}</style></head><body>${paginasHtml}</body></html>`;

  const blob    = new Blob([docHtml], { type: "text/html;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);

  return new Promise<void>((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.style.cssText =
      "position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;visibility:hidden;";

    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      try { iframe.remove(); } catch { /* ignore */ }
      URL.revokeObjectURL(blobUrl);
      resolve();
    };

    iframe.onload = async () => {
      const win       = iframe.contentWindow;
      const iframeDoc = iframe.contentDocument;
      if (!win || !iframeDoc) { cleanup(); return; }

      // 1. aguarda todas as fontes (@font-face Anton embutida)
      try { await iframeDoc.fonts.ready; } catch { /* navegadores sem suporte */ }

      // 2. auto-fit do nome do produto (classe produto-lib)
      iframeDoc.querySelectorAll<HTMLElement>(".produto-lib").forEach((el) => {
        const container = el.parentElement;
        if (!container) return;
        let size = 20;
        el.style.fontSize   = size + "pt";
        el.style.whiteSpace = "nowrap";
        while (el.scrollWidth > container.clientWidth && size > 10) {
          size -= 1;
          el.style.fontSize = size + "pt";
        }
      });

      // 3. aguarda imagens (logo PNG data-URL)
      await Promise.all(
        Array.from(iframeDoc.images).map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((r) => { img.onload = () => r(); img.onerror = () => r(); })
        )
      );

      // 4. folga extra para renderização final
      await new Promise<void>((r) => setTimeout(r, 150));

      // 5. abre diálogo de impressão
      win.print();

      // 6. remove iframe após fechar o diálogo (ou timeout de segurança)
      win.addEventListener("afterprint", cleanup, { once: true });
      setTimeout(cleanup, 30_000);
    };

    document.body.appendChild(iframe);
    iframe.src = blobUrl;
  });
}

// ─── HTML: etiqueta balança/mistura ──────────────────────────────────────────

function gerarConteudoBalanca(data: EtiquetaData, logoDataUrl: string): string {
  const dataProd =
    data.dataProd ??
    new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const nBateladas =
    data.tamanhoBatelada && data.tamanhoBatelada > 0
      ? Math.round(data.quantidade / data.tamanhoBatelada)
      : null;
  const batValue =
    nBateladas && data.tamanhoBatelada
      ? `${nBateladas}× ${data.tamanhoBatelada} kg`
      : "---";

  return (
    htmlLogoHeader(logoDataUrl, data.marca) +
    `<div class="produto-lib" style="${STY_PRODUTO}` +
    `text-align:center;padding:0.5mm 2mm;flex-shrink:0;overflow:hidden">` +
    esc(nomeProdutoEtiqueta(data.produto)) +
    `</div>` +
    `<div style="display:flex;flex:1;margin:1mm 2mm 2mm;min-height:0">` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        htmlCelula("LOTE", String(data.lote)) +
        htmlCelula("PESO LÍQUIDO", `${formatKg(data.quantidade)} kg`) +
      `</div>` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        htmlCelula("BATELADAS", batValue) +
        htmlCelula("PRODUÇÃO", dataProd) +
      `</div>` +
    `</div>`
  );
}

// ─── HTML: etiqueta de liberação ─────────────────────────────────────────────

function gerarConteudoLiberacao(
  data: EtiquetaLiberacaoPDFData & { quantidade: number },
  logoDataUrl: string,
): string {
  const validade = data.validade ?? "24 meses";

  return (
    htmlLogoHeader(logoDataUrl, data.marca) +
    `<div class="produto-lib" style="${STY_PRODUTO}` +
    `text-align:center;padding:0.5mm 2mm;flex-shrink:0;overflow:hidden">` +
    esc(nomeProdutoEtiqueta(data.produto)) +
    `</div>` +
    `<div style="display:flex;flex:1;margin:1mm 2mm 2mm;min-height:0">` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        htmlCelula("LOTE", String(data.lote)) +
        htmlCelula("PESO LÍQUIDO", `${formatKg(data.quantidade)} kg`) +
      `</div>` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        htmlCelula("DATA FAB.", data.dataProd) +
        htmlCelula("VALIDADE", validade) +
      `</div>` +
    `</div>`
  );
}

/** Carrega o logo da marca como data-URL para embutir no HTML (usado por ambas as etiquetas). */
async function carregarLogoLiberacao(marca: string | null | undefined): Promise<string> {
  const logoSrc = marca === "Pigma" ? "/logo-pigma.png" : "/logo-zan-collor.png";
  try {
    const img = await carregarImagemBase64(logoSrc);
    return img.base64;
  } catch {
    return "";
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMPLEMENTAÇÃO JSPDF (legado — ativo quando USAR_IMPRESSAO_HTML = false)
// ═══════════════════════════════════════════════════════════════════════════════

/** Renderiza cabeçalho com logo no doc jsPDF (fundo branco, sem bordas). */
function jsPdfLogoHeader(
  doc: jsPDF,
  logoBase64: string, logoNatW: number, logoNatH: number,
  marca: string | null | undefined,
  W: number, PAD: number,
): number {
  const logoW = W - 2 * PAD;
  const logoH = logoBase64 ? Math.min(logoW * (logoNatH / logoNatW), 20) : 14;
  const headerH = logoH + PAD * 2;

  // fundo branco explícito
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, W, headerH, "F");

  if (logoBase64) {
    doc.addImage(logoBase64, "PNG", PAD, PAD, logoW, logoH);
  } else {
    doc.setFontSize(20);
    doc.setFont("Anton", "normal");
    if (marca === "Zan Collor") {
      const zanPart = "ZAN ";
      const colPart = "COLLOR";
      const totalTW = doc.getTextWidth(zanPart + colPart);
      const startX  = (W - totalTW) / 2;
      doc.setTextColor(109, 40, 217);
      doc.text(zanPart, startX, headerH / 2 + 3);
      doc.setTextColor(29, 78, 216);
      doc.text(colPart, startX + doc.getTextWidth(zanPart), headerH / 2 + 3);
    } else {
      doc.setTextColor(0, 0, 0);
      doc.text(marca ?? "", W / 2, headerH / 2 + 3, { align: "center" });
    }
  }

  return headerH;
}

/** Renderiza células 2×2 no doc jsPDF (sem linhas divisórias). */
function jsPdfGrade2x2(
  doc: jsPDF,
  W: number, H: number, PAD: number,
  prodY: number,
  celulas: [string, string, string, string, string, string, string, string],
  // celulas: [label_esq_top, val_esq_top, label_dir_top, val_dir_top,
  //           label_esq_bot, val_esq_bot, label_dir_bot, val_dir_bot]
) {
  const dataTop    = prodY + 3;
  const dataBottom = H - PAD;
  const rowH       = (dataBottom - dataTop) / 2;
  const r1c        = dataTop + rowH * 0.5;
  const r2c        = dataTop + rowH * 1.5;
  const colMid     = W / 2;
  const leftX      = PAD + (colMid - PAD) / 2;
  const rightX     = colMid + (W - PAD - colMid) / 2;

  const drawCell = (label: string, value: string, cx: number, center: number) => {
    doc.setFontSize(10);
    doc.setFont("Anton", "normal");
    doc.setTextColor(0, 0, 0);
    doc.text(label, cx, center - 2, { align: "center" });
    doc.setFontSize(16);
    doc.setFont("Anton", "normal");
    doc.setTextColor(0, 0, 0);
    doc.text(value, cx, center + 5, { align: "center" });
  };

  drawCell(celulas[0], celulas[1], leftX,  r1c);
  drawCell(celulas[2], celulas[3], rightX, r1c);
  drawCell(celulas[4], celulas[5], leftX,  r2c);
  drawCell(celulas[6], celulas[7], rightX, r2c);
}

/** Renderiza uma página de etiqueta de balança/mistura no doc jsPDF. */
function renderPaginaBalanca(
  doc: jsPDF,
  data: EtiquetaData,
  logoBase64: string, logoNatW: number, logoNatH: number,
) {
  const W = 106; const H = 65; const PAD = 2;

  const dataProd =
    data.dataProd ??
    new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const nBateladas =
    data.tamanhoBatelada && data.tamanhoBatelada > 0
      ? Math.round(data.quantidade / data.tamanhoBatelada)
      : null;
  const batValue =
    nBateladas && data.tamanhoBatelada
      ? `${nBateladas}x ${data.tamanhoBatelada} kg`
      : "---";

  // fundo branco
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, W, H, "F");

  const headerH = jsPdfLogoHeader(doc, logoBase64, logoNatW, logoNatH, data.marca, W, PAD);

  // produto (auto-shrink)
  const prodNome = nomeProdutoEtiqueta(data.produto);
  doc.setFont("Anton", "normal");
  let prodFontSize = 20;
  doc.setFontSize(prodFontSize);
  while (prodFontSize > 10 && doc.getTextWidth(prodNome) > W - 16) {
    prodFontSize -= 1;
    doc.setFontSize(prodFontSize);
  }
  doc.setTextColor(0, 0, 0);
  const prodY = headerH + prodFontSize * 0.35 + 1;
  doc.text(prodNome, W / 2, prodY, { align: "center" });

  jsPdfGrade2x2(doc, W, H, PAD, prodY, [
    "LOTE",         String(data.lote),
    "BATELADAS",    batValue,
    "PESO LÍQUIDO", `${formatKg(data.quantidade)} kg`,
    "PRODUÇÃO",     dataProd,
  ]);
}

/** Renderiza uma página de etiqueta de liberação no doc jsPDF. */
function renderPaginaLiberacao(
  doc: jsPDF,
  data: EtiquetaLiberacaoPDFData & { quantidade: number },
  logoBase64: string, logoNatW: number, logoNatH: number,
) {
  const W = 106; const H = 65; const PAD = 2;

  // fundo branco
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, W, H, "F");

  const headerH = jsPdfLogoHeader(doc, logoBase64, logoNatW, logoNatH, data.marca, W, PAD);

  // produto (auto-shrink)
  const prodNome = nomeProdutoEtiqueta(data.produto);
  doc.setFont("Anton", "normal");
  let prodFontSize = 20;
  doc.setFontSize(prodFontSize);
  while (prodFontSize > 10 && doc.getTextWidth(prodNome) > W - 16) {
    prodFontSize -= 1;
    doc.setFontSize(prodFontSize);
  }
  doc.setTextColor(0, 0, 0);
  const prodY = headerH + prodFontSize * 0.35 + 1;
  doc.text(prodNome, W / 2, prodY, { align: "center" });

  const validade = data.validade ?? "24 meses";

  jsPdfGrade2x2(doc, W, H, PAD, prodY, [
    "LOTE",         String(data.lote),
    "DATA FAB.",    data.dataProd,
    "PESO LÍQUIDO", `${formatKg(data.quantidade)} kg`,
    "VALIDADE",     validade,
  ]);
}

/** Carrega logo e abre janela antes do await para preservar gesto do usuário (jsPDF). */
async function prepararImpressaoJsPdf(marca: string | null | undefined) {
  const win = window.open("about:blank", "_blank");
  const logoSrc = marca === "Pigma" ? "/logo-pigma.png" : "/logo-zan-collor.png";
  let logoBase64 = "";
  let logoNatW = 0;
  let logoNatH = 1;
  try {
    const img = await carregarImagemBase64(logoSrc);
    logoBase64 = img.base64;
    logoNatW   = img.natW;
    logoNatH   = img.natH;
  } catch { /* fallback texto */ }
  return { win, logoBase64, logoNatW, logoNatH };
}

function abrirPDF(doc: jsPDF, win: Window | null) {
  const blob = doc.output("blob");
  const url  = URL.createObjectURL(blob);
  const html =
    `<!DOCTYPE html><html><head><title>Etiqueta</title>` +
    `<style>*{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
    `html,body,iframe{width:100%;height:100%;border:none;overflow:hidden}</style>` +
    `</head><body><iframe src="${url}" style="width:100%;height:100%;border:none"></iframe></body></html>`;
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  } else {
    const w = window.open("about:blank", "_blank");
    if (w) { w.document.open(); w.document.write(html); w.document.close(); }
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ═══════════════════════════════════════════════════════════════════════════════
// FUNÇÕES PÚBLICAS
// ═══════════════════════════════════════════════════════════════════════════════

export async function imprimirEtiqueta(data: EtiquetaData): Promise<void> {
  if (USAR_IMPRESSAO_HTML) {
    const logoDataUrl = await carregarLogoLiberacao(data.marca);
    await imprimirViaHtml([gerarConteudoBalanca(data, logoDataUrl)]);
    return;
  }

  // ── legado jsPDF ──────────────────────────────────────────────────────────
  const { win, logoBase64, logoNatW, logoNatH } = await prepararImpressaoJsPdf(data.marca);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [106, 65] });
  doc.addFileToVFS("Anton-Regular.ttf", ANTON_FONT_BASE64);
  doc.addFont("Anton-Regular.ttf", "Anton", "normal");
  renderPaginaBalanca(doc, data, logoBase64, logoNatW, logoNatH);
  abrirPDF(doc, win);
}

export async function imprimirEtiquetaLiberacao(data: EtiquetaLiberacaoPDFData): Promise<void> {
  if (USAR_IMPRESSAO_HTML) {
    const logoDataUrl = await carregarLogoLiberacao(data.marca);
    await imprimirViaHtml([gerarConteudoLiberacao({ ...data }, logoDataUrl)]);
    return;
  }

  // ── legado jsPDF ──────────────────────────────────────────────────────────
  const { win, logoBase64, logoNatW, logoNatH } = await prepararImpressaoJsPdf(data.marca);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [106, 65] });
  doc.addFileToVFS("Anton-Regular.ttf", ANTON_FONT_BASE64);
  doc.addFont("Anton-Regular.ttf", "Anton", "normal");
  renderPaginaLiberacao(doc, data, logoBase64, logoNatW, logoNatH);
  abrirPDF(doc, win);
}

/** Imprime uma etiqueta por volume (p/ produção): qty × peso para cada linha. */
export async function imprimirEtiquetasProducao(
  base: EtiquetaLiberacaoPDFData,
  volumes: EmbalagemLinha[],
): Promise<void> {
  if (USAR_IMPRESSAO_HTML) {
    const logoDataUrl = await carregarLogoLiberacao(base.marca);
    const paginas: string[] = [];
    for (const vol of volumes) {
      for (let i = 0; i < vol.qty; i++) {
        paginas.push(gerarConteudoLiberacao({ ...base, quantidade: vol.peso }, logoDataUrl));
      }
    }
    await imprimirViaHtml(paginas);
    return;
  }

  // ── legado jsPDF ──────────────────────────────────────────────────────────
  const { win, logoBase64, logoNatW, logoNatH } = await prepararImpressaoJsPdf(base.marca);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [106, 65] });
  doc.addFileToVFS("Anton-Regular.ttf", ANTON_FONT_BASE64);
  doc.addFont("Anton-Regular.ttf", "Anton", "normal");
  let first = true;
  for (const vol of volumes) {
    for (let i = 0; i < vol.qty; i++) {
      if (!first) doc.addPage([106, 65], "landscape");
      first = false;
      renderPaginaLiberacao(doc, { ...base, quantidade: vol.peso }, logoBase64, logoNatW, logoNatH);
    }
  }
  abrirPDF(doc, win);
}
