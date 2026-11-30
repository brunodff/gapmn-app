import type { ReactNode } from "react";
import { CampoNumero, Secao, brl } from "../reajustes/campos";
import {
  mascaraCnpj, mascaraPag, numeroCompleto, recalcularItem, totaisDosItens, valorGarantia,
  type Campos, type Dotacao, type FormularioContrato, type ItemCampos,
} from "../../lib/contratos/gerar/montar";
import type { Checagem } from "../../lib/contratos/gerar/kitContrato";

// Tela de conferência do Gerar Contrato (§2.3 da especificação da SCON, rev4): os campos que o kit leu dos documentos,
// todos editáveis, com os erros, avisos e pendências no topo. Campo vazio = não encontrado (borda amarela): sai em
// amarelo no contrato. Só o que a pessoa mudar vai para a geração; o resto fica como foi lido.

type Props = {
  campos: Campos; lidos: Campos; form: FormularioContrato; sufixoUnidade: string | null; checagem: Checagem | null; checando: boolean;
  dotacaoConfirmada: string[]; onConfirmarDotacao: (campo: string, confirmar: boolean) => void;
  onCampos: (c: Campos) => void; onForm: (f: FormularioContrato) => void;
};
const txt = (v: unknown) => (v == null ? "" : String(v));
const vazio = (v: unknown) => v == null || String(v).trim() === "";
const NATUREZAS: [string, string][] = [["continuo", "Serviço contínuo"], ["escopo", "Escopo / entrega única"], ["emergencial", "Emergencial (art. 75, VIII)"]];
const DOTACAO: [keyof Dotacao, string][] = [["gestao_unidade", "Gestão/Unidade"], ["fonte", "Fonte de recursos"], ["programa_trabalho", "Programa de Trabalho (PTRES)"],
  ["natureza_despesa", "Natureza de despesa"], ["plano_interno", "Plano Interno (PI)"], ["nota_empenho", "Nota de empenho"]];

