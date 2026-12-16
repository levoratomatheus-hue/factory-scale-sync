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
  onConfirm: (validade: string) => void; // retorna ex.: "24 meses"
  onCancel: () => void;
}

export function AdtValidadeDialog({ open, lote, onConfirm, onCancel }: AdtValidadeDialogProps) {
  const lsKey = `adt_val_${lote}`;
  const [meses, setMeses] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let saved = "";
    try { saved = localStorage.getItem(lsKey) ?? ""; } catch { /* noop */ }
    setMeses(saved);
    setError("");
  }, [open, lsKey]);

  function handleConfirm() {
    if (!meses.trim()) {
      setError("Informe a quantidade de meses.");
      return;
    }
    try { localStorage.setItem(lsKey, meses); } catch { /* noop */ }
    onConfirm(`${meses.trim()} meses`);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Produto ADT — validade</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-sm text-muted-foreground">
            Lote <strong>{lote}</strong> — informe a validade em meses.
          </p>
          <div className="space-y-1">
            <Label htmlFor="adt-validade-input">Validade (meses)</Label>
            <Input
              id="adt-validade-input"
              inputMode="numeric"
              placeholder="Ex.: 24"
              value={meses}
              onChange={(e) => { setMeses(e.target.value.replace(/[^0-9]/g, "")); setError(""); }}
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
