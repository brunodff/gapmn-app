import { useMemo, useState } from "react";
import { painel, dataBaseDe, isoDaVigencia, ROTULOS, CORES, type NivelAtraso, type StatusReajuste } from "../../lib/apostilamento/painel";
import type { ContratoScon } from "../../lib/apostilamento/cadastro";
import { contarTipos, tipoDoContrato, TIPOS_CONTRATO, type TipoContrato } from "../../lib/contratos/tipoContrato";
import { daUg, opcoesUg } from "../../lib/contratos/filtroUg";
import { useFiltroUg } from "../../lib/contratos/useFiltroUg";
import FiltroUg from "../contratos/FiltroUg";

export type Cadastro = {
  numero_contrato: string; data_base: string | null; reajustes_aplicados: number; dedicacao_exclusiva: boolean; atualizado_em: string | null;
  /** índice do cadastro (INCC: janela e divulgação da FGV, revisão 11) */
  indice?: string | null;
  /** quem salvou por último (revisão 7) */
  atualizado_nome?: string | null;
  situacao_cadastro?: string | null; pendencias?: string[] | null; carga_em?: string | null; fora?: boolean | null;
  /** motivo da carga do SILOMS para não haver reajuste por índice (adesão, credenciamento) */
  nao_aplicavel?: string | null;
  /** fim da vigência no SILOMS (carga, dd/mm/aaaa): vale mais que o data_final do contratos_scon */
  vig_siloms?: string | null;
};

type Props = {
  /** ugr = UG responsável no SILOMS (filtro por UG, 07/12/2026) */
  contratos: (ContratoScon & { status: string | null; ugr?: string | null })[];
  cadastros: Map<string, Cadastro>;
  diasAlerta: number;
  aoAbrir: (numero: string) => void;
};

