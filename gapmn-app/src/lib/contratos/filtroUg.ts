// Filtro por UG nas telas de Reajustes e Termos Aditivos (pedido do Bruno, 07/12/2026): a UG é a UG responsável
// do contrato no SILOMS (contratos_scon.ugr, a mesma da carga: DACTA IV, HAMN, GAP-MN, BAMN…). A escolha fica
// guardada neste navegador e vale nas duas telas: o fiscal da HAMN abre sempre na HAMN.
export const CHAVE_UG = "gapmn:filtro-ug";

/** "DACTA IV", "dacta-iv" e "DACTAIV" são a mesma UG */
export const chaveUg = (ug: string | null | undefined) =>
  String(ug ?? "").toUpperCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Z0-9]/g, "");

/** UGs da lista com quantos contratos cada uma (o primeiro jeito de escrever vale como rótulo), em ordem alfabética */
export function opcoesUg(ugs: (string | null | undefined)[]): { ug: string; n: number }[] {
  const m = new Map<string, { ug: string; n: number }>();
  for (const u of ugs) {
    const k = chaveUg(u);
    if (!k) continue;
    const o = m.get(k);
    if (o) o.n++;
    else m.set(k, { ug: String(u).trim(), n: 1 });
  }
  return [...m.values()].sort((a, b) => a.ug.localeCompare(b.ug, "pt-BR"));
}

/** O contrato é da UG escolhida? (nenhuma escolhida = todas) */
export const daUg = (ug: string | null | undefined, escolhida: string) => !escolhida || chaveUg(ug) === chaveUg(escolhida);
