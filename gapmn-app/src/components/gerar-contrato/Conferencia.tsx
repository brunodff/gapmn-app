import { useMemo, useState } from "react";
import { Campo, CampoNumero, Secao, brl } from "../reajustes/campos";
import {
  atualizarItem, blocoDe, dotacaoDaNota, garantia, mudarBloco, mascaraCnpj, mascaraPag,
  type Bloco, type Contrato, type FormularioContrato, type NotaEmpenho,
} from "../../lib/contratos/gerar/montar";
import type { Checagem } from "../../lib/contratos/gerar/kitContrato";

// Tela de conferência do Gerar Contrato (§2.3 da especificação da SCON): os dados lidos em campos editáveis, com os
// alertas no topo. O que a pessoa corrige aqui substitui o valor lido. Erros (vermelho) impedem gerar o .docx.

type Props = {
  contrato: Contrato; form: FormularioContrato; checagem: Checagem | null; checando: boolean;
  onContrato: (c: Contrato) => void; onForm: (f: FormularioContrato) => void;
};
const txt = (v: unknown) => (v == null ? "" : String(v));

export default function Conferencia({ contrato: c, form, checagem, checando, onContrato, onForm }: Props) {
  const ext = (c.relatorio?.extraidos ?? {}) as Record<string, unknown>;
  const iReaj = blocoDe(c, "reajuste"), iDot = blocoDe(c, "dotacao");
  const reaj = iReaj >= 0 ? c.blocos[iReaj] : null, dot = iDot >= 0 ? c.blocos[iDot] : null;
  const g = garantia(c);
  const rep = c.contratada.representante ?? {};
  const setRep = (k: "tratamento" | "nome" | "instrumento", v: string) => onContrato({ ...c, contratada: { ...c.contratada, representante: { ...rep, [k]: v } } });
  const setNe = (k: keyof NotaEmpenho, v: string) => onContrato({ ...c, nota_empenho: { ...(c.nota_empenho ?? {}), [k]: v } });
  const inconsist = c.relatorio?.inconsistencias ?? [];
  const homologado = c.relatorio?.valor_homologado ?? null;

  return (
    <div className="space-y-4">
      <Alertas checagem={checagem} checando={checando} inconsistencias={inconsist} />

      <Secao titulo="Identificação">
        <div className="grid gap-3 sm:grid-cols-4">
          <Campo rotulo="Nº do contrato" valor={form.numero} onChange={(v) => onForm({ ...form, numero: v })} placeholder="013" dica="XXX = deixa em amarelo" />
          <Campo rotulo="Sufixo" valor={form.sufixo} onChange={(v) => onForm({ ...form, sufixo: v.toUpperCase().replace(/\s+/g, "") })} />
          <Campo rotulo="Ano" valor={form.ano} onChange={(v) => onForm({ ...form, ano: v.replace(/\D/g, "").slice(0, 4) })} />
          <div className="text-xs text-slate-600 sm:pt-5">{c.numero ? <b>{c.numero.replace(/\[\[|\]\]/g, "")}</b> : <span className="text-red-600">sem nº</span>}</div>
          <Campo rotulo="PAG do TR" valor={c.pag_tr} onChange={(v) => onContrato({ ...c, pag_tr: mascaraPag(v) })} placeholder="00000.000000/0000-00" dica={ext.pag_tr ? `lido do TR: ${txt(ext.pag_tr)}` : "não achado no TR: digite"} />
          <Campo rotulo="PAG desmembrado (formulário)" valor={form.pag_tipo === "PAG desmembrado" ? form.pag_desmembrado : ""} ro={form.pag_tipo !== "PAG desmembrado"}
            onChange={(v) => onForm({ ...form, pag_desmembrado: mascaraPag(v) })} placeholder={form.pag_tipo === "PAG desmembrado" ? "00000.000000/0000-00" : "— (PAG do TR)"} />
          <div className="sm:col-span-2"><Campo rotulo="Licitação (modalidade e nº)" valor={c.licitacao} onChange={(v) => onContrato({ ...c, licitacao: v })}
            dica={ext.licitacao_homologacao ? `título da homologação: ${txt(ext.licitacao_homologacao)}${ext.licitacao_minuta ? ` · minuta: ${txt(ext.licitacao_minuta)}` : ""}` : undefined} /></div>
        </div>
      </Secao>

      <Secao titulo="Empresa">
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Razão social (formulário)" valor={form.empresa} onChange={(v) => onForm({ ...form, empresa: v })} />
          <Campo rotulo="CNPJ (formulário)" valor={form.cnpj} onChange={(v) => onForm({ ...form, cnpj: mascaraCnpj(v) })} />
          <Campo rotulo="Endereço (proposta)" valor={txt(c.contratada.endereco)} onChange={(v) => onContrato({ ...c, contratada: { ...c.contratada, endereco: v } })} />
          <label className="block"><span className="mb-0.5 block text-[11px] font-medium text-slate-600">Tratamento do representante</span>
            <select className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" value={txt(rep.tratamento) || "[[Sr./Sra.]]"} onChange={(e) => setRep("tratamento", e.target.value)}>
              <option value="Sr.">Sr.</option><option value="Sra.">Sra.</option><option value="[[Sr./Sra.]]">a definir (amarelo)</option>
            </select></label>
          <Campo rotulo="Representante (quem assinou a proposta)" valor={txt(rep.nome)} onChange={(v) => setRep("nome", v)} dica="[[…]] = sai em amarelo para conferir" />
          <Campo rotulo="Instrumento de representação" valor={txt(rep.instrumento)} onChange={(v) => setRep("instrumento", v)} placeholder="[[procuração apresentada nos autos]]" />
        </div>
      </Secao>

      <Secao titulo="Itens e valores (homologação + proposta)">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="text-[10.5px] uppercase text-slate-500"><tr><th className="p-1">Item</th><th className="p-1 text-right">Qtd</th><th className="p-1 text-right">Meses</th><th className="p-1 text-right">Unitário</th><th className="p-1 text-right">Mensal</th><th className="p-1 text-right">Total</th></tr></thead>
            <tbody>
              {c.itens.map((it, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="p-1 font-semibold text-slate-800">{it.item}</td>
                  <td className="p-1 text-right"><CampoNumero valor={it.quantidade} casas={0} className="w-20" onChange={(v) => onContrato(atualizarItem(c, i, { quantidade: v }))} /></td>
                  <td className="p-1 text-right"><CampoNumero valor={it.meses ?? null} casas={0} className="w-16" placeholder="—" onChange={(v) => onContrato(atualizarItem(c, i, { meses: v }))} /></td>
                  <td className="p-1 text-right"><CampoNumero valor={it.valor_unitario} className="w-28" onChange={(v) => onContrato(atualizarItem(c, i, { valor_unitario: v }))} /></td>
                  <td className="p-1 text-right text-slate-600">{it.valor_mensal != null ? brl(it.valor_mensal) : "—"}</td>
                  <td className="p-1 text-right font-semibold text-slate-800">{brl(it.valor_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-700">
          <span>Valor total: <b>{brl(c.valor_total)}</b></span>
          <span className={homologado != null && c.valor_total != null && Math.abs(homologado - c.valor_total) > 0.005 ? "text-amber-700" : ""}>Valor homologado: <b>{brl(homologado)}</b></span>
          {g && <span>Garantia: <b>{g.percentual.toLocaleString("pt-BR")}% = {brl(g.valor)}</b></span>}
          {!g && ext.garantia_percentual === 0 && <span>Sem garantia contratual (TR)</span>}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Mudou quantidade ou valor? A tabela da Cláusula 1 acompanha; confira os valores escritos por extenso nas cláusulas de preço e garantia (texto abaixo).</p>
      </Secao>

      <Secao titulo="Vigência e natureza (lidas do TR)">
        <div className="grid gap-2 text-xs text-slate-700 sm:grid-cols-3">
          <div>Natureza: <b>{txt(ext.natureza) || "—"}</b></div>
          <div>Vigência: <b>{ext.vigencia_meses ? `${txt(ext.vigencia_meses)} meses` : "—"}</b></div>
          <div>Aprovou o TR: <b>{txt(ext.ordenador_tr) || "—"}</b></div>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">A data de início e as opções da vigência ficam no texto da cláusula (abaixo, em "Texto das cláusulas").</p>
      </Secao>

      <Secao titulo="Reajuste">
        {reaj ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Campo rotulo="Data do orçamento estimado*" valor={txt(reaj.data_orcamento)} onChange={(v) => onContrato(mudarBloco(c, iReaj, { data_orcamento: v }))} placeholder="dd/mm/aaaa ou mm/aaaa" />
            <Campo rotulo="Índice de reajuste*" valor={txt(reaj.indice)} onChange={(v) => onContrato(mudarBloco(c, iReaj, { indice: v }))} placeholder="Índice Nacional de Preços ao Consumidor Amplo (IPCA)" />
            <Campo rotulo="Remissão ao TR" valor={txt(reaj.remissao)} onChange={(v) => onContrato(mudarBloco(c, iReaj, { remissao: v }))} placeholder="item 8, subitens 8.40 a 8.48" />
          </div>
        ) : <p className="text-xs text-slate-600">Sem bloco de reajuste (o TR diz que os preços são irreajustáveis ou a IA não achou a regra: confira o texto).</p>}
      </Secao>

      <Secao titulo={`Dotação orçamentária — ${dot?.origem === "nota_empenho" ? "da nota de empenho" : "do TR (sai toda em amarelo)"}`}
        direita={c.nota_empenho && iDot >= 0 ? <button className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50" onClick={() => onContrato(mudarBloco(c, iDot, dotacaoDaNota(c.nota_empenho!)))}>Preencher com a nota de empenho</button> : undefined}>
        {dot ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {([["gestao_unidade", "Gestão/Unidade"], ["fonte", "Fonte de recursos"], ["programa_trabalho", "Programa de Trabalho (PTRES)"], ["natureza_despesa", "Natureza de despesa"], ["plano_interno", "Plano Interno (PI)"], ["nota_empenho", "Nota de empenho"]] as [keyof Bloco, string][])
              .map(([k, r]) => <Campo key={k} rotulo={r} valor={txt(dot[k])} onChange={(v) => onContrato(mudarBloco(c, iDot, { [k]: v }))} />)}
            <label className="block"><span className="mb-0.5 block text-[11px] font-medium text-slate-600">Origem</span>
              <select className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" value={dot.origem ?? "tr"} onChange={(e) => onContrato(mudarBloco(c, iDot, { origem: e.target.value as "tr" | "nota_empenho" }))}>
                <option value="tr">TR (em amarelo, para conferir)</option><option value="nota_empenho">nota de empenho (sem destaque)</option>
              </select></label>
          </div>
        ) : <p className="text-xs text-red-600">A resposta não trouxe o bloco de dotação.</p>}
      </Secao>

      {c.nota_empenho && (
        <Secao titulo="Nota de empenho (para as checagens)">
          <div className="grid gap-3 sm:grid-cols-4">
            {([["numero", "Número"], ["favorecido_cnpj", "CNPJ do favorecido"], ["favorecido_nome", "Favorecido"], ["valor", "Valor"], ["tipo", "Tipo"], ["licitacao", "Licitação citada"], ["ug_emitente", "UG emitente"], ["natureza_despesa", "Natureza"], ["subelemento", "Subelemento"], ["ptres", "PTRES"], ["fonte", "Fonte"], ["plano_interno", "PI"]] as [keyof NotaEmpenho, string][])
              .map(([k, r]) => <Campo key={k} rotulo={r} valor={txt(c.nota_empenho?.[k])} onChange={(v) => setNe(k, v)} />)}
          </div>
        </Secao>
      )}

      <TextoClausulas contrato={c} onContrato={onContrato} />
    </div>
  );
}

function Alertas({ checagem, checando, inconsistencias }: { checagem: Checagem | null; checando: boolean; inconsistencias: string[] }) {
  const erros = checagem?.erros ?? [];
  const alertas = [...(checagem?.alertas ?? []), ...inconsistencias.filter((x) => !(checagem?.alertas ?? []).includes(x))];
  return (
    <section className="space-y-2">
      {checando && !checagem && <p className="text-xs text-slate-500">Conferindo com o validador da SCON…</p>}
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
      {checagem && !erros.length && !alertas.length && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">Sem erros nem avisos do validador.</p>}
    </section>
  );
}

/** O corpo do contrato agrupado por cláusula, com o texto editável (para ajustes rápidos antes de gerar) */
function TextoClausulas({ contrato: c, onContrato }: { contrato: Contrato; onContrato: (c: Contrato) => void }) {
  const [aberta, setAberta] = useState<number | null>(null);
  const grupos = useMemo(() => {
    const g: { titulo: string; indices: number[] }[] = [];
    c.blocos.forEach((b, i) => {
      if (b.tipo === "clausula" || !g.length) g.push({ titulo: b.tipo === "clausula" ? txt(b.texto) : "(antes da 1ª cláusula)", indices: [] });
      g[g.length - 1].indices.push(i);
    });
    return g;
  }, [c.blocos]);
  return (
    <Secao titulo={`Texto das cláusulas (${grupos.length})`}>
      <p className="mb-2 text-[11px] text-slate-500">Use <code>**negrito**</code> e <code>[[…]]</code> para o que sai em amarelo. Preâmbulo, título e assinaturas saem do cadastro da unidade.</p>
      <ul className="divide-y divide-slate-100 text-xs">
        {grupos.map((g, k) => (
          <li key={k} className="py-1">
            <button className="w-full text-left font-semibold text-slate-800 hover:text-sky-700" onClick={() => setAberta(aberta === k ? null : k)}>{aberta === k ? "▾" : "▸"} {g.titulo.replace(/\*\*/g, "")}</button>
            {aberta === k && (
              <div className="mt-2 space-y-2">
                {g.indices.map((i) => {
                  const b = c.blocos[i];
                  if (b.tipo === "item" || b.tipo === "linha" || b.tipo === "clausula") {
                    return <textarea key={i} className="min-h-[52px] w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-[11px]" style={{ marginLeft: (b.nivel ?? 0) * 12 }}
                      value={txt(b.texto)} onChange={(e) => onContrato(mudarBloco(c, i, { texto: e.target.value }))} />;
                  }
                  if (b.tipo === "tabela") return <p key={i} className="rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">[tabela: {(b.colunas ?? []).join(" | ")} — {b.linhas?.length ?? 0} linha(s)]</p>;
                  if (b.tipo === "reajuste") return <p key={i} className="rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">[reajuste: remissão, data do orçamento e índice — campos acima]</p>;
                  return <p key={i} className="rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">[dotação orçamentária — campos acima]</p>;
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Secao>
  );
}
