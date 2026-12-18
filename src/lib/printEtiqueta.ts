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

const fmtKg0 = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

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

/** CSS base embutido no <head> do documento de impressão. */
function cssPaginaBase(): string {
  return (
    `@font-face{font-family:'Anton';src:url('data:font/truetype;base64,${ANTON_FONT_BASE64}')format('truetype');font-weight:normal;font-style:normal;}` +
    `@page{size:106mm 65mm;margin:0}` +
    `*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;margin:0;padding:0}` +
    `html,body{width:106mm;background:#fff;overflow:visible}`
  );
}

/**
 * Recebe um array de strings com o HTML interno de cada etiqueta,
 * monta um único documento HTML e imprime via iframe oculto.
 * Aguarda fontes + imagens antes de chamar print(); remove o iframe ao fechar o diálogo.
 */
async function imprimirViaHtml(paginas: string[]): Promise<void> {
  const paginasHtml = paginas
    .map((conteudo, i) => {
      const pageBreak = i < paginas.length - 1 ? "page-break-after:always;" : "";
      return (
        `<div style="width:106mm;height:65mm;display:flex;flex-direction:column;` +
        `overflow:hidden;background:#fff;${pageBreak}` +
        `box-shadow:inset 0 0 0 0.4mm #a0a0a0;border-radius:1mm">` +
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

      // 2. auto-fit do nome do produto em etiquetas de liberação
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

function htmlHeaderBalanca(marca: string | null | undefined): string {
  const base =
    "height:19mm;flex-shrink:0;display:flex;flex-direction:column;" +
    "align-items:center;justify-content:center;gap:0.5mm;";

  if (marca === "Pigma") {
    return (
      `<div style="${base}background:#fdf2f8;border-bottom:0.4mm solid #ec4899;">` +
      `<span style="font-family:Anton,sans-serif;font-size:20pt;color:#be185d;line-height:1">PIGMA</span>` +
      `<span style="font-family:Anton,sans-serif;font-size:8pt;color:#be185d;line-height:1">Pigmentos de Alta Performance</span>` +
      `</div>`
    );
  }
  if (marca === "Zan Collor") {
    return (
      `<div style="${base}background:#f5f3ff;border-bottom:0.4mm solid #7c3aed;">` +
      `<span style="font-family:Anton,sans-serif;font-size:20pt;line-height:1">` +
      `<span style="color:#6d28d9">ZAN </span><span style="color:#1d4ed8">COLLOR</span></span>` +
      `<span style="font-family:Anton,sans-serif;font-size:8pt;color:#6d28d9;line-height:1">masterbatches</span>` +
      `</div>`
    );
  }
  return (
    `<div style="${base}background:#f5f5f5;border-bottom:0.4mm solid #c8c8c8;">` +
    `<span style="font-family:Anton,sans-serif;font-size:18pt;color:#1e1e1e;line-height:1">${esc(marca ?? "")}</span>` +
    `</div>`
  );
}

function htmlCelulaBalanca(label: string, value: string): string {
  return (
    `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;min-height:0">` +
    `<span style="font-family:Anton,sans-serif;font-size:10pt;color:#0a0a0a;line-height:1">${esc(label)}</span>` +
    `<span style="font-family:Anton,sans-serif;font-size:16pt;color:#0a0a0a;line-height:1.1">${esc(value)}</span>` +
    `</div>`
  );
}

function gerarConteudoBalanca(data: EtiquetaData): string {
  const dataProd =
    data.dataProd ??
    new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const nBateladas =
    data.tamanhoBatelada && data.tamanhoBatelada > 0
      ? Math.round(data.quantidade / data.tamanhoBatelada)
      : null;
  const batValue =
    nBateladas && data.tamanhoBatelada
      ? `${nBateladas}× ${fmtKg0(data.tamanhoBatelada)} kg`
      : "---";

  return (
    htmlHeaderBalanca(data.marca) +
    `<div style="font-family:Anton,sans-serif;font-size:14pt;color:#0f0f0f;` +
    `text-align:center;padding:1.5mm 2mm 0;line-height:1.15;flex-shrink:0">` +
    esc(nomeProdutoEtiqueta(data.produto)) +
    `</div>` +
    `<div style="height:0.3mm;background:#c8c8c8;margin:1.5mm 2mm;flex-shrink:0"></div>` +
    `<div style="display:flex;flex:1;margin:0 2mm 2mm;min-height:0">` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        htmlCelulaBalanca("LOTE", String(data.lote)) +
        htmlCelulaBalanca("PESO LÍQUIDO", `${fmtKg0(data.quantidade)} kg`) +
      `</div>` +
      `<div style="width:0.2mm;background:#c8c8c8;flex-shrink:0"></div>` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        htmlCelulaBalanca("BATELADAS", batValue) +
        htmlCelulaBalanca("PRODUÇÃO", dataProd) +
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

  let logoHtml: string;
  if (logoDataUrl) {
    logoHtml =
      `<img src="${logoDataUrl}" style="max-width:102mm;max-height:16mm;` +
      `object-fit:contain;display:block;margin:0 auto;">`;
  } else if (data.marca === "Zan Collor") {
    logoHtml =
      `<span style="font-family:Anton,sans-serif;font-size:20pt">` +
      `<span style="color:#6d28d9">ZAN </span><span style="color:#1d4ed8">COLLOR</span></span>`;
  } else if (data.marca === "Pigma") {
    logoHtml = `<span style="font-family:Anton,sans-serif;font-size:20pt;color:#be185d">PIGMA</span>`;
  } else {
    logoHtml =
      `<span style="font-family:Anton,sans-serif;font-size:18pt;color:#1e1e1e">${esc(data.marca ?? "")}</span>`;
  }

  const celulaLiberacao = (label: string, value: string) =>
    `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;min-height:0">` +
    `<span style="font-family:Anton,sans-serif;font-size:10pt;color:#0a0a0a;line-height:1">${esc(label)}</span>` +
    `<span style="font-family:Anton,sans-serif;font-size:16pt;color:#0a0a0a;line-height:1.1">${esc(value)}</span>` +
    `</div>`;

  return (
    `<div style="height:20mm;flex-shrink:0;background:#f5f3ff;` +
    `display:flex;align-items:center;justify-content:center;padding:2mm">` +
    logoHtml +
    `</div>` +
    `<div class="produto-lib" style="font-family:Anton,sans-serif;font-size:20pt;color:#0f0f0f;` +
    `text-align:center;padding:0.5mm 2mm;flex-shrink:0;line-height:1.1;overflow:hidden">` +
    esc(nomeProdutoEtiqueta(data.produto)) +
    `</div>` +
    `<div style="display:flex;flex:1;margin:1mm 2mm 2mm;min-height:0">` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        celulaLiberacao("LOTE", String(data.lote)) +
        celulaLiberacao("PESO LÍQUIDO", `${formatKg(data.quantidade)} kg`) +
      `</div>` +
      `<div style="width:0.2mm;background:#c8c8c8;flex-shrink:0"></div>` +
      `<div style="display:flex;flex-direction:column;flex:1;min-width:0">` +
        celulaLiberacao("DATA FAB.", data.dataProd) +
        celulaLiberacao("VALIDADE", validade) +
      `</div>` +
    `</div>`
  );
}

/** Carrega o logo da marca como data-URL para embutir no HTML. */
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

/** Renderiza uma página de etiqueta de liberação no doc jsPDF atual. */
function renderPaginaLiberacao(
  doc: jsPDF,
  data: EtiquetaLiberacaoPDFData & { quantidade: number },
  logoBase64: string, logoNatW: number, logoNatH: number,
) {
  const W = 106;
  const H = 65;
  const PAD = 2;

  // ── Fundo branco ─────────────────────────────────────────────────────────
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, W, H, "F");

  // ── Faixa superior com logo ───────────────────────────────────────────────
  const logoW = W - 2 * PAD;
  const logoH = logoBase64
    ? Math.min(logoW * (logoNatH / logoNatW), 20)
    : 14;
  const headerH = logoH + PAD * 2;

  doc.setFillColor(245, 243, 255);
  doc.rect(0, 0, W, headerH, "F");

  if (logoBase64) {
    doc.addImage(logoBase64, "PNG", PAD, PAD, logoW, logoH);
  } else {
    doc.setFontSize(20);
    doc.setFont("Anton", "normal");
    const zanPart = "ZAN ";
    const colPart = "COLLOR";
    const totalTW = doc.getTextWidth(zanPart + colPart);
    const startX  = (W - totalTW) / 2;
    doc.setTextColor(109, 40, 217);
    doc.text(zanPart, startX, headerH / 2 + 3);
    doc.setTextColor(29, 78, 216);
    doc.text(colPart, startX + doc.getTextWidth(zanPart), headerH / 2 + 3);
  }

  // ── Produto: fonte grande, reduz até caber em uma linha ──────────────────
  const prodNome = nomeProdutoEtiqueta(data.produto);
  doc.setFont("Anton", "normal");
  let prodFontSize = 20;
  doc.setFontSize(prodFontSize);
  while (prodFontSize > 10 && doc.getTextWidth(prodNome) > W - 16) {
    prodFontSize -= 1;
    doc.setFontSize(prodFontSize);
  }
  doc.setTextColor(15, 15, 15);
  const prodY = headerH + prodFontSize * 0.35 + 1;
  doc.text(prodNome, W / 2, prodY, { align: "center" });

  // ── Células 2×2: distribuídas do fim do produto até o fundo da etiqueta ──
  const dataTop    = prodY + 3;
  const dataBottom = H - PAD;
  const rowH       = (dataBottom - dataTop) / 2;

  const r1c = dataTop + rowH * 0.5;
  const r2c = dataTop + rowH * 1.5;

  const colMid = W / 2;
  const leftX  = PAD + (colMid - PAD) / 2;
  const rightX = colMid + (W - PAD - colMid) / 2;

  const drawCell = (label: string, value: string, cx: number, center: number) => {
    doc.setFontSize(10);
    doc.setFont("Anton", "normal");
    doc.setTextColor(10, 10, 10);
    doc.text(label, cx, center - 2, { align: "center" });
    doc.setFontSize(16);
    doc.setFont("Anton", "normal");
    doc.setTextColor(10, 10, 10);
    doc.text(value, cx, center + 5, { align: "center" });
  };

  const validade = data.validade ?? "24 meses";

  drawCell("LOTE",         String(data.lote),                 leftX,  r1c);
  drawCell("PESO LÍQUIDO", `${formatKg(data.quantidade)} kg`, leftX,  r2c);
  drawCell("DATA FAB.",    data.dataProd,                     rightX, r1c);
  drawCell("VALIDADE",     validade,                          rightX, r2c);
}

/** Carrega logo e abre janela antes do await para preservar gesto do usuário (jsPDF). */
async function prepararImpressaoLiberacao(marca: string | null | undefined) {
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
  const html = `<!DOCTYPE html><html><head><title>Etiqueta</title>
<style>*{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body,iframe{width:100%;height:100%;border:none;overflow:hidden}</style>
</head><body><iframe src="${url}" style="width:100%;height:100%;border:none"></iframe></body></html>`;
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
    await imprimirViaHtml([gerarConteudoBalanca(data)]);
    return;
  }

  // ── legado jsPDF ──────────────────────────────────────────────────────────
  const W = 106;
  const H = 65;
  const PAD = 2;

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [106, 65] });

  doc.addFileToVFS("Anton-Regular.ttf", ANTON_FONT_BASE64);
  doc.addFont("Anton-Regular.ttf", "Anton", "normal");

  const dataProd =
    data.dataProd ??
    new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

  const nBateladas =
    data.tamanhoBatelada && data.tamanhoBatelada > 0
      ? Math.round(data.quantidade / data.tamanhoBatelada)
      : null;

  // ── Fundo branco ─────────────────────────────────────────────────────────
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, W, H, "F");

  // ── Faixa superior (marca) ───────────────────────────────────────────────
  const headerH = 19;

  if (data.marca === "Pigma") {
    doc.setFillColor(253, 242, 248);
    doc.rect(0, 0, W, headerH, "F");

    doc.setFontSize(20);
    doc.setFont("Anton", "normal");
    doc.setTextColor(190, 24, 93);
    doc.text("PIGMA", W / 2, 12, { align: "center" });

    doc.setFontSize(8);
    doc.setFont("Anton", "normal");
    doc.setTextColor(190, 24, 93);
    doc.text("Pigmentos de Alta Performance", W / 2, 17.5, { align: "center" });

    doc.setDrawColor(236, 72, 153);
    doc.setLineWidth(0.4);
    doc.line(0, headerH, W, headerH);

  } else if (data.marca === "Zan Collor") {
    doc.setFillColor(245, 243, 255);
    doc.rect(0, 0, W, headerH, "F");

    doc.setFontSize(20);
    doc.setFont("Anton", "normal");
    const zanPart = "ZAN ";
    const colPart = "COLLOR";
    const totalTW = doc.getTextWidth(zanPart + colPart);
    const startX = (W - totalTW) / 2;
    doc.setTextColor(109, 40, 217);
    doc.text(zanPart, startX, 12);
    doc.setTextColor(29, 78, 216);
    doc.text(colPart, startX + doc.getTextWidth(zanPart), 12);

    doc.setFontSize(8);
    doc.setFont("Anton", "normal");
    doc.setTextColor(109, 40, 217);
    doc.text("masterbatches", W / 2, 17.5, { align: "center" });

    doc.setDrawColor(124, 58, 237);
    doc.setLineWidth(0.4);
    doc.line(0, headerH, W, headerH);

  } else {
    doc.setFillColor(245, 245, 245);
    doc.rect(0, 0, W, headerH, "F");

    doc.setFontSize(18);
    doc.setFont("Anton", "normal");
    doc.setTextColor(30, 30, 30);
    doc.text(data.marca ?? "", W / 2, 13, { align: "center" });

    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.4);
    doc.line(0, headerH, W, headerH);
  }

  // ── Produto ──────────────────────────────────────────────────────────────
  doc.setFontSize(14);
  doc.setFont("Anton", "normal");
  doc.setTextColor(15, 15, 15);
  const prodLines = doc.splitTextToSize(nomeProdutoEtiqueta(data.produto), W - PAD * 2) as string[];
  const prodY = headerH + 8;
  doc.text(prodLines, W / 2, prodY, { align: "center" });
  const prodBottom = prodY + (prodLines.length - 1) * 5.5;

  // ── Separador ────────────────────────────────────────────────────────────
  const sepY = prodBottom + 3;
  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.3);
  doc.line(PAD, sepY, W - PAD, sepY);

  // ── Campos de dados: 2 colunas × 2 linhas ────────────────────────────────
  const colMid = W / 2;
  const leftX  = PAD + (colMid - PAD) / 2;
  const rightX = colMid + (W - PAD - colMid) / 2;

  const rowTopLabelY = sepY + 5;
  const rowTopValueY = rowTopLabelY + 7;
  const rowBotLabelY = rowTopValueY + 10;
  const rowBotValueY = rowBotLabelY + 7;

  const drawCell = (label: string, value: string, cx: number, labelY: number, valueY: number) => {
    doc.setFontSize(10);
    doc.setFont("Anton", "normal");
    doc.setTextColor(10, 10, 10);
    doc.text(label, cx, labelY, { align: "center" });

    doc.setFontSize(16);
    doc.setFont("Anton", "normal");
    doc.setTextColor(10, 10, 10);
    doc.text(value, cx, valueY, { align: "center" });
  };

  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.2);
  doc.line(colMid, sepY + 2, colMid, H - PAD);

  drawCell("LOTE",         String(data.lote),                                leftX,  rowTopLabelY, rowTopValueY);
  drawCell("PESO LÍQUIDO", `${fmtKg0(data.quantidade)} kg`,                  leftX,  rowBotLabelY, rowBotValueY);

  const batValue = nBateladas && data.tamanhoBatelada
    ? `${nBateladas}× ${fmtKg0(data.tamanhoBatelada)} kg`
    : "---";
  drawCell("BATELADAS", batValue, rightX, rowTopLabelY, rowTopValueY);
  drawCell("PRODUÇÃO",  dataProd, rightX, rowBotLabelY, rowBotValueY);

  // ── Borda geral ──────────────────────────────────────────────────────────
  doc.setDrawColor(160, 160, 160);
  doc.setLineWidth(0.4);
  doc.roundedRect(0.5, 0.5, W - 1, H - 1, 1, 1, "S");

  doc.output("dataurlnewwindow");
}

export async function imprimirEtiquetaLiberacao(data: EtiquetaLiberacaoPDFData): Promise<void> {
  if (USAR_IMPRESSAO_HTML) {
    const logoDataUrl = await carregarLogoLiberacao(data.marca);
    await imprimirViaHtml([gerarConteudoLiberacao({ ...data }, logoDataUrl)]);
    return;
  }

  // ── legado jsPDF ──────────────────────────────────────────────────────────
  const { win, logoBase64, logoNatW, logoNatH } = await prepararImpressaoLiberacao(data.marca);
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
  const { win, logoBase64, logoNatW, logoNatH } = await prepararImpressaoLiberacao(base.marca);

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
