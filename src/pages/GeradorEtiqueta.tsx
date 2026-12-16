import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Printer } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { getClasse } from "@/lib/utils";
import { AdtValidadeDialog } from "@/components/AdtValidadeDialog";

const MARCAS = ["Zan Collor", "Pigma", "Outra"];

type AdtDialogState = {
  lote: string;
  dataProdISO: string;
  dataProdFmt: string;
} | null;

export default function GeradorEtiqueta() {
  const hoje = new Date().toISOString().slice(0, 10);

  const [produto,    setProduto]    = useState("");
  const [lote,       setLote]       = useState("");
  const [quantidade, setQuantidade] = useState("");
  const [dataProd,   setDataProd]   = useState(hoje);
  const [valMeses,   setValMeses]   = useState("24");
  const [marca,      setMarca]      = useState("Zan Collor");
  const [loading,    setLoading]    = useState(false);
  const [adtDialog,  setAdtDialog]  = useState<AdtDialogState>(null);

  const dataFormatada = (() => {
    if (!dataProd) return "";
    const [y, m, d] = dataProd.split("-");
    return `${d}/${m}/${y}`;
  })();

  const qtdNum = parseFloat(quantidade.replace(",", ".")) || 0;

  async function doPrint(validade?: string) {
    setLoading(true);
    try {
      const { imprimirEtiquetaLiberacao } = await import("@/lib/printEtiqueta");
      await imprimirEtiquetaLiberacao({
        produto:  produto.trim().toUpperCase(),
        marca,
        lote:     lote.trim(),
        quantidade: qtdNum,
        dataProd: dataFormatada,
        validade,
      });
    } finally {
      setLoading(false);
    }
  }

  async function gerarEtiqueta() {
    if (!produto.trim())    { toast({ title: "Informe o produto",          variant: "destructive" }); return; }
    if (!lote.trim())       { toast({ title: "Informe o lote",             variant: "destructive" }); return; }
    if (qtdNum <= 0)        { toast({ title: "Informe a quantidade",       variant: "destructive" }); return; }
    if (!dataProd)          { toast({ title: "Informe a data de fabricação", variant: "destructive" }); return; }

    if (getClasse(produto.trim()) === "ADT") {
      setAdtDialog({ lote: lote.trim(), dataProdISO: dataProd, dataProdFmt: dataFormatada });
      return;
    }
    const validadeStr = valMeses.trim() ? `${valMeses.trim()} meses` : undefined;
    await doPrint(validadeStr);
  }

  return (
    <div className="p-6 max-w-md mx-auto space-y-6">
      <h1 className="text-xl font-semibold">Gerador de Etiqueta</h1>

      <div className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="produto">Produto</Label>
          <Input
            id="produto"
            placeholder="Ex.: MBG-10-1869 AZUL-A"
            value={produto}
            onChange={(e) => setProduto(e.target.value)}
            className="uppercase"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="marca">Marca</Label>
          <Select value={marca} onValueChange={setMarca}>
            <SelectTrigger id="marca">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MARCAS.map((m) => (
                <SelectItem key={m} value={m}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="lote">Lote</Label>
          <Input
            id="lote"
            placeholder="Ex.: 2410001"
            value={lote}
            onChange={(e) => setLote(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="quantidade">Quantidade (kg)</Label>
          <Input
            id="quantidade"
            inputMode="decimal"
            placeholder="Ex.: 25,000"
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value.replace(/[^0-9,.]/g, ""))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="dataProd">Data de Fabricação</Label>
          <Input
            id="dataProd"
            type="date"
            value={dataProd}
            onChange={(e) => setDataProd(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="valMeses">Validade (meses)</Label>
          <Input
            id="valMeses"
            inputMode="numeric"
            placeholder="Ex.: 24"
            value={valMeses}
            onChange={(e) => setValMeses(e.target.value.replace(/[^0-9]/g, ""))}
          />
        </div>
      </div>

      <Button className="w-full" onClick={gerarEtiqueta} disabled={loading}>
        <Printer className="h-4 w-4 mr-2" />
        {loading ? "Gerando…" : "Gerar Etiqueta"}
      </Button>

      {adtDialog && (
        <AdtValidadeDialog
          open={true}
          lote={adtDialog.lote}
          dataProdISO={adtDialog.dataProdISO}
          onConfirm={(validade) => { setAdtDialog(null); doPrint(validade); }}
          onCancel={() => setAdtDialog(null)}
        />
      )}
    </div>
  );
}
