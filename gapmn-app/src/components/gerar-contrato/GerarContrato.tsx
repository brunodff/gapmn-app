import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Campo, Secao } from "../reajustes/campos";
import UnidadesApoiadas from "../reajustes/UnidadesApoiadas";
import Conferencia from "./Conferencia";
import { acharUnidade, type UnidadeApoiada } from "../../lib/apostilamento/unidades";
import { carregarUnidades } from "../../lib/apostilamento/unidadesBanco";
import { kitContrato, type Checagem, type Geracao, type Pendencia } from "../../lib/contratos/gerar/kitContrato";
import {
  DOCUMENTOS, aplicarEditados, camposAmarelosUnidade, camposEditados, errosFormulario, formularioParaKit, formularioVazio, lerItens,
  mascaraCnpj, mascaraPag, ordenarUnidades, unidadeParaKit,
  type Campos, type DocChave, type Extraidos, type FormularioContrato,
} from "../../lib/contratos/gerar/montar";
import {
  apagarRascunho, baixarDocx, carregarRascunho, enviarDocx, listarRascunhos, salvarRascunho, type LinhaRascunho, type Rascunho, type Situacao,
} from "../../lib/contratos/gerar/rascunhos";

// Contratos › Gerar Contrato (pedido do Chefe da SCON; rev4 de 30/11/2026, SEM IA): a SCON monta o Termo de Contrato
// inicial de uma empresa vencedora a partir do TR, da minuta, da homologação e da proposta (e, se houver, da nota de
// empenho). O kit da SCON (Python, no navegador) lê os documentos por regras fixas, monta as cláusulas e gera o .docx:
// sem chave de API, e os documentos não saem do computador. Preâmbulo, título e assinaturas vêm sempre do cadastro
// único de unidades apoiadas (o mesmo de Reajustes e Termos Aditivos).

