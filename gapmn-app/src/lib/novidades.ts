// Quadro "Novidades" do canto inferior esquerdo do app (AppChat). Regra do Bruno (07/12/2026): toda entrega
// publicada entra aqui, a mais nova primeiro, com a data e o que mudou para quem usa o app (sem termos técnicos).
// O quadro gira as mais recentes e o "ver todas" abre a lista inteira.

/** data: "aaaa-mm-dd" (ou só "aaaa-mm" nas antigas, sem o dia) */
export type Novidade = { data: string; texto: string };

export const NOVIDADES: Novidade[] = [
  { data: "2026-12-11", texto: "Encerramento e Rescisão: o fiscal gera tudo e envia à SCON, que confere, faz os sistemas e conclui" },
  { data: "2026-12-11", texto: "Contratos: abas Encerramento, Rescisão e Conta Vinculada, com a Lista e os documentos da SCON" },
  { data: "2026-12-11", texto: "Conta Vinculada: vídeo e Guia do Fiscal na própria tela" },
  { data: "2026-12-10", texto: "Termos Aditivos: radar dos contratos que vencem em 150 dias e calendário da prorrogação" },
  { data: "2026-12-10", texto: "Termos Aditivos: limites de 25% pelo histórico, ajuda “?” na Lista e conferência antes de gerar" },
  { data: "2026-12-10", texto: "Termos Aditivos: página Aprender, com glossário e teste rápido" },
  { data: "2026-12-10", texto: "Reajustes e Termos Aditivos: pasta “Vídeos educativos”, com 2 vídeos de reajuste e 3 microaulas novas" },
  { data: "2026-12-10", texto: "Painel de reajustes: coluna Retroativo (meses em que o preço já devia estar reajustado) e Próximos efeitos" },
  { data: "2026-12-10", texto: "Robô de Empenhos 2.10.1: avisa no painel quando sai versão nova e cria subprocesso só com o PDF da solicitação" },
  { data: "2026-12-09", texto: "Termos Aditivos: consulta ao CADIN na Lista de Verificação, logo depois do SICAF" },
  { data: "2026-12-09", texto: "Reajustes e Termos Aditivos: vídeos educativos na barra de ajuda" },
  { data: "2026-12-09", texto: "Reajustes: link da FGV na página certa do ano e aviso quando o PDF lido é a minuta" },
  { data: "2026-12-09", texto: "Segurança: cadastro só com e-mail @fab.mil.br e envios de e-mail e WhatsApp protegidos" },
  { data: "2026-12-07", texto: "Sugestões e melhorias: escreva no campo do menu lateral" },
  { data: "2026-12-07", texto: "Reajustes e Termos Aditivos: filtro por UG (a escolha fica guardada no navegador)" },
  { data: "2026-12-07", texto: "O chat do app agora se chama IA SKY" },
  { data: "2026-12-07", texto: "Reajustes: memória mês a mês quando há supressão ou acréscimo no meio do reajuste" },
  { data: "2026-12-07", texto: "Reajustes: Calculadora do Cidadão sempre com R$ 1,00, com o índice a conferir no print" },
  { data: "2026-12-07", texto: "Reajustes: efeitos financeiros no 1º dia do mês seguinte ao fim do período do índice" },
  { data: "2026-12-02", texto: "Reajustes: INCC a partir do mês seguinte ao orçamento e itens do contrato inicial lidos do PDF" },
  { data: "2026-11-30", texto: "Termos Aditivos: repactuação, quadro do reajuste e filtros por tipo de contrato" },
  { data: "2026-11-30", texto: "Termos Aditivos: vídeo e manual do fiscal na própria tela" },
  { data: "2026-11-30", texto: "Gerar Contrato (SCON): minuta pelas regras da SCON e solicitação de empenho do SILOMS" },
  { data: "2026-11-26", texto: "Termos Aditivos: Termo Aditivo, Termo de Apostilamento e Demonstrativo de Saldo" },
  { data: "2026-11-26", texto: "Painel de reajustes: remanejamento de saldo entre contratos do mesmo grupo" },
  { data: "2026-11-25", texto: "Termos Aditivos: Parecer Técnico gerado e prints da Calculadora guardados" },
  { data: "2026-11-24", texto: "Termos Aditivos: documentos do aditivo gerados com o kit da SCON" },
  { data: "2026-11-24", texto: "Chat responde com os dados do app e mostra o botão da tela onde eles estão" },
  { data: "2026-11-24", texto: "Acompanhamento do PCA da SLIC" },
  { data: "2026-11-23", texto: "Alertas do Diário Oficial da União (DOU) por palavra-chave" },
  { data: "2026-11-23", texto: "Botão modo dia/noite na barra de cima" },
  { data: "2026-11-23", texto: "Reajustes abertos a todos os usuários; INCC buscado direto na FGV" },
  { data: "2026-11-19", texto: "Mapa das compras em Licitações" },
  { data: "2026-11-18", texto: "Reajuste de outra UG: as OMs apoiadas geram o próprio reajuste" },
  { data: "2026-11-18", texto: "AGU: pareceres referenciais atualizados todo dia" },
  { data: "2026-11-17", texto: "TCU: jurisprudência, inidôneos e CADIRREG atualizados todo dia" },
  { data: "2026-11-16", texto: "Reajuste por apostilamento: memória, parecer e termo gerados no navegador" },
  { data: "2026-11-11", texto: "Atas de RP atualizadas sozinhas pelo PNCP" },
  { data: "2026-10-28", texto: "Solicitações: e-mail automático ao fiscal com a NE assinada" },
  { data: "2026-10-22", texto: "Indicadores: coleta mensal pelo formulário do app" },
  { data: "2026-10-21", texto: "Painel de Execução: empenhos do ano por item, categoria e contrato" },
  { data: "2026-10-20", texto: "Painel Orçamentário: crédito disponível e idade do crédito" },
  { data: "2026-05", texto: "Gerador de Apostilamento com cálculo IPCA via API do Banco Central" },
  { data: "2026-05", texto: "Robô de ATAs: coluna de próximo reajuste e sincronização automática" },
  { data: "2026-05", texto: "Robô CNET: extração completa de propostas do ComprasNet para planilha" },
  { data: "2026-05", texto: "Despachante SILOMS: painel de frases favoritas para despachos rápidos" },
  { data: "2026-04", texto: "Assistente SILOMS: leitura e registro automático de andamento de empenhos" },
  { data: "2026-04", texto: "Feed de acompanhamentos com notificações push em tempo real" },
  { data: "2026-03", texto: "Indicadores de Lotação e controle de elaboração de processos licitatórios" },
  { data: "2026-01", texto: "Lançamento da plataforma GAP-MN com autenticação e perfis por setor" },
];

