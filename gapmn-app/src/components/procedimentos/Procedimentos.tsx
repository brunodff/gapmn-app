import { useEffect, useMemo, useState } from "react";
import FormEsquema from "./FormEsquema";
import { VideoModal } from "../TutorialAjuda";
import FiltroUg from "../contratos/FiltroUg";
import { daUg, opcoesUg } from "../../lib/contratos/filtroUg";
import { useFiltroUg } from "../../lib/contratos/useFiltroUg";
import { ESQUEMAS, NOME_ABA, gravar as gravarCaminho, ler, type Dados } from "../../lib/procedimentos/esquemas";
import { apagarProcedimento, carregarProcedimento, contratosDaAba, iniciarProcedimento, procedimentos, salvarProcedimento,
  type ContratoDaAba, type LinhaProcedimento, type RegistroProcedimento } from "../../lib/procedimentos/dados";
import { kitProcedimentos, type Conferencia } from "../../lib/procedimentos/kitProcedimentos";
import type { Aba } from "../../lib/procedimentos/procedimentos.worker";
import { acoes, ehScon, SISTEMAS, SITUACOES, sistemasCompletos, type EstadoProcedimento, type Situacao } from "../../lib/procedimentos/fluxo";

// Contratos › Encerramento, Rescisão e Conta Vinculada (pacote da SCON de 10/12/2026, rev3). Mesmo padrão dos Termos
// Aditivos: filtro por UG, lista de contratos, "Em andamento", formulário com uma pergunta por condição e os documentos
// gerados no navegador pelo kit Python da SCON (sem IA). Os rascunhos ficam em contratos_procedimentos.