type Etapa = "lista" | "formulario" | "conferencia" | "resultado";
interface Trabalho { id: string | null; situacao: Situacao; extraidos: Extraidos | null; docxPath: string | null }
const NOVO: Trabalho = { id: null, situacao: "lido", extraidos: null, docxPath: null };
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
  const [campos, setCampos] = useState<Campos>({});
  const [dotacaoConfirmada, setDotacaoConfirmada] = useState<string[]>([]);
  const [checagem, setChecagem] = useState<Checagem | null>(null);
  const [checando, setChecando] = useState(false);
  const [geracao, setGeracao] = useState<Geracao | null>(null);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [configurar, setConfigurar] = useState(false);
  const [docx, setDocx] = useState<{ blob: Blob; nome: string } | null>(null);
  const vivo = useRef(true);

  const recarregarUnidades = useCallback(async () => {
    const u = await carregarUnidades();
    setUnidades(ordenarUnidades(u.unidades)); setTabelaUnidades(u.tabela);
  }, []);
  useEffect(() => {
    let ok = true;
    carregarUnidades()
      .then((u) => { if (ok) { setUnidades(ordenarUnidades(u.unidades)); setTabelaUnidades(u.tabela); } })
      .catch((e) => { if (ok) setErro(msgErro(e)); });
    return () => { ok = false; };
  }, []);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const unidade = useMemo(() => acharUnidade(unidades, form.unidade_sigla), [unidades, form.unidade_sigla]);
  const lidos = useMemo(() => trab.extraidos?.campos ?? {}, [trab.extraidos]);
  const editados = useMemo(() => camposEditados(lidos, campos, dotacaoConfirmada), [lidos, campos, dotacaoConfirmada]);

  // o validador do kit roda a cada mudança da conferência (meio segundo depois da última tecla)
  useEffect(() => {
    if (!trab.extraidos || !unidade || etapa !== "conferencia") return;
    let ativo = true;
    const extraidos = trab.extraidos;
    const t = setTimeout(() => {
      setChecando(true);
      kitContrato.conferir(extraidos, editados, { form: formularioParaKit(form), unidade: unidadeParaKit(unidade) })
        .then((r) => { if (ativo) setChecagem(r); })
        .catch((e) => { if (ativo) setErro(`Validador da SCON: ${msgErro(e)}`); })
        .finally(() => { if (ativo) setChecando(false); });
    }, 500);
    return () => { ativo = false; clearTimeout(t); };
  }, [trab.extraidos, editados, form, unidade, etapa]);

  /** Grava o rascunho a partir do trabalho `base` (só SCON grava: a regra vale no banco) */
  async function guardarCom(base: Trabalho, parcial: Partial<Trabalho> & { situacao: Situacao },
    extra: { resultado?: Rascunho["resultado"]; contrato?: Record<string, unknown> | null; editados?: Partial<Campos> } = {}) {
    const t = { ...base, ...parcial };
    const id = await salvarRascunho({
      id: t.id ?? undefined, formulario: form, situacao: t.situacao, extraidos: t.extraidos, campos_editados: t.extraidos ? (extra.editados ?? editados) : null,
      docx_path: t.docxPath, ...(extra.resultado !== undefined ? { resultado: extra.resultado } : {}), ...(extra.contrato !== undefined ? { contrato: extra.contrato } : {}),
    }, usuario, unidade?.sufixo_numero_contrato);
    const novo = { ...t, id };
    if (vivo.current) setTrab(novo);
    return novo;
  }
  const guardar = (parcial: Partial<Trabalho> & { situacao: Situacao }, extra?: Parameters<typeof guardarCom>[2]) => guardarCom(trab, parcial, extra);

  /** "Ler documentos e conferir": guarda o rascunho (só SCON) e o kit lê os documentos (etapa_ler) */
  async function ler() {
    setErro(null);
    const faltam = errosFormulario(form, arquivos);
    if (faltam.length) { setErro(faltam.join(" ")); return; }
    if (!unidade) { setErro("Escolha a unidade que assina."); return; }
    let t = trab;
    try {
      setProgresso("Guardando o rascunho…");
      t = await guardarCom(trab, { situacao: "lendo", extraidos: null, docxPath: null });
      const docs = DOCUMENTOS.filter((d) => arquivos[d.chave]).map((d) => ({ chave: d.kit, arquivo: arquivos[d.chave]! }));
      const r = await kitContrato.ler(docs, { form: formularioParaKit(form), unidade: unidadeParaKit(unidade) }, (et) => setProgresso(et));
      if (!r.ok || !r.extraidos) {
        const msg = r.erros?.join(" ") || "O kit não conseguiu ler os documentos.";
        await guardarCom(t, { situacao: "erro" }, { resultado: { erros: r.erros ?? [], alertas: [], erro_leitura: msg } }).catch(() => undefined);
        setProgresso(null); setErro(msg); return;
      }
      const lidosAgora = r.extraidos.campos;
      setCampos(lidosAgora); setDotacaoConfirmada([]);
      setChecagem({ erros: r.erros, alertas: r.alertas, pendencias: r.pendencias, ajustes: r.ajustes });
      await guardarCom(t, { situacao: "lido", extraidos: r.extraidos }, { editados: {}, resultado: { erros: r.erros, alertas: r.alertas, pendencias: r.pendencias } });
      setProgresso(null); setEtapa("conferencia");
    } catch (e) {
      setProgresso(null); setErro(msgErro(e));
      if (t.id) await guardarCom(t, { situacao: "erro" }, { resultado: { erros: [], alertas: [], erro_leitura: msgErro(e) } }).catch(() => undefined);
    }
  }

  /** "Confirmar e gerar .docx": guarda (só SCON), gera pelo etapa_gerar do kit, baixa e guarda o arquivo */
  async function gerar() {
    if (!trab.extraidos || !unidade) return;
    setErro(null); setProgresso("Gerando o .docx…");
    try {
      const t = await guardar({ situacao: trab.situacao === "gerado" ? "gerado" : "lido" });
      const g = await kitContrato.gerar(t.extraidos!, editados, { form: formularioParaKit(form), unidade: unidadeParaKit(unidade) }, (et) => setProgresso(et));
      setChecagem((c) => ({ ...c, erros: g.erros ?? [], alertas: g.alertas ?? [] }));
      if (!g.ok || !g.docx) { setProgresso(null); setErro("O validador encontrou erros (em vermelho): corrija antes de gerar."); return; }
      const nome = g.nome_arquivo ?? "contrato.docx";
      baixar(g.docx, nome);
      setDocx({ blob: g.docx, nome }); setGeracao(g);
      let caminho: string | null = null;
      try { caminho = await enviarDocx(t.id!, nome, g.docx); } catch (e) { setErro(`O .docx foi baixado, mas não ficou guardado no rascunho: ${msgErro(e)}`); }
      await guardarCom(t, { situacao: "gerado", docxPath: caminho ?? t.docxPath }, { contrato: g.contrato ?? null, resultado: { erros: g.erros ?? [], alertas: g.alertas ?? [], relatorio: g.relatorio } });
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
      setForm(f); setArquivos({}); setDocx(null); setGeracao(null);
      setChecagem(r.resultado ? { erros: r.resultado.erros ?? [], alertas: r.resultado.alertas ?? [], pendencias: r.resultado.pendencias } : null);
      setTrab({ id: r.id, situacao: r.situacao, extraidos: r.extraidos, docxPath: r.docx_path });
      setProgresso(null);
      if (r.extraidos) {
        setCampos(aplicarEditados(r.extraidos.campos, r.campos_editados));
        setDotacaoConfirmada(Object.keys(r.campos_editados?.dotacao ?? {}));
        void kitContrato.iniciar().catch(() => undefined);
        setEtapa("conferencia");
        return;
      }
      setCampos({});
      if (r.resultado?.erro_leitura) setErro(`Última leitura: ${r.resultado.erro_leitura} Anexe os documentos e leia de novo.`);
      setEtapa("formulario");
    } catch (e) { setProgresso(null); setErro(msgErro(e)); }
  }

  function novo() {
    setForm(formularioVazio()); setArquivos({}); setTrab(NOVO); setCampos({}); setDotacaoConfirmada([]); setChecagem(null); setGeracao(null); setDocx(null); setErro(null); setProgresso(null);
    setEtapa("formulario");
    void kitContrato.iniciar().catch(() => undefined); // o Python do navegador carrega enquanto a pessoa preenche
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-800">Gerar Contrato</h2>
          <p className="max-w-3xl text-xs text-slate-500">Termo de Contrato inicial de uma empresa vencedora a partir do TR, da minuta, da homologação e da proposta (e, se houver, da nota de empenho). O kit da SCON lê os documentos por regras fixas, sem IA; o que ele não reconhece sai em amarelo no .docx, nunca inventado. Preâmbulo e assinaturas vêm do cadastro de unidades apoiadas.</p>
        </div>
        {etapa !== "lista" && <button className={botao} onClick={() => { setEtapa("lista"); setErro(null); setProgresso(null); }}>← Rascunhos</button>}
      </div>
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</div>}
      {progresso && <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-700">{progresso}</div>}

      {configurar && (
        <Secao titulo="Unidades apoiadas (o mesmo cadastro de Reajustes e Termos Aditivos)" direita={<button className={botao} onClick={() => setConfigurar(false)}>Fechar</button>}>
          <UnidadesApoiadas unidades={unidades} tabela={tabelaUnidades} nomeUsuario={usuario ?? ""} aoMudar={() => void recarregarUnidades()} />
        </Secao>
      )}

      {etapa === "lista" && <Lista onNovo={novo} onAbrir={(id) => void abrir(id)} />}

      {etapa === "formulario" && (
        <Formulario form={form} setForm={setForm} unidades={unidades} unidade={unidade} arquivos={arquivos} setArquivos={setArquivos}
          onConfigurar={() => setConfigurar(true)} onLer={() => void ler()} ocupado={!!progresso}
          onConferir={trab.extraidos && unidade ? () => { setErro(null); setEtapa("conferencia"); } : undefined} />
      )}

      {etapa === "conferencia" && trab.extraidos && (
        <>
          <Conferencia campos={campos} lidos={lidos} form={form} sufixoUnidade={unidade?.sufixo_numero_contrato ?? null} checagem={checagem} checando={checando}
            dotacaoConfirmada={dotacaoConfirmada} onConfirmarDotacao={(k, sim) => setDotacaoConfirmada((l) => (sim ? [...new Set([...l, k])] : l.filter((x) => x !== k)))}
            onCampos={setCampos} onForm={setForm} />
          <div className="flex flex-wrap items-center gap-3">
            <button className={primario} disabled={!!progresso || checando || !!checagem?.erros.length || !unidade} onClick={() => void gerar()}>Confirmar e gerar .docx</button>
            <button className={botao} disabled={!!progresso} onClick={() => setEtapa("formulario")}>Voltar</button>
            <button className={botao} disabled={!!progresso} onClick={() => void guardar({ situacao: trab.situacao === "gerado" ? "gerado" : "lido" }).then(() => setErro(null)).catch((e) => setErro(msgErro(e)))}>Guardar rascunho</button>
            {!!checagem?.erros.length && <span className="text-xs text-red-600">Corrija os itens em vermelho para gerar.</span>}
            {Object.keys(editados).length > 0 && <span className="text-xs text-slate-500">{Object.keys(editados).length} campo(s) alterado(s) na conferência.</span>}
          </div>
        </>
      )}

      {etapa === "resultado" && (
        <Resultado geracao={geracao} docx={docx} onDeNovo={() => setEtapa("conferencia")} onNovo={novo} />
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
    lendo: ["lendo", "bg-sky-100 text-sky-700"], lido: ["em conferência", "bg-amber-100 text-amber-800"],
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

function Formulario({ form, setForm, unidades, unidade, arquivos, setArquivos, onConfigurar, onLer, ocupado, onConferir }: {
  form: FormularioContrato; setForm: (f: FormularioContrato) => void; unidades: UnidadeApoiada[]; unidade: UnidadeApoiada | null;
  arquivos: Partial<Record<DocChave, File>>; setArquivos: (a: Partial<Record<DocChave, File>>) => void;
  onConfigurar: () => void; onLer: () => void; ocupado: boolean; onConferir?: () => void;
}) {
  const set = <K extends keyof FormularioContrato>(k: K, v: FormularioContrato[K]) => setForm({ ...form, [k]: v });
  const amarelos = unidade ? camposAmarelosUnidade(unidade) : [];
  const itens = lerItens(form.itens_ganhos);
  return (
    <div className="space-y-4">
      <Secao titulo="1. Nº do contrato">
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-28"><Campo rotulo="Número" valor={form.numero} onChange={(v) => set("numero", v)} placeholder="013" /></div>
          <span className="pb-2 text-slate-400">/</span>
          <div className="w-48"><Campo rotulo="Sufixo (da unidade)" valor={form.sufixo} onChange={(v) => set("sufixo", v.toUpperCase().replace(/\s+/g, ""))} placeholder="GAPMN-DACTAIV" /></div>
          <span className="pb-2 text-slate-400">/</span>
          <div className="w-20"><Campo rotulo="Ano" valor={form.ano} onChange={(v) => set("ano", v.replace(/\D/g, "").slice(0, 4))} /></div>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Vazio ou XXX: o nº sai em amarelo, para definir depois.</p>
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
              <span className="font-semibold">{d.rotulo}{d.obrigatorio ? "*" : " – opcional: SILOMS ou NE; preenche a dotação orçamentária"}</span>
              <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="mt-1 block w-full text-[11px]"
                onChange={(e) => { const f = e.target.files?.[0]; setArquivos({ ...arquivos, [d.chave]: f }); }} />
              {arquivos[d.chave] && <span className="text-[11px] text-emerald-700">📎 {arquivos[d.chave]!.name}</span>}
            </label>
          ))}
        </div>
      </Secao>

      <div className="flex flex-wrap items-center gap-3">
        <button className={primario} disabled={ocupado} onClick={onLer}>Ler documentos e conferir</button>
        {onConferir && <button className={botao} disabled={ocupado} onClick={onConferir} title="Nº, unidade, empresa, CNPJ e PAG desmembrado valem na hora; documentos ou itens ganhos novos pedem leitura nova">Voltar à conferência (sem ler de novo)</button>}
      </div>
    </div>
  );
}