/** Cartões fixos do quadro (depois das novidades) */
const FIXOS: { cor: string; text: string; img: string }[] = [
  { cor: "#fbbf24", img: "/acantus.png", text: "Acantus — Inspirado na folha de acanto — símbolo da intendência — o Acantus representa a pureza de caráter, a perfeição moral e o trabalho honesto" },
  { cor: "#38bdf8", img: "/gapmn.png", text: "DOM — Grupamento de Apoio de Manaus - Prover apoio administrativo às organizações sediadas na Guarnição de Aeronáutica de Manaus, com vistas à preservação da capacidade de combate da Força Aérea Brasileira na Amazônia Ocidental." },
];

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const CORES = ["#3FA9FF", "#34d399", "#a78bfa", "#fb7185", "#fbbf24"];

/** "2026-12-07" → "Dez 2026" */
export function rotuloMes(data: string): string {
  const [a, m] = data.split("-").map(Number);
  return `${MESES[(m || 1) - 1]} ${a}`;
}

/** "2026-12-07" → "07/12"; só o mês ("2026-05") → "" */
export const diaMes = (data: string) => (data.length >= 10 ? `${data.slice(8, 10)}/${data.slice(5, 7)}` : "");

/** Mais nova primeiro (a ordem da lista, para duas do mesmo dia) */
export function ordenadas(lista: Novidade[] = NOVIDADES): Novidade[] {
  return lista.map((n, i) => ({ n, i })).sort((x, y) => y.n.data.localeCompare(x.n.data) || x.i - y.i).map((x) => x.n);
}

/** Cor do cartão pelo mês (meses seguidos com cores diferentes) */
export function corDoMes(data: string): string {
  const [a, m] = data.split("-").map(Number);
  return CORES[(a * 12 + m) % CORES.length];
}

/** Cartões do quadro: as `quantas` mais recentes e os fixos */
export function itensDoQuadro(quantas = 10): { cor: string; text: string; img: string }[] {
  return [
    ...ordenadas().slice(0, quantas).map((n) => ({ cor: corDoMes(n.data), img: "/gapmn.png", text: `${rotuloMes(n.data)} — ${n.texto}` })),
    ...FIXOS,
  ];
}

/** Lista inteira por mês, para o "ver todas" */
export function porMes(lista: Novidade[] = NOVIDADES): { mes: string; cor: string; itens: Novidade[] }[] {
  const out: { mes: string; cor: string; itens: Novidade[] }[] = [];
  for (const n of ordenadas(lista)) {
    const mes = rotuloMes(n.data);
    const g = out[out.length - 1];
    if (g && g.mes === mes) g.itens.push(n);
    else out.push({ mes, cor: corDoMes(n.data), itens: [n] });
  }
  return out;
}
