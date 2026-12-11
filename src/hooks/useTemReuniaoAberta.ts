import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export function useTemReuniaoAberta(enabled = true) {
  const [temReuniao, setTemReuniao] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let ativo = true;
    const checar = async () => {
      const { count } = await (supabase as any)
        .from('reunioes').select('id', { count: 'exact', head: true }).eq('status', 'aberta');
      if (ativo) setTemReuniao((count ?? 0) > 0);
    };
    checar();
    const t = setInterval(checar, 60000);
    return () => { ativo = false; clearInterval(t); };
  }, [enabled]);
  return temReuniao;
}