const botao = "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primario = "rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50";
const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const baixar = (b: Blob, nome: string) => { const u = URL.createObjectURL(b); const l = document.createElement("a"); l.href = u; l.download = nome; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
/** rótulo e cor da situação (rev4: enviado à SCON, devolvido, conferido) */
const ROTULO_SITUACAO: Record<string, [string, string]> = Object.fromEntries(Object.entries(SITUACOES).map(([k, v]) => [k, [v.rotulo, v.cor]]));

const DESCRICAO: Record<Aba, string> = {
  encerramento: "Contratos que terminaram a vigência ou concluíram o objeto: Lista de Verificação, Demonstrativo Financeiro, Termo de Encerramento, liberação ou retenção da garantia e da conta vinculada e o Relatório Final do Contratos.gov.br.",
  rescisao: "Extinção antecipada do contrato vigente: unilateral (art. 137 / art. 78), amigável ou por falta de crédito / perda de vantajosidade (art. 106, III), com a Lista, o balanço, as notificações, o termo (MINUTA até a CJU) e a garantia.",
  conta_vinculada: "Quando a empresa não consegue pagar os empregados durante o contrato: movimentação direta ou reembolso pela conta vinculada (13º, férias, rescisão) e pagamento direto do salário em atraso, com a Lista e os documentos do fiscal, da SCON e do Setor Financeiro.",
};

export default function Procedimentos({ aba, procId, usuario, setor, onAbrir }: {
  aba: Aba; procId: string | null; usuario: string | null; setor: string | null; onAbrir: (id: string | null) => void;
}) {
  if (procId) return <Editor key={procId} aba={aba} id={procId} usuario={usuario} setor={setor} onVoltar={() => onAbrir(null)} />;
  return <Lista aba={aba} usuario={usuario} onAbrir={onAbrir} />;
}

// ── tela inicial ─────────────────────────────────────────────────────────────────────────────────────────────────
type Filtro = { id: string; nome: string; f: (c: ContratoDaAba) => boolean };
function filtrosDa(aba: Aba): Filtro[] {
  const aberto = (c: ContratoDaAba) => !!c.procedimento && c.procedimento.situacao !== "concluido";
  const vig = (c: ContratoDaAba) => c.dias == null || c.dias >= 0;
  if (aba === "encerramento") return [
    { id: "vencidos", nome: "Vencidos sem encerramento", f: (c) => c.dias != null && c.dias < 0 && c.procedimento?.situacao !== "concluido" },
    { id: "30", nome: "Vencem em 30 dias", f: (c) => c.dias != null && c.dias >= 0 && c.dias <= 30 },
    { id: "60", nome: "Vencem em 60 dias", f: (c) => c.dias != null && c.dias >= 0 && c.dias <= 60 },
    { id: "90", nome: "Vencem em 90 dias", f: (c) => c.dias != null && c.dias >= 0 && c.dias <= 90 },
    { id: "andamento", nome: "Em encerramento", f: aberto },
    { id: "encerrados", nome: "Encerrados", f: (c) => c.procedimento?.situacao === "concluido" },
  ];
  if (aba === "rescisao") return [
    { id: "ativos", nome: "Contratos ativos", f: vig },
    { id: "andamento", nome: "Rescisão em andamento", f: aberto },
  ];
  return [
    { id: "demo", nome: "Com dedicação exclusiva (vigentes)", f: (c) => c.demo && vig(c) },
    { id: "vigentes", nome: "Todos os vigentes", f: vig },
    { id: "andamento", nome: "Em andamento", f: aberto },
  ];
}

function Lista({ aba, usuario, onAbrir }: { aba: Aba; usuario: string | null; onAbrir: (id: string) => void }) {
  const [contratos, setContratos] = useState<ContratoDaAba[] | null>(null);
  const [lista, setLista] = useState<LinhaProcedimento[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [ug, setUg] = useFiltroUg();
  const filtros = useMemo(() => filtrosDa(aba), [aba]);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    Promise.all([contratosDaAba(aba), procedimentos(aba).catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : String(e)); return [] as LinhaProcedimento[]; })])
      .then(([c, p]) => { if (vivo) { setContratos(c); setLista(p); } })
      .catch((e) => { if (vivo) { setErro(e instanceof Error ? e.message : String(e)); setContratos((x) => x ?? []); } });
    return () => { vivo = false; };
  }, [aba, recarga]);

  const porNumero = useMemo(() => new Map((contratos ?? []).map((c) => [c.numero_contrato, c])), [contratos]);
  const opUg = useMemo(() => opcoesUg((contratos ?? []).map((c) => c.ug)), [contratos]);
  const daUgSel = useMemo(() => (contratos ?? []).filter((c) => daUg(c.ug, ug)), [contratos, ug]);
  const contagem = useMemo(() => new Map(filtros.map((f) => [f.id, daUgSel.filter(f.f).length])), [filtros, daUgSel]);
  const ativo = filtro ?? filtros.find((f) => contagem.get(f.id))?.id ?? filtros[0].id;
  const achados = useMemo(() => {
    const q = sem(busca.trim());
    const f = filtros.find((x) => x.id === ativo)!;
    return daUgSel.filter((c) => f.f(c) && (q.length < 2 || sem(`${c.contrato} ${c.numero_contrato} ${c.empresa} ${c.objeto} ${c.ug}`).includes(q)))
      .sort((x, y) => (x.vigencia_fim ?? "9999").localeCompare(y.vigencia_fim ?? "9999"));
  }, [busca, daUgSel, filtros, ativo]);
  const listaUg = lista.filter((l) => daUg(porNumero.get(l.numero_contrato)?.ug ?? l.ugr, ug));

  async function iniciar(c: ContratoDaAba) {
    setOcupado(c.numero_contrato);
    try { onAbrir((await iniciarProcedimento(aba, c.numero_contrato, usuario)).id); }
    catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setOcupado(null); }
  }
  async function apagar(id: string) {
    setOcupado(id);
    try { await apagarProcedimento(id); setRecarga((n) => n + 1); }
    catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setOcupado(null); }
  }

  return (
    <div className="space-y-4" data-teste={`procedimentos-${aba}`}>
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-bold text-slate-800">{NOME_ABA[aba]}</h2>
          <FiltroUg className="ml-auto" valor={ug} opcoes={opUg} total={contratos?.length ?? 0} onChange={setUg} />
        </div>
        <p className="text-xs text-slate-500">{DESCRICAO[aba]} Regras fixas da SCON, sem IA: os documentos são gerados no navegador.</p>
        {aba === "conta_vinculada" && <PrimeiraVezCv />}
      </div>
      {aba === "conta_vinculada" && (
        <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-teste="aviso-cv">
          <b>A conta vinculada só paga 13º, férias + 1/3, multa do FGTS e os encargos sobre essas verbas.</b> Salário do mês, benefícios e INSS/FGTS mensais em atraso: retenção da fatura e pagamento direto aos empregados.
        </div>
      )}
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</div>}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Contratos</h3>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {filtros.map((f) => (
            <button key={f.id} data-teste={`filtro-${f.id}`} onClick={() => setFiltro(f.id)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${ativo === f.id ? "border-sky-300 bg-sky-50 text-sky-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
              {f.nome} ({contagem.get(f.id) ?? 0})
            </button>
          ))}
        </div>
        <input className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-sky-300" placeholder="Procure: número, empresa, objeto ou UG…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {contratos === null && <p className="mt-2 text-xs text-slate-500">Carregando…</p>}
        {contratos && (
          <ul className="mt-2 divide-y divide-slate-100 text-xs" data-teste="lista-contratos">
            {achados.length === 0 && <li className="py-2 text-slate-500">Nenhum contrato neste filtro{ug ? ` da UG ${ug}` : ""}.</li>}
            {achados.slice(0, 80).map((c) => (
              <li key={c.numero_contrato} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <b className="text-slate-800">{c.contrato}</b> <span className="text-slate-500">· {c.ug || "—"} · vigência até {br(c.vigencia_fim)}
                    {c.dias != null && <span className={c.dias < 0 ? "font-semibold text-red-700" : c.dias <= 90 ? "font-semibold text-amber-700" : ""}> ({c.dias < 0 ? `vencido há ${-c.dias} d` : `vence em ${c.dias} d`})</span>}
                    {c.demo ? " · DEMO" : ""}</span>
                  <div className="truncate text-slate-600">{c.empresa}{c.objeto ? ` — ${c.objeto}` : ""}</div>
                </div>
                {c.procedimento && <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${ROTULO_SITUACAO[c.procedimento.situacao]?.[1]}`}>{ROTULO_SITUACAO[c.procedimento.situacao]?.[0]}</span>}
                {c.procedimento
                  ? <button className={botao} onClick={() => onAbrir(c.procedimento!.id)}>Abrir</button>
                  : <button className={botao} disabled={!!ocupado} onClick={() => void iniciar(c)}>{ocupado === c.numero_contrato ? "Abrindo…" : "Iniciar"}</button>}
              </li>
            ))}
            {achados.length > 80 && <li className="py-2 text-slate-500">Mostrando 80 de {achados.length}: refine a busca.</li>}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Em andamento <span className="font-normal text-slate-500">({listaUg.length})</span></h3>
        {!listaUg.length && <p className="text-xs text-slate-500">Nenhum procedimento iniciado{ug ? ` da UG ${ug}` : ""}.</p>}
        {!!listaUg.length && (
          <table className="w-full text-left text-xs" data-teste="em-andamento">
            <thead className="text-[10.5px] uppercase text-slate-500"><tr><th className="p-1.5">Contrato</th><th className="p-1.5">Situação</th><th className="p-1.5">Salvo por</th><th className="p-1.5" /></tr></thead>
            <tbody>
              {listaUg.map((l) => {
                const c = porNumero.get(l.numero_contrato);
                return (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="p-1.5"><div className="font-semibold text-slate-800">{c?.contrato ?? l.numero_contrato}</div><div className="max-w-[360px] truncate text-slate-500">{c?.empresa}</div></td>
                    <td className="p-1.5"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ROTULO_SITUACAO[l.situacao]?.[1]}`}>{ROTULO_SITUACAO[l.situacao]?.[0]}</span></td>
                    <td className="p-1.5 text-slate-600"><b>{l.atualizado_nome ?? "—"}</b> em {quando(l.atualizado_em)}</td>
                    <td className="p-1.5 text-right whitespace-nowrap">
                      <button className={botao} onClick={() => onAbrir(l.id)}>Abrir</button>
                      <button className="ml-2 text-[11px] text-red-600 underline disabled:opacity-50" disabled={!!ocupado} onBlur={() => setConfirmar(null)}
                        onClick={() => (confirmar === l.id ? void apagar(l.id) : setConfirmar(l.id))}>{ocupado === l.id ? "apagando…" : confirmar === l.id ? "clique de novo para apagar" : "apagar"}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

/** "Primeira vez aqui?" da Conta Vinculada: vídeo (sem narração, 4:55) e Guia do Fiscal */
function PrimeiraVezCv() {
  const [video, setVideo] = useState(false);
  const V = "2026-12-10";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2.5 text-sm" data-teste="tutorial-conta-vinculada">
      <span className="mr-1 text-xs text-slate-500">Primeira vez aqui?</span>
      <button type="button" onClick={() => setVideo(true)} className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-sky-500">▶ Assistir ao vídeo (5 min)</button>
      <a href={`/tutoriais/guia-fiscal-conta-vinculada.pdf?v=${V}`} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-lg border border-sky-500 px-3.5 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50">📄 Guia da Conta Vinculada (PDF)</a>
      <a href={`/tutoriais/guia-fiscal-conta-vinculada.pdf?v=${V}`} download="Guia do Fiscal - Conta Vinculada (gapmn.app).pdf" className="text-[13px] text-sky-700 underline">⬇ baixar o guia</a>
      {video && <VideoModal tutorial={{ rotulo: "Conta Vinculada – como funciona e qual é o procedimento correto", video: "/tutoriais/conta-vinculada.mp4", capa: "/tutoriais/capa-conta-vinculada.jpg" }} aoFechar={() => setVideo(false)} />}
    </div>
  );
}

// ── formulário do procedimento ───────────────────────────────────────────────────────────────────────────────────
function Editor({ aba, id, usuario, setor, onVoltar }: { aba: Aba; id: string; usuario: string | null; setor: string | null; onVoltar: () => void }) {
  const [reg, setReg] = useState<RegistroProcedimento | null>(null);
  const [dados, setDados] = useState<Dados | null>(null);
  const [sujo, setSujo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; txt: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [pedindo, setPedindo] = useState<null | "envio" | "devolucao">(null);
  const [texto, setTexto] = useState("");
  const scon = ehScon(setor);

  useEffect(() => {
    let vivo = true;
    carregarProcedimento(id).then((r) => { if (vivo) { setReg(r); setDados(r.dados); } }).catch((e) => vivo && setErro(e instanceof Error ? e.message : String(e)));
    return () => { vivo = false; };
  }, [id]);

  if (erro) return <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro} <button className="ml-2 underline" onClick={onVoltar}>voltar</button></div>;
  if (!reg || !dados) return <p className="text-sm text-slate-500">Abrindo…</p>;

  async function salvar(situacao?: Situacao, estado?: EstadoProcedimento, dadosNovos?: Dados) {
    if (!reg || !dados) return null;
    setOcupado(true); setMsg(null);
    try {
      const r = await salvarProcedimento(reg, dadosNovos ?? dados, estado ?? reg.estado, usuario, situacao);
      setReg(r); setDados(r.dados); setSujo(false);
      setMsg({ ok: true, txt: "Salvo." });
      return r;
    } catch (e) { setMsg({ ok: false, txt: e instanceof Error ? e.message : String(e) }); return null; } finally { setOcupado(false); }
  }
  async function conferir() {
    setOcupado(true); setMsg({ ok: true, txt: "Conferindo com o kit da SCON (na primeira vez o navegador baixa o Python, cerca de 15 MB)…" });
    try {
      const r = await kitProcedimentos.conferir(aba, dados, (t) => setMsg({ ok: true, txt: t }));
      setConf(r);
      setMsg(r.ok ? { ok: true, txt: `Lista com ${r.itens.length} itens e ${r.alertas.length} alerta(s).` } : { ok: false, txt: `O kit não conferiu: ${r.erro}` });
      if (r.ok) setTimeout(() => document.getElementById("conferencia")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) { setMsg({ ok: false, txt: e instanceof Error ? e.message : String(e) }); } finally { setOcupado(false); }
  }
  async function gerar() {
    if (!reg || sujo) return;
    setOcupado(true); setMsg({ ok: true, txt: "Preparando o kit da SCON (na primeira vez o navegador baixa o Python, cerca de 15 MB)…" });
    try {
      const r = await kitProcedimentos.gerar(aba, reg.dados, (t) => setMsg({ ok: true, txt: t }));
      if (!r.ok || !r.zip) { setMsg({ ok: false, txt: `Os documentos não saíram: ${r.erro ?? "sem .zip"}` }); return; }
      const nome = `${NOME_ABA[aba]} CT ${String(ler(reg.dados, "contrato") ?? reg.numero_contrato).replace(/\//g, "-")}.zip`;
      baixar(r.zip, nome);
      const docs = r.arquivos.filter((a) => /\.docx$/.test(a)).length;
      // gerar de novo não desfaz o que a SCON marcou; depois de devolvido, volta a "documentos gerados"
      await salvar(["rascunho", "devolvido"].includes(reg.situacao) ? "gerado" : reg.situacao, { ...reg.estado, gerado_em: new Date().toISOString(), arquivos: r.arquivos.map((a) => a.split("/").pop() ?? a),
        zip_de: { versao: reg.versao, salvo_em: reg.atualizado_em, salvo_por: reg.atualizado_nome } });
      setMsg({ ok: true, txt: `${docs} documento(s) no .zip (${nome}), baixado.` });
    } catch (e) { setMsg({ ok: false, txt: e instanceof Error ? e.message : String(e) }); } finally { setOcupado(false); }
  }

  /** marca do fluxo: quem e quando */
  const marca = () => ({ em: new Date().toISOString(), por: usuario });
  async function enviar() {
    if (!reg || !texto.trim()) return;
    const r = await salvar("enviado_scon", { ...reg.estado, envio: { subprocesso: texto.trim(), ...marca() }, devolucao: undefined });
    if (r) { setPedindo(null); setTexto(""); setMsg({ ok: true, txt: `Enviado à SCON (subprocesso ${r.estado.envio?.subprocesso}).` }); }
  }
  async function devolver() {
    if (!reg || !texto.trim()) return;
    const r = await salvar("devolvido", { ...reg.estado, devolucao: { motivo: texto.trim(), ...marca() } });
    if (r) { setPedindo(null); setTexto(""); setMsg({ ok: true, txt: "Devolvido ao fiscal, com o motivo." }); }
  }
  async function marcarSistema(chave: string, feito: boolean) {
    if (!reg) return;
    const s = { ...(reg.estado.sistemas ?? {}) };
    if (feito) s[chave] = marca(); else delete s[chave];
    await salvar(undefined, { ...reg.estado, sistemas: s });
  }
  async function aprovadoCju() {
    if (!reg || !dados) return;
    const r = await salvar(undefined, { ...reg.estado, cju: marca() }, gravarCaminho(dados, "rescisao.minuta", false));
    if (r) setMsg({ ok: true, txt: "Aprovado pela CJU: o Termo de Rescisão sai sem MINUTA na próxima geração." });
  }

  const titulo = String(ler(dados, "contrato") || reg.numero_contrato);
  const pode = acoes(reg.situacao, scon);
  const temSistemas = SISTEMAS[aba].length > 0;
  const podeConcluir = pode.concluir && (!temSistemas || (reg.situacao === "conferido" && sistemasCompletos(aba, reg.estado)));
  const minuta = ler(dados, "rescisao.minuta") !== false;
  const rot = ROTULO_SITUACAO[reg.situacao];
  return (
    <div className="space-y-3 pb-24" data-teste={`editor-${aba}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button className={botao} onClick={onVoltar}>← {NOME_ABA[aba]}</button>
        <h2 className="text-base font-bold text-slate-800">{NOME_ABA[aba]} — Contrato {titulo}</h2>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${rot?.[1]}`}>{rot?.[0]}</span>
        <span className="text-[11px] text-slate-500">Salvo por <b>{reg.atualizado_nome ?? "—"}</b> em {quando(reg.atualizado_em)}</span>
        {sujo && <span className="text-[11px] font-semibold text-amber-600">alterações não salvas</span>}
      </div>
      {msg && <div className={`rounded-lg border px-3 py-2 text-xs ${msg.ok ? "border-sky-200 bg-sky-50 text-sky-700" : "border-red-200 bg-red-50 text-red-700"}`} data-teste="mensagem">{msg.txt}</div>}

      <Fluxo reg={reg} aba={aba} />
      <FormEsquema secoes={ESQUEMAS[aba]} dados={dados} scon={scon} onChange={(d) => { setDados(d); setSujo(true); }} />

      {(pode.sistemas || (scon && reg.situacao === "concluido")) && temSistemas && (
        <section className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 shadow-sm" data-teste="sistemas">
          <h3 className="mb-1 text-sm font-semibold text-slate-800">Sistemas – Seção de Contratos</h3>
          <p className="mb-2 text-[11px] text-slate-500">Com tudo conferido e assinado. "Concluir" só habilita com todos marcados.</p>
          <ul className="space-y-1 text-xs">
            {SISTEMAS[aba].map(([k, nome]) => {
              const m = reg.estado.sistemas?.[k];
              return (
                <li key={k}><label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" disabled={ocupado || sujo || reg.situacao === "concluido"} checked={!!m} onChange={(e) => void marcarSistema(k, e.target.checked)} />
                  <span className="text-slate-700">{nome}{m && <span className="ml-1 text-[10.5px] text-slate-400">({m.por ?? "—"}, {quando(m.em)})</span>}</span>
                </label></li>
              );
            })}
          </ul>
        </section>
      )}

      {conf?.ok && (
        <section id="conferencia" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-teste="conferencia">
          <h3 className="mb-2 text-sm font-semibold text-slate-800">Lista de Verificação e alertas <span className="font-normal text-slate-500">(conferido com o kit; salve e confira de novo depois de mudar)</span></h3>
          {!!conf.alertas.length && (
            <ul className="mb-3 space-y-1 text-xs" data-teste="alertas">
              {conf.alertas.map((a, i) => (
                <li key={i} className={`rounded-md border px-2 py-1 ${a.cor === "vermelho" ? "border-red-200 bg-red-50 text-red-700" : a.cor === "amarelo" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-200 bg-sky-50 text-sky-800"}`}>
                  {a.cor === "vermelho" ? "🔴" : a.cor === "amarelo" ? "🟡" : "🔵"} {a.texto}
                </li>
              ))}
            </ul>
          )}
          <ol className="space-y-1 text-xs" data-teste="lista-verificacao">
            {conf.itens.map((it) => (
              <li key={`${it.n}-${it.chave}`} className="flex gap-2 rounded-md border border-slate-100 px-2 py-1">
                <span className="w-6 shrink-0 text-right font-semibold text-slate-500">{String(it.n).padStart(2, "0")}</span>
                <span className="flex-1 text-slate-700">{it.texto}{it.fundamento && <span className="block text-[10.5px] text-slate-400">{it.fundamento}</span>}</span>
                {it.responsavel && <span className="shrink-0 rounded bg-slate-100 px-1.5 text-[10.5px] text-slate-600">{it.responsavel}</span>}
                {it.gerado && <span className="shrink-0 rounded bg-emerald-50 px-1.5 text-[10.5px] font-semibold text-emerald-700" title={it.arquivo ?? ""}>✔ gerado</span>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="sticky bottom-0 z-30 -mx-1 flex flex-wrap items-center justify-end gap-2 rounded-lg border-t border-slate-200 px-4 py-2 pr-20" style={{ background: "var(--gm-pop, #fff)" }}>
        {sujo && <span className="mr-auto text-xs font-medium text-amber-600">Salve antes de gerar – os documentos saem exatamente com o que está salvo.</span>}
        {!sujo && reg.estado.gerado_em && <span className="text-[11px] text-slate-500">último .zip em {quando(reg.estado.gerado_em)}</span>}
        <button className={sujo ? "rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50" : botao} disabled={ocupado || !sujo} onClick={() => void salvar()}>{sujo ? "💾 Salvar" : "Salvo"}</button>
        <button className={botao} disabled={ocupado} onClick={() => void conferir()} data-teste="btn-conferir">🔎 Conferir Lista e alertas</button>
        {pedindo && (
          <span className="flex items-center gap-1.5" data-teste={`pedido-${pedindo}`}>
            <input autoFocus className="w-56 rounded-lg border border-slate-300 px-2 py-1.5 text-xs" value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder={pedindo === "envio" ? "Nº do subprocesso (obrigatório)" : "Motivo da devolução (obrigatório)"}
              onKeyDown={(e) => { if (e.key === "Enter") void (pedindo === "envio" ? enviar() : devolver()); if (e.key === "Escape") setPedindo(null); }} />
            <button className={botao} disabled={ocupado || !texto.trim()} onClick={() => void (pedindo === "envio" ? enviar() : devolver())}>OK</button>
            <button className="text-[11px] text-slate-500 underline" onClick={() => { setPedindo(null); setTexto(""); }}>cancelar</button>
          </span>
        )}
        {!pedindo && pode.enviar && <button className={botao} disabled={ocupado || sujo} onClick={() => { setPedindo("envio"); setTexto(reg.estado.envio?.subprocesso ?? ""); }} data-teste="btn-enviar">📨 Enviei o subprocesso à SCON</button>}
        {!pedindo && pode.devolver && <button className={botao} disabled={ocupado || sujo} onClick={() => { setPedindo("devolucao"); setTexto(""); }} data-teste="btn-devolver">↩ Devolver ao fiscal</button>}
        {!pedindo && pode.conferir && <button className={botao} disabled={ocupado || sujo} onClick={() => void salvar("conferido", { ...reg.estado, conferido: marca(), devolucao: undefined })} data-teste="btn-conferido">✓ Conferido</button>}
        {!pedindo && scon && aba === "rescisao" && minuta && <button className={botao} disabled={ocupado || sujo} onClick={() => void aprovadoCju()} data-teste="btn-cju">⚖ Aprovado pela CJU</button>}
        {!pedindo && pode.concluir && <button className={botao} disabled={ocupado || sujo || !podeConcluir} onClick={() => void salvar("concluido")} data-teste="btn-concluir"
          title={podeConcluir ? "Contrato encerrado/rescindido no Contratos.gov.br e no SILOMS" : "Primeiro \"Conferido\" e todos os sistemas marcados"}>✓ Concluir</button>}
        <button className={primario} disabled={ocupado || sujo} onClick={() => void gerar()} data-teste="btn-gerar">{ocupado ? "Aguarde…" : "Gerar os documentos (.zip)"}</button>
      </div>
    </div>
  );
}

/** Onde o procedimento está no fluxo fiscal → SCON (rev4): envio, devolução (com o motivo), conferência e CJU */
function Fluxo({ reg, aba }: { reg: RegistroProcedimento; aba: Aba }) {
  const e = reg.estado;
  if (!e.envio && !e.devolucao && !e.conferido && !e.cju && !e.gerado_em) {
    return <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px] text-slate-600" data-teste="fluxo">
      Fluxo: o fiscal preenche, confere a Lista e gera os documentos{aba === "conta_vinculada" ? "" : aba === "encerramento" ? " (inclusive o Termo de Encerramento)" : " (inclusive a minuta do Termo de Rescisão)"}; monta o subprocesso e marca "Enviei o subprocesso à SCON". A SCON confere{aba === "rescisao" ? ", leva a minuta à CJU" : ""} e, com tudo assinado, faz os sistemas e conclui.
    </p>;
  }
  const d = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  return (
    <ul className="space-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11.5px] text-slate-700" data-teste="fluxo">
      {e.gerado_em && <li>📄 Documentos gerados em {d(e.gerado_em)}</li>}
      {e.envio && <li>📨 Enviado à SCON: subprocesso <b>{e.envio.subprocesso}</b> ({e.envio.por ?? "—"}, {d(e.envio.em)})</li>}
      {e.devolucao && reg.situacao === "devolvido" && <li className="rounded-md bg-red-50 px-2 py-1 text-red-700">↩ Devolvido pela SCON ({e.devolucao.por ?? "—"}, {d(e.devolucao.em)}): <b>{e.devolucao.motivo}</b></li>}
      {e.conferido && <li>✓ Conferido pela SCON ({e.conferido.por ?? "—"}, {d(e.conferido.em)})</li>}
      {e.cju && <li>⚖ Aprovado pela CJU – termo sem MINUTA ({e.cju.por ?? "—"}, {d(e.cju.em)})</li>}
    </ul>
  );
}
