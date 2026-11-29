import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Campo, Secao } from "../reajustes/campos";
import UnidadesApoiadas from "../reajustes/UnidadesApoiadas";
import Conferencia from "./Conferencia";
import { acharUnidade, type UnidadeApoiada } from "../../lib/apostilamento/unidades";
import { carregarUnidades } from "../../lib/apostilamento/unidadesBanco";
import { lerDocumento } from "../../lib/contratos/gerar/extrair";
import { kitContrato, type Checagem } from "../../lib/contratos/gerar/kitContrato";
import {
  DOCUMENTOS, aplicarFormulario, camposAmarelosUnidade, errosFormulario, formularioParaIA, formularioVazio, juntarContrato, lerItens,
  mascaraCnpj, mascaraPag, nomeArquivo, ordenarUnidades, pendenciasAmarelas, unidadeParaKit,
  type Contrato, type DocChave, type FormularioContrato,
} from "../../lib/contratos/gerar/montar";
import { ErroMotor, aguardarLeitura, cancelarLeitura, conferirResposta, iniciarLeitura } from "../../lib/contratos/gerar/motor";
import {
  apagarRascunho, baixarDocx, carregarRascunho, enviarDocx, listarRascunhos, salvarRascunho, type LinhaRascunho, type Situacao,
} from "../../lib/contratos/gerar/rascunhos";

// Contratos › Gerar Contrato (pedido do Chefe da SCON, 27/11/2026, pacote rev3): a SCON monta o Termo de Contrato
// inicial de uma empresa vencedora a partir do TR, da minuta, da homologação e da proposta (e, se houver, da nota de
// empenho). O texto dos documentos é lido aqui; a IA (função gerar-contrato) escolhe as opções da minuta e cita os
// itens do TR; o validador e o gerador do kit da SCON rodam no navegador. Preâmbulo, título e assinaturas vêm sempre
// do cadastro único de unidades apoiadas (o mesmo de Reajustes e Termos Aditivos), nunca dos documentos.