function Resultado({ geracao, docx, onDeNovo, onNovo }: {
  geracao: Geracao | null; docx: { blob: Blob; nome: string } | null; onDeNovo: () => void; onNovo: () => void;
}) {
  const rel = geracao?.relatorio ?? {};
  const linha = (p: Pendencia) => (p.onde ? `${p.onde}: ${p.o_que ?? ""}` : String(p.o_que ?? ""));
  const inconsist = [...(rel.inconsistencias ?? []), ...(geracao?.alertas ?? []).filter((x) => !(rel.inconsistencias ?? []).includes(x))];
  return (
    <div className="space-y-4">
      <Secao titulo="Contrato gerado">
        <p className="text-sm text-slate-700">{docx ? <>Baixado: <b>{docx.nome}</b>.</> : "Arquivo gerado."} Revise no Word: o que está em amarelo precisa ser conferido ou completado.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {docx && <button className={primario} onClick={() => baixar(docx.blob, docx.nome)}>Baixar .docx de novo</button>}
          <button className={botao} onClick={onDeNovo}>Gerar de novo</button>
          <button className={botao} onClick={onNovo}>Novo contrato</button>
        </div>
      </Secao>
      <ListaItens titulo="Pendências em amarelo" itens={(rel.pendencias ?? []).map(linha)} cor="text-amber-800" />
      <ListaItens titulo="Ajustes feitos na minuta" itens={(rel.ajustes ?? []).map(linha)} cor="text-slate-700" />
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
