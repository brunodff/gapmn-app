// Fluxo fiscal → SCON da rev4 (11/12/2026): o fiscal gera todos os documentos (inclusive o Termo de Encerramento e a
// minuta do Termo de Rescisão), monta o subprocesso e envia à SCON; a SCON confere (na rescisão, leva a minuta à CJU),
// devolve se houver pendência e, com tudo assinado, faz os sistemas (checklist) e conclui. O banco confere de novo quem
// devolve, confere e conclui (migração 20261211b).
import type { Aba } from "./procedimentos.worker";

export type Situacao = "rascunho" | "gerado" | "enviado_scon" | "devolvido" | "conferido" | "concluido";
export const SITUACOES: Record<Situacao, { rotulo: string; cor: string }> = {
  rascunho: { rotulo: "rascunho", cor: "bg-amber-100 text-amber-800" },
  gerado: { rotulo: "documentos gerados", cor: "bg-sky-100 text-sky-800" },
  enviado_scon: { rotulo: "enviado à SCON", cor: "bg-violet-100 text-violet-800" },
  devolvido: { rotulo: "devolvido ao fiscal", cor: "bg-red-100 text-red-700" },
  conferido: { rotulo: "conferido pela SCON", cor: "bg-blue-100 text-blue-800" },
  concluido: { rotulo: "concluído", cor: "bg-emerald-100 text-emerald-700" },
};
export const SO_SCON: Situacao[] = ["devolvido", "conferido", "concluido"];
export const PERFIS_SCON = ["SCON", "ADMIN", "DEV"];
export const ehScon = (setor: string | null | undefined) => PERFIS_SCON.includes(String(setor ?? "").toUpperCase());

/** Checklist de sistemas da SCON (estado.sistemas): "Concluir" só com todos marcados. A Conta Vinculada não tem. */
export const SISTEMAS: Record<Aba, [string, string][]> = {
  encerramento: [
    ["saldo_siloms", "Retirada do saldo remanescente no SILOMS"],
    ["siafi", "Anulação dos saldos de empenho no SIAFI (e baixa na conta 8.1.2.3.1.02.01, se houver)"],
    ["contratosgov", "Contratos.gov.br: Termo de Encerramento anexado e Relatório Final lançado"],
    ["siloms_encerrado", "Contrato encerrado no SILOMS e PAG arquivado"],
  ],
  rescisao: [
    ["termo_extincao", "Termo de Extinção no Contratos.gov.br (publicação no DOU/PNCP)"],
    ["saldo_siloms", "Retirada do saldo remanescente no SILOMS"],
    ["siafi", "Anulação no SIAFI e baixa na conta 8.1.2.3.1.02.01"],
    ["siloms_portal", "Rescisão registrada no SILOMS e no Portal da FAB"],
    ["relatorio_final", "Relatório Final no Contratos.gov.br"],
  ],
  conta_vinculada: [],
};
export type Marcacao = { em: string; por: string | null };
export interface EstadoProcedimento {
  gerado_em?: string; arquivos?: string[]; zip_de?: { versao: number; salvo_em: string; salvo_por: string | null };
  /** o fiscal enviou o subprocesso à SCON */
  envio?: { subprocesso: string } & Marcacao;
  /** a SCON devolveu, com o motivo */
  devolucao?: { motivo: string } & Marcacao;
  conferido?: Marcacao;
  /** Rescisão: a SCON marcou o termo como aprovado pela CJU (sai sem MINUTA) */
  cju?: Marcacao;
  sistemas?: Record<string, Marcacao>;
}
export const sistemasCompletos = (aba: Aba, e: EstadoProcedimento) => SISTEMAS[aba].every(([k]) => !!e.sistemas?.[k]);

/** O que cada perfil pode fazer em cada situação (os botões da barra) */
export function acoes(situacao: Situacao, scon: boolean) {
  return {
    enviar: ["rascunho", "gerado", "devolvido"].includes(situacao),
    devolver: scon && ["gerado", "enviado_scon", "conferido"].includes(situacao),
    conferir: scon && ["gerado", "enviado_scon"].includes(situacao),
    sistemas: scon && situacao === "conferido",
    concluir: scon && situacao !== "concluido",
  };
}