type Etapa = "lista" | "formulario" | "lendo" | "conferencia" | "resultado";
interface Trabalho {
  id: string | null; lote: string | null; tentativa: number; situacao: Situacao;
  textos: Partial<Record<DocChave, string>>; contrato: Contrato | null; respostaBruta: string | null; docxPath: string | null;
}
const NOVO: Trabalho = { id: null, lote: null, tentativa: 1, situacao: "lendo", textos: {}, contrato: null, respostaBruta: null, docxPath: null };
const botao = "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primario = "rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50";
const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nome; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function GerarContrato({ usuario }: { usuario: string | null }) {
  const [etapa, setEtapa] = useState<Etapa>("lista");
  const [unidades, setUnidades] = useState<UnidadeApoiada[]>([]);
  const [tabelaUnidades, setTabelaUnidades] = useState(true);
  const [form, setForm] = useState<FormularioContrato>(formularioVazio());
  const [arquivos, setArquivos] = useState<Partial<Record<DocChave, File>>>({});
  const [trab, setTrab] = useState<Trabalho>(NOVO);
  const [checagem, setChecagem] = useState<Checagem | null>(null);
  const [checando, setChecando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [configurar, setConfigurar] = useState(false);
  const [docx, setDocx] = useState<{ blob: Blob; nome: string } | null>(null);
  const parar = useRef<AbortController | null>(null);

  const recarregarUnidades = useCallback(async () => {
    const u = await carregarUnidades();
    setUnidades(ordenarUnidades(u.unidades)); setTabelaUnidades(u.tabela);
  }, []);
  useEffect(() => { void recarregarUnidades().catch((e) => setErro(msgErro(e))); }, [recarregarUnidades]);
  useEffect(() => () => parar.current?.abort(), []);

  const unidade = useMemo(() => acharUnidade(unidades, form.unidade_sigla), [unidades, form.unidade_sigla]);

  // o validador roda a cada mudança da conferência (meio segundo depois da última tecla)
  const contrato = trab.contrato;
  useEffect(() => {
    if (!contrato || (etapa !== "conferencia" && etapa !== "resultado")) return;
    let vivo = true;
    setChecando(true);
    const t = setTimeout(() => {
      kitContrato.validar(contrato, (et) => vivo && setProgresso(et))
        .then((r) => { if (vivo) { setChecagem(r); setProgresso(null); } })
        .catch((e) => { if (vivo) setErro(`Validador da SCON: ${msgErro(e)}`); })
        .finally(() => { if (vivo) setChecando(false); });
    }, 500);
    return () => { vivo = false; clearTimeout(t); };
  }, [contrato, etapa]);

  /** Formulário mudado na conferência (nº, unidade, empresa, CNPJ, PAG desmembrado): vale no contrato na hora */
  function mudarForm(f: FormularioContrato) {
    setForm(f);
    const u = acharUnidade(unidades, f.unidade_sigla);
    if (trab.contrato && u) setTrab((t) => (t.contrato ? { ...t, contrato: aplicarFormulario(t.contrato, f, u) } : t));
  }

  const guardar = (parcial: Partial<Trabalho> & { situacao: Situacao }, extra: { resultado?: unknown } = {}) => guardarCom(trab, parcial, extra);

  /** Espera o lote da IA, refaz 1 vez se a resposta não for JSON, junta com o formulário e o cadastro */
  async function acompanhar(t: Trabalho, f: FormularioContrato, u: UnidadeApoiada) {
    parar.current?.abort();
    const ctl = new AbortController();
    parar.current = ctl;
    setEtapa("lendo"); setErro(null);
    let atual = t;
    try {
      for (;;) {
        const pronto = await aguardarLeitura(atual.lote!, (s) => setProgresso(`A IA está montando o contrato${atual.tentativa > 1 ? " (2ª tentativa)" : ""}… ${Math.floor(s / 60)} min ${s % 60} s`), ctl.signal);
        const r = conferirResposta(pronto);
        if ("json" in r) {
          const c = juntarContrato(r.json, f, u);
          atual = await guardarCom(atual, { situacao: "lido", contrato: c, respostaBruta: null, lote: null });
          setProgresso(null); setChecagem(null); setEtapa("conferencia");
          return;
        }
        if (r.recusou || atual.tentativa >= 2) throw new ErroMotor(r.recusou ? r.motivo : `A IA não devolveu um contrato válido nem na 2ª tentativa (${r.motivo}). A resposta ficou guardada no rascunho para análise.`, pronto.texto);
        setProgresso("A resposta não veio no formato certo: pedindo de novo à IA…");
        const lote = await iniciarLeitura(pedidoDe(f, u, atual.textos), { erro: r.motivo, resposta: pronto.stop_reason === "max_tokens" ? "" : pronto.texto });
        atual = await guardarCom(atual, { situacao: "lendo", lote, tentativa: 2, respostaBruta: pronto.texto });
      }
    } catch (e) {
      if (ctl.signal.aborted) return;
      const bruta = e instanceof ErroMotor ? e.respostaBruta : null;
      setErro(msgErro(e)); setProgresso(null);
      await guardarCom(atual, { situacao: "erro", lote: null, respostaBruta: bruta ?? atual.respostaBruta }, { resultado: { erros: [], alertas: [], erro_leitura: msgErro(e) } }).catch(() => undefined);
      setEtapa("formulario");
    }
  }
  // grava a partir do trabalho em andamento (o estado do React ainda não mudou dentro do laço)
  async function guardarCom(t: Trabalho, parcial: Partial<Trabalho> & { situacao: Situacao }, extra: { resultado?: unknown } = {}) {
    const n = { ...t, ...parcial };
    const id = await salvarRascunho({
      id: n.id ?? undefined, formulario: form, textos: n.textos, contrato: n.contrato, situacao: n.situacao, lote: n.lote, tentativa: n.tentativa,
      resposta_bruta: n.respostaBruta, docx_path: n.docxPath, ...(extra.resultado !== undefined ? { resultado: extra.resultado as never } : {}),
    }, usuario);
    const novo = { ...n, id };
    setTrab(novo);
    return novo;
  }

  const pedidoDe = (f: FormularioContrato, u: UnidadeApoiada, textos: Partial<Record<DocChave, string>>) =>
    ({ formulario: formularioParaIA(f), unidade: unidadeParaKit(u) as unknown as Record<string, unknown>, textos });

  /** "Ler documentos e conferir": extrai o texto, guarda o rascunho (só SCON grava) e manda o pedido à IA */
  async function ler(reaproveitarTextos = false) {
    setErro(null);
    const faltam = errosFormulario(form, reaproveitarTextos ? { tr: 1, minuta: 1, homologacao: 1, proposta: 1 } : arquivos);
    if (faltam.length) { setErro(faltam.join(" ")); return; }
    const u = unidade;
    if (!u) { setErro("Escolha a unidade que assina."); return; }
    try {
      let textos = trab.textos;
      if (!reaproveitarTextos) {
        textos = {};
        for (const d of DOCUMENTOS) {
          const arq = arquivos[d.chave];
          if (!arq) continue;
          setProgresso(`Lendo o texto: ${d.rotulo}…`);
          textos[d.chave] = (await lerDocumento(arq)).texto;
        }
      }
      setProgresso("Guardando o rascunho…");
      const base: Trabalho = { ...trab, textos, contrato: null, tentativa: 1, lote: null, docxPath: null, respostaBruta: null, situacao: "lendo" };
      const guardado = await guardarCom(base, { situacao: "lendo" });
      setProgresso("Enviando à IA…");
      const lote = await iniciarLeitura(pedidoDe(form, u, textos));
      const comLote = await guardarCom(guardado, { situacao: "lendo", lote });
      void kitContrato.iniciar().catch(() => undefined); // o Python do navegador carrega enquanto a IA lê
      await acompanhar(comLote, form, u);
    } catch (e) {
      setProgresso(null); setErro(msgErro(e)); setEtapa("formulario");
    }
  }

  async function gerar() {
    if (!trab.contrato) return;
    setErro(null); setProgresso("Conferindo e gerando o .docx…");
    try {
      // grava antes (só SCON grava: a regra vale no banco), depois gera e guarda o arquivo
      const t = await guardar({ situacao: "lido" });
      const r = await kitContrato.gerar(t.contrato!, (et) => setProgresso(et));
      setChecagem({ erros: r.erros, alertas: r.alertas });
      if (!r.ok || !r.docx) { setProgresso(null); setErro("O validador encontrou erros (em vermelho): corrija antes de gerar."); return; }
      const nome = nomeArquivo(t.contrato!.numero, form.empresa);
      baixar(r.docx, nome);
      setDocx({ blob: r.docx, nome });
      let caminho: string | null = null;
      try { caminho = await enviarDocx(t.id!, nome, r.docx); } catch (e) { setErro(`O .docx foi baixado, mas não ficou guardado no rascunho: ${msgErro(e)}`); }
      await guardarCom(t, { situacao: "gerado", docxPath: caminho ?? t.docxPath }, { resultado: { erros: r.erros, alertas: r.alertas } });
      setProgresso(null); setEtapa("resultado");
    } catch (e) {
      setProgresso(null); setErro(msgErro(e));
    }
  }

  async function abrir(id: string) {
    setErro(null); setProgresso("Abrindo o rascunho…");
    try {
      const r = await carregarRascunho(id);
      const f = { ...formularioVazio(), ...r.formulario };
      setForm(f); setArquivos({}); setDocx(null); setChecagem(r.resultado ? { erros: r.resultado.erros ?? [], alertas: r.resultado.alertas ?? [] } : null);
      const t: Trabalho = { id: r.id, lote: r.lote, tentativa: r.tentativa ?? 1, situacao: r.situacao, textos: r.textos ?? {}, contrato: r.contrato, respostaBruta: r.resposta_bruta, docxPath: r.docx_path };
      setTrab(t); setProgresso(null);
      const u = acharUnidade(unidades, f.unidade_sigla);
      if (r.situacao === "lendo" && r.lote && u) { await acompanhar(t, f, u); return; }
      if (r.contrato) {
        if (u) setTrab({ ...t, contrato: aplicarFormulario(r.contrato, f, u) });
        void kitContrato.iniciar().catch(() => undefined);
        setEtapa("conferencia");
        return;
      }
      if (r.resultado?.erro_leitura) setErro(`Última leitura: ${r.resultado.erro_leitura}`);
      setEtapa("formulario");
    } catch (e) { setProgresso(null); setErro(msgErro(e)); }
  }

  function novo() {
    parar.current?.abort();
    setForm(formularioVazio()); setArquivos({}); setTrab(NOVO); setChecagem(null); setDocx(null); setErro(null); setProgresso(null);
    setEtapa("formulario");
    void kitContrato.iniciar().catch(() => undefined);
  }

  async function cancelar() {
    parar.current?.abort();
    if (trab.lote) await cancelarLeitura(trab.lote);
    await guardarCom(trab, { situacao: "erro", lote: null }, { resultado: { erros: [], alertas: [], erro_leitura: "leitura cancelada" } }).catch(() => undefined);
    setProgresso(null); setEtapa("formulario");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-800">Gerar Contrato</h2>
          <p className="max-w-3xl text-xs text-slate-500">Termo de Contrato inicial de uma empresa vencedora a partir do TR, da minuta, da homologação e da proposta (e, se houver, da nota de empenho). Sai um .docx no padrão da SCON, com o que falta destacado em amarelo. Preâmbulo e assinaturas vêm do cadastro de unidades apoiadas.</p>
        </div>
        {etapa !== "lista" && <button className={botao} onClick={() => { parar.current?.abort(); setEtapa("lista"); setErro(null); setProgresso(null); }}>← Rascunhos</button>}
      </div>
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</div>}
      {progresso && etapa !== "lendo" && <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-700">{progresso}</div>}

      {configurar && (
        <Secao titulo="Unidades apoiadas (o mesmo cadastro de Reajustes e Termos Aditivos)" direita={<button className={botao} onClick={() => setConfigurar(false)}>Fechar</button>}>
          <UnidadesApoiadas unidades={unidades} tabela={tabelaUnidades} nomeUsuario={usuario ?? ""} aoMudar={() => void recarregarUnidades()} />
        </Secao>
      )}

      {etapa === "lista" && <Lista onNovo={novo} onAbrir={(id) => void abrir(id)} />}

      {etapa === "formulario" && (
        <Formulario form={form} setForm={setForm} unidades={unidades} unidade={unidade} arquivos={arquivos} setArquivos={setArquivos}
          temTextos={Object.keys(trab.textos).length >= 4} onConfigurar={() => setConfigurar(true)} onLer={(reap) => void ler(reap)} ocupado={!!progresso}
          onConferir={trab.contrato && unidade ? () => { setTrab((t) => (t.contrato ? { ...t, contrato: aplicarFormulario(t.contrato, form, unidade) } : t)); setErro(null); setEtapa("conferencia"); } : undefined} />
      )}

      {etapa === "lendo" && (
        <Secao titulo="Lendo os documentos">
          <p className="text-sm text-slate-700">{progresso ?? "Enviando à IA…"}</p>
          <p className="mt-1 text-xs text-slate-500">O pedido vai para a fila da API do Claude e costuma levar de 2 a 10 minutos. Pode sair desta tela: o rascunho fica salvo e, ao abri-lo de novo, a leitura continua de onde parou.</p>
          <div className="mt-3"><button className={botao} onClick={() => void cancelar()}>Cancelar a leitura</button></div>
        </Secao>
      )}

      {etapa === "conferencia" && trab.contrato && (
        <>
          <Conferencia contrato={trab.contrato} form={form} checagem={checagem} checando={checando}
            onContrato={(c) => setTrab((t) => ({ ...t, contrato: c }))} onForm={mudarForm} />
          <div className="flex flex-wrap items-center gap-3">
            <button className={primario} disabled={!!progresso || checando || !!checagem?.erros.length} onClick={() => void gerar()}>Confirmar e gerar .docx</button>
            <button className={botao} disabled={!!progresso} onClick={() => setEtapa("formulario")}>Voltar</button>
            <button className={botao} disabled={!!progresso} onClick={() => void guardar({ situacao: "lido" }).then(() => setErro(null)).catch((e) => setErro(msgErro(e)))}>Guardar rascunho</button>
            {!!checagem?.erros.length && <span className="text-xs text-red-600">Corrija os itens em vermelho para gerar.</span>}
          </div>
        </>
      )}

      {etapa === "resultado" && trab.contrato && (
        <Resultado contrato={trab.contrato} checagem={checagem} docx={docx} onDeNovo={() => setEtapa("conferencia")} onNovo={novo} />
      )}
    </div>
  );
}

function Lista({ onNovo, onAbrir }: { onNovo: () => void; onAbrir: (id: string) => void }) {
  const [linhas, setLinhas] = useState<LinhaRascunho[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  useEffect(() => {
    let vivo = true;
    listarRascunhos().then((l) => vivo && setLinhas(l)).catch((e) => { if (vivo) { setErro(msgErro(e)); setLinhas([]); } });
    return () => { vivo = false; };
  }, [recarga]);
  const rotulo: Record<Situacao, [string, string]> = {
    lendo: ["lendo (IA)", "bg-sky-100 text-sky-700"], lido: ["em conferência", "bg-amber-100 text-amber-800"],
    gerado: [".docx gerado", "bg-emerald-100 text-emerald-700"], erro: ["leitura com erro", "bg-red-100 text-red-700"],
  };
  return (
    <div className="space-y-4">
      <button className={primario} onClick={onNovo}>Gerar contrato</button>
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</div>}
      <Secao titulo="Rascunhos">
        {linhas === null && <p className="text-xs text-slate-500">Carregando…</p>}
        {linhas?.length === 0 && !erro && <p className="text-xs text-slate-500">Nenhum contrato gerado ainda.</p>}
        {!!linhas?.length && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="text-[10.5px] uppercase text-slate-500"><tr><th className="p-1.5">Contrato</th><th className="p-1.5">Empresa</th><th className="p-1.5">Unidade</th><th className="p-1.5">Situação</th><th className="p-1.5">Salvo por</th><th className="p-1.5" /></tr></thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="p-1.5 font-semibold text-slate-800">{l.numero?.replace(/\[\[|\]\]/g, "") || "sem nº"}</td>
                    <td className="p-1.5 text-slate-700">{l.empresa ?? "—"}</td>
                    <td className="p-1.5 text-slate-600">{l.unidade_sigla ?? "—"}</td>
                    <td className="p-1.5"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${rotulo[l.situacao]?.[1] ?? ""}`}>{rotulo[l.situacao]?.[0] ?? l.situacao}</span></td>
                    <td className="p-1.5 text-slate-600"><b>{l.atualizado_nome ?? "—"}</b> em {new Date(l.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="whitespace-nowrap p-1.5 text-right">
                      <button className={botao} onClick={() => onAbrir(l.id)}>Abrir</button>
                      {l.docx_path && <button className={`${botao} ml-1`} onClick={() => void baixarDocx(l.docx_path!).then((b) => baixar(b, l.docx_path!.split("/").pop()!)).catch((e) => setErro(msgErro(e)))}>.docx</button>}
                      <button className="ml-2 text-[11px] text-red-600 underline" onBlur={() => setConfirmar(null)}
                        onClick={() => (confirmar === l.id ? void apagarRascunho(l).then(() => setRecarga((n) => n + 1)).catch((e) => setErro(msgErro(e))) : setConfirmar(l.id))}>
                        {confirmar === l.id ? "clique de novo para apagar" : "apagar"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Secao>
    </div>
  );
}

function Formulario({ form, setForm, unidades, unidade, arquivos, setArquivos, temTextos, onConfigurar, onLer, ocupado, onConferir }: {
  form: FormularioContrato; setForm: (f: FormularioContrato) => void; unidades: UnidadeApoiada[]; unidade: UnidadeApoiada | null;
  arquivos: Partial<Record<DocChave, File>>; setArquivos: (a: Partial<Record<DocChave, File>>) => void; temTextos: boolean;
  onConfigurar: () => void; onLer: (reaproveitar: boolean) => void; ocupado: boolean; onConferir?: () => void;
}) {
  const set = <K extends keyof FormularioContrato>(k: K, v: FormularioContrato[K]) => setForm({ ...form, [k]: v });
  const amarelos = unidade ? camposAmarelosUnidade(unidade) : [];
  const itens = lerItens(form.itens_ganhos);
  return (
    <div className="space-y-4">
      <Secao titulo="1. Nº do contrato">
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-28"><Campo rotulo="Número*" valor={form.numero} onChange={(v) => set("numero", v)} placeholder="013" /></div>
          <span className="pb-2 text-slate-400">/</span>
          <div className="w-48"><Campo rotulo="Sufixo (da unidade)" valor={form.sufixo} onChange={(v) => set("sufixo", v.toUpperCase().replace(/\s+/g, ""))} placeholder="GAPMN-DACTAIV" /></div>
          <span className="pb-2 text-slate-400">/</span>
          <div className="w-20"><Campo rotulo="Ano" valor={form.ano} onChange={(v) => set("ano", v.replace(/\D/g, "").slice(0, 4))} /></div>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Sem número o .docx não é gerado. Digite XXX para deixar o número em amarelo e definir depois.</p>
      </Secao>

      <Secao titulo="2. PAG">
        <div className="flex flex-wrap gap-4 text-xs text-slate-700">
          {(["PAG do TR", "PAG desmembrado"] as const).map((t) => (
            <label key={t} className="inline-flex cursor-pointer items-center gap-1.5"><input type="radio" checked={form.pag_tipo === t} onChange={() => set("pag_tipo", t)} />{t}</label>
          ))}
        </div>
        {form.pag_tipo === "PAG desmembrado"
          ? <div className="mt-2 max-w-xs"><Campo rotulo="PAG desmembrado" valor={form.pag_desmembrado} onChange={(v) => set("pag_desmembrado", mascaraPag(v))} placeholder="00000.000000/0000-00" dica="Use quando a mesma licitação gerou vários contratos e este contrato tem PAG próprio." /></div>
          : <p className="mt-1 text-[11px] text-slate-500">O PAG é lido do TR enviado.</p>}
      </Secao>

      <Secao titulo="3. Unidade que assina" direita={<button className="text-xs text-sky-700 underline" onClick={onConfigurar}>⚙ Configurar</button>}>
        <div className="flex flex-wrap gap-2">
          {unidades.map((u) => (
            <button key={u.sigla} onClick={() => setForm({ ...form, unidade_sigla: u.sigla, sufixo: u.sufixo_numero_contrato ?? form.sufixo, ano: form.ano || String(new Date().getFullYear()) })}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${form.unidade_sigla === u.sigla ? "border-sky-500 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{u.sigla}</button>
          ))}
          {unidades.length === 0 && <span className="text-xs text-slate-500">Nenhuma unidade cadastrada: use ⚙ Configurar.</span>}
        </div>
        {unidade && (amarelos.length > 0 || unidade.rascunho) && (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            ⚠ {unidade.sigla}: {amarelos.length ? `cadastro incompleto – ${amarelos.length} campo(s) sairão em amarelo (${amarelos.join(", ")})` : "cadastro da carga inicial"}{unidade.rascunho ? "; dados a conferir e salvar em ⚙ Configurar" : ""}.
          </p>
        )}
        {unidade && !unidade.sufixo_numero_contrato && <p className="mt-1 text-[11px] text-slate-500">{unidade.sigla} sem sufixo do nº do contrato no cadastro.</p>}
      </Secao>

      <Secao titulo="4. Empresa vencedora">
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Razão social*" valor={form.empresa} onChange={(v) => set("empresa", v)} placeholder="TIM S A" />
          <Campo rotulo="CNPJ*" valor={form.cnpj} onChange={(v) => set("cnpj", mascaraCnpj(v))} placeholder="00.000.000/0000-00" />
          <Campo rotulo="Itens ganhos*" valor={form.itens_ganhos} onChange={(v) => set("itens_ganhos", v)} placeholder="1, 3, 5-7" dica={form.itens_ganhos && !itens.erro ? `itens: ${itens.itens.join(", ")}` : itens.erro && form.itens_ganhos ? itens.erro : undefined} />
        </div>
      </Secao>

      <Secao titulo="5. Documentos (PDF ou DOCX)">
        <div className="grid gap-2 sm:grid-cols-2">
          {DOCUMENTOS.map((d) => (
            <label key={d.chave} className="block rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold">{d.rotulo}{d.obrigatorio ? "*" : " (opcional – preenche a dotação orçamentária)"}</span>
              <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="mt-1 block w-full text-[11px]"
                onChange={(e) => { const f = e.target.files?.[0]; setArquivos({ ...arquivos, [d.chave]: f }); }} />
              {arquivos[d.chave] && <span className="text-[11px] text-emerald-700">📎 {arquivos[d.chave]!.name}</span>}
            </label>
          ))}
        </div>
      </Secao>

      <div className="flex flex-wrap items-center gap-3">
        <button className={primario} disabled={ocupado} onClick={() => onLer(false)}>Ler documentos e conferir</button>
        {temTextos && <button className={botao} disabled={ocupado} onClick={() => onLer(true)} title="Usa o texto já extraído dos documentos deste rascunho">Ler de novo com os mesmos documentos</button>}
        {onConferir && <button className={botao} disabled={ocupado} onClick={onConferir} title="Nº, unidade, empresa, CNPJ e PAG desmembrado valem na hora; documentos ou itens novos pedem leitura nova">Voltar à conferência (sem ler de novo)</button>}
      </div>
    </div>
  );
}

function Resultado({ contrato, checagem, docx, onDeNovo, onNovo }: {
  contrato: Contrato; checagem: Checagem | null; docx: { blob: Blob; nome: string } | null; onDeNovo: () => void; onNovo: () => void;
}) {
  const pend = pendenciasAmarelas(contrato);
  const ajustes = contrato.relatorio?.ajustes ?? [];
  const inconsist = [...(contrato.relatorio?.inconsistencias ?? []), ...(checagem?.alertas ?? []).filter((a) => !(contrato.relatorio?.inconsistencias ?? []).includes(a))];
  return (
    <div className="space-y-4">
      <Secao titulo="Contrato gerado">
        <p className="text-sm text-slate-700">{docx ? <>Baixado: <b>{docx.nome}</b></> : "Arquivo gerado."} Revise no Word: o que está em amarelo precisa ser conferido ou completado.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {docx && <button className={primario} onClick={() => baixar(docx.blob, docx.nome)}>Baixar .docx de novo</button>}
          <button className={botao} onClick={onDeNovo}>Gerar de novo</button>
          <button className={botao} onClick={onNovo}>Novo contrato</button>
        </div>
      </Secao>
      <ListaItens titulo="Pendências em amarelo" itens={pend.map((p) => (p.onde ? `${p.onde}: ${p.o_que}` : p.o_que))} cor="text-amber-800" />
      <ListaItens titulo="Ajustes feitos na minuta" itens={ajustes.map((a) => (a.onde ? `${a.onde}: ${a.o_que ?? ""}` : String(a.o_que ?? "")))} cor="text-slate-700" />
      <ListaItens titulo="Inconsistências entre os documentos e avisos" itens={inconsist} cor="text-slate-700" />
    </div>
  );
}

function ListaItens({ titulo, itens, cor }: { titulo: string; itens: string[]; cor: string }) {
  return (
    <Secao titulo={`${titulo} (${itens.length})`}>
      {itens.length ? <ul className={`ml-4 list-disc space-y-0.5 text-xs ${cor}`}>{itens.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-xs text-slate-500">Nenhum.</p>}
    </Secao>
  );
}