const ORDEM_FILTRO: StatusReajuste[] = ["VERMELHO", "AGUARDANDO_INDICE", "AMARELO", "VERDE", "SEM_DATA_BASE", "VIGENCIA_ENCERRADA", "NAO_SE_APLICA"];
/** Retroativo (10/12/2026): vermelho com 6 meses ou mais, âmbar com 3 a 5, azul com 1 a 2 */
const ESTILO_ATRASO: Record<Exclude<NivelAtraso, "">, string> = {
  ALTO: "bg-red-100 text-red-800", MEDIO: "bg-amber-100 text-amber-800", BAIXO: "bg-blue-100 text-blue-900",
};
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Painel da SCON: cada contrato com a cor do reajuste (regra do painel_reajustes.py da SCON). */
export default function PainelReajustes({ contratos, cadastros, diasAlerta, aoAbrir }: Props) {
  const [filtro, setFiltro] = useState<StatusReajuste | "TODOS" | "PRONTOS">("TODOS");
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<TipoContrato | "TODOS">("TODOS");
  // filtro por UG (fiscais): vale antes dos outros filtros e das contagens; fica guardado no navegador
  const [ug, setUg] = useFiltroUg();
  const opUg = useMemo(() => opcoesUg(contratos.map((c) => c.ugr)), [contratos]);
  const daUgSel = useMemo(() => contratos.filter((c) => daUg(c.ugr, ug)), [contratos, ug]);
  const contagemTipos = useMemo(() => contarTipos(daUgSel.map((c) => c.numero_contrato)), [daUgSel]);

  const linhas = useMemo(() => {
    const doTipo = tipo === "TODOS" ? daUgSel : daUgSel.filter((c) => tipoDoContrato(c.numero_contrato) === tipo);
    const porNumero = new Map(doTipo.map((c) => [c.numero_contrato, c]));
    const entrada = doTipo.map((c) => {
      const cad = cadastros.get(c.numero_contrato);
      return {
        contrato: c.numero_contrato,
        data_base: cad?.data_base || dataBaseDe(c.data_orcamento),
        reajustes_aplicados: cad?.reajustes_aplicados ?? 0,
        dedicacao_exclusiva: cad?.dedicacao_exclusiva ?? false,
        nao_aplicavel: cad?.nao_aplicavel ?? null,
        // como o painel da SCON: o fim da vigência no SILOMS (a carga traz também os encerrados)
        vigencia_fim: isoDaVigencia(cad?.vig_siloms) ?? c.data_final,
        indice: cad?.indice ?? null,
      };
    });
    return painel(entrada, undefined, diasAlerta).map((l) => ({ ...l, c: porNumero.get(l.contrato)!, cad: cadastros.get(l.contrato), data_base: entrada.find((e) => e.contrato === l.contrato)?.data_base ?? null }));
  }, [daUgSel, cadastros, diasAlerta, tipo]);

  const contagem = useMemo(() => {
    const m = new Map<StatusReajuste, number>();
    for (const l of linhas) m.set(l.status, (m.get(l.status) ?? 0) + 1);
    return m;
  }, [linhas]);

  // reajuste devido e cadastro completo: dá para gerar os documentos agora
  const pronto = (l: (typeof linhas)[number]) => l.status === "VERMELHO" && l.cad?.situacao_cadastro === "COMPLETO";
  const nProntos = linhas.filter(pronto).length;
  const visiveis = linhas.filter((l) => (filtro === "TODOS" || (filtro === "PRONTOS" ? pronto(l) : l.status === filtro))
    && (!busca.trim() || norm(`${l.contrato} ${l.c.fornecedor ?? ""} ${l.c.descricao ?? ""} ${l.c.ugr ?? ""}`).includes(norm(busca))));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setFiltro("TODOS")} className={`rounded-full border px-3 py-1 text-xs ${filtro === "TODOS" ? "bg-slate-800 text-white border-slate-800" : "bg-white border-slate-200 text-slate-600"}`}>
          Todos ({linhas.length})
        </button>
        {!!nProntos && (
          <button onClick={() => setFiltro("PRONTOS")}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${filtro === "PRONTOS" ? "bg-slate-800 text-white border-slate-800" : "border-emerald-300 bg-emerald-50 text-emerald-700"}`}>
            ✓ Prontos para gerar ({nProntos})
          </button>
        )}
        {ORDEM_FILTRO.filter((s) => contagem.get(s)).map((s) => (
          <button key={s} onClick={() => setFiltro(s)} style={filtro === s ? undefined : { background: CORES[s], color: "#1e293b" }}
            className={`rounded-full border px-3 py-1 text-xs ${filtro === s ? "bg-slate-800 text-white border-slate-800" : "border-transparent"}`}>
            {ROTULOS[s]} ({contagem.get(s)})
          </button>
        ))}
        <FiltroUg className="ml-auto" valor={ug} opcoes={opUg} total={contratos.length} onChange={setUg} />
        <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoContrato | "TODOS")} title="Tipo do contrato (começo do número no SILOMS)"
          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:ring-1 focus:ring-sky-300">
          <option value="TODOS">Todos os tipos ({daUgSel.length})</option>
          {TIPOS_CONTRATO.filter((t) => contagemTipos.get(t.tipo)).map((t) => (
            <option key={t.tipo} value={t.tipo}>{t.rotulo} ({contagemTipos.get(t.tipo)})</option>
          ))}
          {!!contagemTipos.get("OUTRO") && <option value="OUTRO">Sem tipo no número ({contagemTipos.get("OUTRO")})</option>}
        </select>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar contrato, empresa ou objeto…"
          className="w-72 rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:ring-1 focus:ring-sky-300" />
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 text-left">Situação</th>
              <th className="px-3 py-2 text-left">Contrato</th>
              <th className="px-3 py-2 text-left">UG</th>
              <th className="px-3 py-2 text-left">Empresa</th>
              <th className="px-3 py-2 text-left">Data do orçamento</th>
              <th className="px-3 py-2 text-left">Reajustes devidos</th>
              <th className="px-3 py-2 text-left" title="Meses em que o preço já devia estar reajustado">Retroativo</th>
              <th className="px-3 py-2 text-left">Próximos efeitos</th>
              <th className="px-3 py-2 text-left">Cadastro</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {visiveis.map((l) => (
              <tr key={l.contrato} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2"><span className="rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap" style={{ background: l.cor, color: "#1e293b" }}>{ROTULOS[l.status]}</span></td>
                <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{l.contrato}</td>
                <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{l.c.ugr ?? "–"}</td>
                <td className="px-3 py-2 text-slate-600 max-w-[260px] truncate" title={l.c.fornecedor ?? ""}>{l.c.fornecedor ?? "–"}</td>
                <td className="px-3 py-2 text-slate-600">{l.data_base ?? "–"}</td>
                <td className="px-3 py-2 text-slate-600">
                  {l.reajustes_devidos.length
                    ? l.reajustes_devidos.map((d) => `${d.n}º (${d.periodo}${d.indice_divulgado ? "" : " — índice não saiu"})`).join("; ")
                    : l.motivo ?? "–"}
                </td>
                <td className="px-3 py-2 whitespace-nowrap" data-teste="retroativo">
                  {l.meses_atraso > 0 && l.nivel_atraso
                    ? <span className={`rounded-md px-2 py-0.5 font-semibold ${ESTILO_ATRASO[l.nivel_atraso]}`}>{l.meses_atraso} {l.meses_atraso === 1 ? "mês" : "meses"}</span>
                    : <span className="text-slate-400">—</span>}
                  {l.efeitos_desde && <div className="text-[10.5px] text-slate-500">desde {l.efeitos_desde}</div>}
                </td>
                <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{l.proximo_efeitos ? `${l.proximo_efeitos} (${l.dias_para_proximo} d)` : "–"}</td>
                <td className="px-3 py-2 whitespace-nowrap"><Situacao cad={l.cad} />
                  {l.cad?.atualizado_em && <div className="text-[10.5px] text-slate-400">salvo por {l.cad.atualizado_nome ?? "—"} em {new Date(l.cad.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</div>}</td>
                <td className="px-3 py-2 text-right">
                  <button onClick={() => aoAbrir(l.contrato)} className="rounded-lg border border-sky-200 text-sky-700 hover:bg-sky-50 px-2 py-1">Abrir</button>
                </td>
              </tr>
            ))}
            {!visiveis.length && <tr><td colSpan={10} className="px-3 py-6 text-center text-slate-400">{ug ? `Nenhum contrato da UG ${ug} neste filtro.` : "Nenhum contrato neste filtro."}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-400">
        Reajuste devido a cada 12 meses contados da data do orçamento. Os efeitos financeiros começam no dia 1º do mês seguinte ao fim do
        período de 12 meses (IPCA, orçamento 07/2024: efeitos em 01/07/2025; INCC, orçamento 12/2023: efeitos em 01/01/2025). Retroativo =
        meses em que o preço já devia estar reajustado. O índice do mês final sai até o dia 12 do mês seguinte. Ficam fora desta automação os contratos com dedicação exclusiva de mão de obra (repactuação) e os que a carga do SILOMS
        marca sem reajuste por índice (adesão com tarifa regulada, credenciamento com tabela). INCC: o índice vem da tabela anual da FGV.
      </p>
    </div>
  );
}

/** Situação do cadastro do reajuste: completo para gerar, pendências (com a lista no título) ou não iniciado */
function Situacao({ cad }: { cad: Cadastro | undefined }) {
  if (!cad) return <span className="text-slate-400">não iniciado</span>;
  const quando = cad.atualizado_em ? new Date(cad.atualizado_em).toLocaleDateString("pt-BR") : "";
  const pend = cad.pendencias ?? [];
  if (cad.situacao_cadastro === "COMPLETO") return <span className="text-emerald-700" title={`Atualizado em ${quando}`}>✓ completo</span>;
  if (cad.situacao_cadastro === "PENDENTE") {
    return <span className="text-amber-700 cursor-help" title={pend.join("\n")}>⚠ {pend.length} pendência{pend.length === 1 ? "" : "s"}{cad.fora ? " · fora da carga" : ""}</span>;
  }
  if (cad.situacao_cadastro === "NAO_SE_APLICA") {
    return cad.dedicacao_exclusiva || !cad.nao_aplicavel
      ? <span className="text-slate-500">repactuação</span>
      : <span className="text-slate-500 cursor-help" title={cad.nao_aplicavel}>sem reajuste por índice</span>;
  }
  return <span className="text-slate-500">{quando || "iniciado"}</span>;
}
