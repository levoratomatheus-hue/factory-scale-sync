import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

interface AdtValidadeDialogProps {
  open: boolean;
  lote: string | number;
  dataProdISO: string; // yyyy-mm-dd — usado como mínimo no input
  onConfirm: (validade: string) => void; // retorna dd/mm/yyyy
  onCancel: () => void;
}

export function AdtValidadeDialog({
  open,
  lote,
  dataProdISO,
  onConfirm,
  onCancel,
}: AdtValidadeDialogProps) {
  const lsKey = `adt_val_${lote}`;
  const [validade, setValidade] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let saved = "";
    try { saved = localStorage.getItem(lsKey) ?? ""; } catch { /* noop */ }
    setValidade(saved);
    setError("");
  }, [open, lsKey]);

  function handleConfirm() {
    if (!validade) {
      setError("Informe a data de validade.");
      return;
    }
    if (dataProdISO && validade < dataProdISO) {
      setError("A validade deve ser igual ou posterior à data de fabricação.");
      return;
    }
    try { localStorage.setItem(lsKey, validade); } catch { /* noop */ }
    const [y, m, d] = validade.split("-");
    onConfirm(`${d}/${m}/${y}`);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Produto ADT — data de validade</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-sm text-muted-foreground">
            Lote <strong>{lote}</strong> — informe a data de validade a imprimir na etiqueta.
          </p>
          <div className="space-y-1">
            <Label htmlFor="adt-validade-input">Data de validade</Label>
            <Input
              id="adt-validade-input"
              type="date"
              value={validade}
              min={dataProdISO}
              onChange={(e) => { setValidade(e.target.value); setError(""); }}
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancelar</Button>
          <Button onClick={handleConfirm}>Imprimir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