/** Campo de texto com borda amarela quando vazio (não encontrado nos documentos) e marca de "alterado" */
function C({ rotulo, valor, onChange, longo, placeholder, dica, alterado, ro, amarelo = true }: {
  rotulo: string; valor: string; onChange?: (v: string) => void; longo?: boolean; placeholder?: string; dica?: ReactNode; alterado?: boolean; ro?: boolean; amarelo?: boolean;
}) {
  const borda = amarelo && vazio(valor) ? "border-amber-400 ring-1 ring-amber-300" : "border-slate-200";
  const cls = `w-full rounded-lg border ${borda} px-2 py-1.5 text-sm outline-none focus:ring-1 focus:ring-sky-300 read-only:bg-slate-50`;
  return (
    <label className="block">
      <span className="mb-0.5 block text-[11px] font-medium text-slate-600">{rotulo}{alterado && <span className="ml-1 text-sky-700">• alterado</span>}</span>
      {longo
        ? <textarea className={`${cls} min-h-[70px]`} value={valor} readOnly={ro} placeholder={placeholder} onChange={(e) => onChange?.(e.target.value)} />
        : <input className={cls} value={valor} readOnly={ro} placeholder={placeholder} onChange={(e) => onChange?.(e.target.value)} />}
      {dica && <span className="mt-0.5 block text-[10px] text-slate-400">{dica}</span>}
    </label>
  );
}
function Opcoes({ rotulo, valor, opcoes, onChange, alterado }: { rotulo: string; valor: string; opcoes: [string, string][]; onChange: (v: string) => void; alterado?: boolean }) {
  return (
    <label className="block">
      <span className="mb-0.5 block text-[11px] font-medium text-slate-600">{rotulo}{alterado && <span className="ml-1 text-sky-700">• alterado</span>}</span>
      <select className={`w-full rounded-lg border px-2 py-1.5 text-sm ${valor ? "border-slate-200" : "border-amber-400 ring-1 ring-amber-300"}`} value={valor} onChange={(e) => onChange(e.target.value)}>
        {opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    </label>
  );
}

export default function Conferencia({ campos: c, lidos, form, sufixoUnidade, checagem, checando, dotacaoConfirmada, onConfirmarDotacao, onCampos, onForm }: Props) {
  const set = <K extends keyof Campos>(k: K, v: Campos[K]) => onCampos({ ...c, [k]: v });
  const mudou = (k: keyof Campos) => JSON.stringify(c[k] ?? null) !== JSON.stringify(lidos[k] ?? null);
  const nul = (v: string) => (v.trim() ? v : null);
  const itens = c.itens ?? [];
  const setItem = (i: number, mudar: Partial<ItemCampos>, recalcular = false) => {
    const novos = itens.map((it, k) => (k === i ? (recalcular ? recalcularItem({ ...it, ...mudar }) : { ...it, ...mudar }) : it));
    onCampos({ ...c, itens: novos, ...totaisDosItens(novos) });
  };
  const dot = c.dotacao ?? {};
  const setDot = (k: keyof Dotacao, v: string) => set("dotacao", { ...dot, [k]: nul(v) });
  const g = valorGarantia(c);
  const homologado = c.valor_homologado ?? null;

  return (
    <div className="space-y-4">
      <Alertas checagem={checagem} checando={checando} />

      <Secao titulo="Identificação">
        <div className="grid gap-3 sm:grid-cols-4">
          <C rotulo="Nº do contrato" valor={form.numero} onChange={(v) => onForm({ ...form, numero: v })} placeholder="013" amarelo={false} dica="vazio ou XXX = sai em amarelo" />
          <C rotulo="Sufixo" valor={form.sufixo} onChange={(v) => onForm({ ...form, sufixo: v.toUpperCase().replace(/\s+/g, "") })} amarelo={false} />
          <C rotulo="Ano" valor={form.ano} onChange={(v) => onForm({ ...form, ano: v.replace(/\D/g, "").slice(0, 4) })} amarelo={false} />
          <div className="text-xs text-slate-600 sm:pt-5"><b>{numeroCompleto(form, sufixoUnidade).replace(/\[\[|\]\]/g, "")}</b></div>
          <div className="sm:col-span-2"><C rotulo="Licitação (modalidade e nº, do título da homologação)" valor={txt(c.licitacao)} onChange={(v) => set("licitacao", nul(v))} alterado={mudou("licitacao")} /></div>
          <C rotulo="PAG do TR" valor={txt(c.pag_tr)} onChange={(v) => set("pag_tr", nul(mascaraPag(v)))} placeholder="00000.000000/0000-00" alterado={mudou("pag_tr")} />
          <C rotulo="PAG desmembrado (formulário)" valor={form.pag_tipo === "PAG desmembrado" ? form.pag_desmembrado : ""} ro={form.pag_tipo !== "PAG desmembrado"} amarelo={false}
            onChange={(v) => onForm({ ...form, pag_desmembrado: mascaraPag(v) })} placeholder={form.pag_tipo === "PAG desmembrado" ? "00000.000000/0000-00" : "— (PAG do TR)"} />
        </div>
      </Secao>

      <Secao titulo="Objeto e vigência (TR)">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3"><C rotulo="Objeto (item 1.1 do TR)" valor={txt(c.objeto)} onChange={(v) => set("objeto", nul(v))} longo alterado={mudou("objeto")} /></div>
          <Opcoes rotulo="Natureza do contrato" valor={txt(c.natureza)} opcoes={[["", "— não encontrada —"], ...NATUREZAS]} onChange={(v) => set("natureza", nul(v))} alterado={mudou("natureza")} />
          <C rotulo="Vigência: prazo" valor={txt(c.vigencia_prazo)} onChange={(v) => set("vigencia_prazo", nul(v))} placeholder="30 (trinta) meses" alterado={mudou("vigencia_prazo")} />
          <C rotulo="Vigência: termo inicial" valor={txt(c.vigencia_termo_inicial)} onChange={(v) => set("vigencia_termo_inicial", nul(v))} placeholder="a partir de 01/12/2026" alterado={mudou("vigencia_termo_inicial")}
            dica="Termo incerto no TR (“previsão”, “após”) sai com a data em amarelo: digite a data certa para sair limpo." />
        </div>
      </Secao>

      <Secao titulo="Itens e valores (homologação + proposta + TR)">
        {itens.length === 0 && <p className="mb-2 text-xs text-red-600">Nenhum item da empresa foi encontrado na homologação: confira a empresa, o CNPJ e os itens ganhos.</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="text-[10.5px] uppercase text-slate-500"><tr>
              <th className="p-1">Item</th><th className="p-1">Especificação</th><th className="p-1">CATSER/CATMAT</th><th className="p-1">Unidade</th>
              <th className="p-1 text-right">Qtd</th><th className="p-1 text-right">Meses</th><th className="p-1 text-right">Unitário</th><th className="p-1 text-right">Mensal</th><th className="p-1 text-right">Total</th>
            </tr></thead>
            <tbody>
              {itens.map((it, i) => (
                <tr key={i} className="border-t border-slate-100 align-top">
                  <td className="p-1 font-semibold text-slate-800">{it.item}</td>
                  <td className="p-1"><textarea className="min-h-[52px] w-72 rounded border border-slate-200 px-1.5 py-1 text-[11px]" value={txt(it.especificacao)} onChange={(e) => setItem(i, { especificacao: e.target.value })} /></td>
                  <td className="p-1"><input className="w-20 rounded border border-slate-200 px-1.5 py-1 text-xs" value={txt(it.catser)} onChange={(e) => setItem(i, { catser: e.target.value })} /></td>
                  <td className="p-1"><input className="w-32 rounded border border-slate-200 px-1.5 py-1 text-xs" value={txt(it.unidade)} onChange={(e) => setItem(i, { unidade: e.target.value })} /></td>
                  <td className="p-1 text-right"><CampoNumero valor={it.quantidade ?? null} casas={0} className="w-16" onChange={(v) => setItem(i, { quantidade: v }, true)} /></td>
                  <td className="p-1 text-right"><CampoNumero valor={it.meses ?? null} casas={0} className="w-14" placeholder="—" onChange={(v) => setItem(i, { meses: v }, true)} /></td>
                  <td className="p-1 text-right"><CampoNumero valor={it.valor_unitario ?? null} className="w-24" onChange={(v) => setItem(i, { valor_unitario: v }, true)} /></td>
                  <td className="p-1 text-right text-slate-600">{it.valor_mensal != null ? brl(it.valor_mensal) : "—"}</td>
                  <td className="p-1 text-right font-semibold text-slate-800">{brl(it.valor_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-700">
          <span>Valor total: <b>{brl(c.valor_total)}</b></span>
          {c.valor_mensal != null && <span>Mensal: <b>{brl(c.valor_mensal)}</b>{c.meses ? ` × ${c.meses} meses` : ""}</span>}
          <span className={homologado != null && c.valor_total != null && Math.abs(homologado - c.valor_total) > 0.005 ? "text-amber-700" : ""}>Valor homologado: <b>{brl(homologado)}</b></span>
          {c.adjudicatario_confere === false && <span className="text-amber-700">A empresa/CNPJ do formulário não é a adjudicatária dos itens na homologação.</span>}
        </div>
        {itens.some((i) => i.fonte_valores) && <p className="mt-1 text-[11px] text-slate-500">Origem dos valores: {[...new Set(itens.map((i) => i.fonte_valores).filter(Boolean))].join("; ")}.</p>}
      </Secao>

      <Secao titulo="Garantia, subcontratação e remissões ao TR">
        <div className="grid gap-3 sm:grid-cols-3">
          <Opcoes rotulo="Garantia exigida?" valor={c.garantia_exigida == null ? "" : c.garantia_exigida ? "sim" : "nao"} opcoes={[["", "— não encontrado —"], ["sim", "Sim"], ["nao", "Não"]]}
            onChange={(v) => set("garantia_exigida", v === "" ? null : v === "sim")} alterado={mudou("garantia_exigida")} />
          <label className="block"><span className="mb-0.5 block text-[11px] font-medium text-slate-600">Garantia (%){mudou("garantia_percentual") && <span className="ml-1 text-sky-700">• alterado</span>}</span>
            <CampoNumero valor={c.garantia_percentual ?? null} className="w-full !text-sm" onChange={(v) => set("garantia_percentual", v)} /></label>
          <div className="text-xs text-slate-700 sm:pt-5">{g != null ? <>Valor da garantia: <b>{brl(g)}</b></> : c.garantia_exigida === false ? "Sem garantia contratual." : "—"}</div>
          <Opcoes rotulo="Subcontratação admitida?" valor={c.subcontratacao_admitida == null ? "" : c.subcontratacao_admitida ? "sim" : "nao"} opcoes={[["", "— não encontrado —"], ["sim", "Sim"], ["nao", "Não"]]}
            onChange={(v) => set("subcontratacao_admitida", v === "" ? null : v === "sim")} alterado={mudou("subcontratacao_admitida")} />
          {([["ref_execucao", "Execução e gestão"], ["ref_subcontratacao", "Subcontratação"], ["ref_garantia", "Garantia"], ["ref_pagamento", "Pagamento"], ["ref_reajuste", "Reajuste"], ["ref_sancoes", "Sanções"]] as [keyof Campos, string][])
            .map(([k, r]) => <C key={k} rotulo={`TR – ${r}`} valor={txt(c[k])} onChange={(v) => set(k, nul(v) as never)} placeholder="item 8, subitens 8.33 a 8.38" alterado={mudou(k)} />)}
        </div>
        {c.preposto_item_tr && <p className="mt-2 text-[11px] text-slate-500">Preposto no TR: item {c.preposto_item_tr} (informativo).</p>}
      </Secao>

      <Secao titulo="Reajuste">
        <div className="grid gap-3 sm:grid-cols-2">
          <C rotulo="Data do orçamento estimado*" valor={txt(c.data_orcamento)} onChange={(v) => set("data_orcamento", nul(v))} placeholder="dd/mm/aaaa ou mm/aaaa" alterado={mudou("data_orcamento")} />
          <C rotulo="Índice de reajuste*" valor={txt(c.indice)} onChange={(v) => set("indice", nul(v))} placeholder="Índice Nacional de Preços ao Consumidor Amplo (IPCA)" alterado={mudou("indice")} />
        </div>
      </Secao>

      <Secao titulo={`Dotação orçamentária — ${lidos.dotacao?.documento === "solicitacao_empenho" ? "da solicitação de empenho" : lidos.dotacao?.origem === "nota_empenho" ? "da nota de empenho" : "do TR (sai em amarelo)"}`}>
        <div className="grid gap-3 sm:grid-cols-3">
          {DOTACAO.map(([k, r]) => {
            const doDoc = (lidos.dotacao?.campos_doc ?? []).includes(k) && (dot[k] ?? null) === (lidos.dotacao?.[k] ?? null);
            const alterado = (dot[k] ?? null) !== (lidos.dotacao?.[k] ?? null);
            const confirmado = dotacaoConfirmada.includes(k) || alterado;
            const situacao = !dot[k] ? <span className="text-amber-700">vazio: sai em amarelo</span>
              : doDoc ? <span className="text-emerald-700">✓ da {lidos.dotacao?.documento === "solicitacao_empenho" ? "solicitação" : "nota de empenho"}</span>
              : confirmado ? <span className="text-emerald-700">✓ {alterado ? "digitado" : "confirmado"}: sai sem amarelo</span>
              : <span>do TR: sai em amarelo · <button type="button" className="text-sky-700 underline" onClick={() => onConfirmarDotacao(k, true)}>confirmar</button></span>;
            return (
              <div key={k}>
                <C rotulo={r} valor={txt(dot[k])} onChange={(v) => setDot(k, v)} alterado={alterado} amarelo={!doDoc && !confirmado} />
                <span className="mt-0.5 block text-[10px] text-slate-500">{situacao}{dotacaoConfirmada.includes(k) && !alterado && !doDoc && <> · <button type="button" className="underline" onClick={() => onConfirmarDotacao(k, false)}>desfazer</button></>}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Cada campo sai sem amarelo se veio do documento anexado ou se você digitar ou confirmar aqui.{c.dotacao_tr ? ` No TR: ${DOTACAO.slice(0, 5).map(([k]) => c.dotacao_tr?.[k]).filter(Boolean).join(" · ")}.` : ""}</p>
        {c.nota_empenho && <p className="mt-1 text-[11px] text-slate-500">{c.nota_empenho.documento === "solicitacao_empenho" ? "Solicitação de empenho" : "Nota de empenho"} lida: {Object.entries(c.nota_empenho).filter(([k, v]) => k !== "documento" && v != null && v !== "").map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`).join(" · ")}.</p>}
      </Secao>

      <Secao titulo="Empresa e representante">
        <div className="grid gap-3 sm:grid-cols-3">
          <C rotulo="Razão social (formulário)" valor={form.empresa} onChange={(v) => onForm({ ...form, empresa: v })} />
          <C rotulo="CNPJ (formulário)" valor={form.cnpj} onChange={(v) => onForm({ ...form, cnpj: mascaraCnpj(v) })} />
          <C rotulo="Endereço (proposta)" valor={txt(c.contratada_endereco)} onChange={(v) => set("contratada_endereco", nul(v))} alterado={mudou("contratada_endereco")} />
          <C rotulo="Representante (quem assinou a proposta)" valor={txt(c.representante_nome)} onChange={(v) => set("representante_nome", nul(v))} alterado={mudou("representante_nome")}
            dica={c.representante_pista || c.representante_cpf ? <>{c.representante_pista ? `achado por: ${c.representante_pista}` : ""}{c.representante_pista && c.representante_cpf ? " · " : ""}{c.representante_cpf ? `CPF ${c.representante_cpf}` : ""}</> : "não achado na proposta: digite"} />
          <Opcoes rotulo="Tratamento" valor={txt(c.representante_tratamento)} opcoes={[["", "a definir (amarelo)"], ["Sr.", "Sr."], ["Sra.", "Sra."]]} onChange={(v) => set("representante_tratamento", nul(v))} alterado={mudou("representante_tratamento")} />
          <C rotulo="Instrumento de representação" valor={txt(c.representante_instrumento)} onChange={(v) => set("representante_instrumento", nul(v))} placeholder="procuração / contrato social" alterado={mudou("representante_instrumento")} />
        </div>
      </Secao>
    </div>
  );
}

function Alertas({ checagem, checando }: { checagem: Checagem | null; checando: boolean }) {
  const erros = checagem?.erros ?? [];
  const alertas = checagem?.alertas ?? [];
  const pend = checagem?.pendencias ?? [];
  return (
    <section className="space-y-2">
      {checando && <p className="text-xs text-slate-500">Conferindo com o validador da SCON…</p>}
      {erros.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <b>🔴 Impedem gerar o .docx:</b>
          <ul className="ml-4 mt-1 list-disc space-y-0.5">{erros.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </div>
      )}
      {alertas.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <b>🟡 Avisos (não impedem):</b>
          <ul className="ml-4 mt-1 list-disc space-y-0.5">{alertas.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </div>
      )}
      {pend.length > 0 && (
        <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
          <summary className="cursor-pointer font-semibold">Pendências que sairão em amarelo ({pend.length})</summary>
          <ul className="ml-4 mt-1 list-disc space-y-0.5">{pend.map((p, i) => <li key={i}>{p.onde ? `${p.onde}: ` : ""}{p.o_que}</li>)}</ul>
        </details>
      )}
      {checagem && !erros.length && !alertas.length && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">Sem erros nem avisos do validador.</p>}
    </section>
  );
}
