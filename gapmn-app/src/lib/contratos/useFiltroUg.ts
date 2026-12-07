import { useState } from "react";
import { CHAVE_UG } from "./filtroUg";

function lida(): string {
  try { return localStorage.getItem(CHAVE_UG) ?? ""; } catch { return ""; }
}

/** UG escolhida nos Reajustes e nos Termos Aditivos, guardada neste navegador (sem acesso ao localStorage, vale só
 *  enquanto a tela está aberta) */
export function useFiltroUg(): [string, (ug: string) => void] {
  const [ug, setUg] = useState(lida);
  const mudar = (v: string) => {
    setUg(v);
    try { if (v) localStorage.setItem(CHAVE_UG, v); else localStorage.removeItem(CHAVE_UG); } catch { /* só nesta tela */ }
  };
  return [ug, mudar];
}
