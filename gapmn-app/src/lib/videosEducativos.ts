// Vídeos da pasta "Vídeos educativos" das abas Reajustes e Termos Aditivos (atualização da SCON de 10/12/2026 e
// revisão 14). Usada pela pasta (components/TutorialAjuda.tsx) e pela ajuda "?" da Lista dos aditivos (revisão 13).

const BASE = "/tutoriais";
const EDU = `${BASE}/educativos`;

export type TemaEducativo = "Reajuste" | "Termos Aditivos";
export interface VideoEducativo {
  id: string; tema: TemaEducativo; serie?: string; titulo: string; dica: string; duracao: string;
  video: string; capa: string;
  /** data em que entrou (selo NOVO por 30 dias) */
  desde: string;
}

// A ordem da lista é a ordem de exibição dentro de cada tema. O "O mínimo que o fiscal precisa saber" e as "Regras
// básicas" são os educativos de 07 e 08/12 (mesmos arquivos, capas novas); as microaulas são da revisão 13.
export const VIDEOS_EDUCATIVOS: VideoEducativo[] = [
  {
    id: "reajuste-01", tema: "Reajuste", titulo: "O mínimo que o fiscal precisa saber", duracao: "4:55",
    dica: "O que é reajuste na Lei 14.133, tipos de contrato, índices e por que o fiscal deve se antecipar.",
    video: `${BASE}/educativo-reajuste.mp4`, capa: `${EDU}/reajuste-01-o-minimo-que-o-fiscal-precisa-saber.jpg`, desde: "2026-12-07",
  },
  {
    id: "reajuste-02", tema: "Reajuste", titulo: "Como consultar o índice", duracao: "3:24",
    dica: "Período de 12 meses, Calculadora do Cidadão com R$ 1,00, tabela da FGV e erros comuns.",
    video: `${EDU}/reajuste-02-como-consultar-o-indice.mp4`, capa: `${EDU}/reajuste-02-como-consultar-o-indice.jpg`, desde: "2026-12-10",
  },
  {
    id: "reajuste-03", tema: "Reajuste", titulo: "Supressão no meio do reajuste", duracao: "3:16",
    dica: "Como ler a memória de cálculo mês a mês quando um termo aditivo muda a quantidade.",
    video: `${EDU}/reajuste-03-supressao-no-meio-do-reajuste.mp4`, capa: `${EDU}/reajuste-03-supressao-no-meio-do-reajuste.jpg`, desde: "2026-12-10",
  },
  {
    id: "educativo", tema: "Termos Aditivos", titulo: "Regras básicas para o fiscal", duracao: "5 min",
    dica: "O que pode por aditivo, parecer referencial x CJU, prorrogação, limites e custeio.",
    video: `${BASE}/educativo-termos-aditivos.mp4`, capa: `${EDU}/termos-aditivos-01-regras-basicas-para-o-fiscal.jpg`, desde: "2026-12-08",
  },
  {
    id: "micro1", tema: "Termos Aditivos", serie: "Microaula 1", titulo: "Calendário da prorrogação", duracao: "2 min",
    dica: "Contando para trás a partir do fim da vigência: o que fazer e quando.",
    video: `${BASE}/micro-calendario-prorrogacao.mp4`, capa: `${BASE}/capa-micro-calendario-prorrogacao.jpg`, desde: "2026-12-10",
  },
  {
    id: "micro2", tema: "Termos Aditivos", serie: "Microaula 2", titulo: "Limites de 25%", duracao: "2 min",
    dica: "Como somar acréscimos e supressões sem compensar um com o outro.",
    video: `${BASE}/micro-limites-25.mp4`, capa: `${BASE}/capa-micro-limites-25.jpg`, desde: "2026-12-10",
  },
  {
    id: "micro3", tema: "Termos Aditivos", serie: "Microaula 3", titulo: "Consultas obrigatórias", duracao: "1,5 min",
    dica: "SICAF, CADIN e CEIS/CNEP/CNJ/TCU: onde consultar e o que olhar.",
    video: `${BASE}/micro-consultas-obrigatorias.mp4`, capa: `${BASE}/capa-micro-consultas-obrigatorias.jpg`, desde: "2026-12-10",
  },
];

/** Vídeo da pasta pelo endereço do arquivo (a ajuda "?" da Lista guarda o endereço e o segundo) */
export const videoPeloArquivo = (arquivo: string) => VIDEOS_EDUCATIVOS.find((v) => v.video === arquivo.split("?")[0]) ?? null;
