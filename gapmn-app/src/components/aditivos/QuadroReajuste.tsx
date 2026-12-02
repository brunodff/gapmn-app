// Quadro do reajuste na seção 1 do aditivo (revisão 10 da SCON, seção 9.3): somente leitura, com o cadastro do contrato
// na aba Reajustes (fonte única, revisão 8). O bloco vem do reajuste_vinculo.py do kit; para corrigir, "Abrir no
// Reajustes" e, ao voltar, "↻ Atualizar".
import type { ReactNode } from "react";
import { brl } from "../../lib/aditivos/regras";
import type { ReajusteAditivo } from "../../lib/aditivos/tipos";

const botao = "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
/** 5.35117 → "5,351170%" (o cadastro guarda o percentual com 6 casas); texto vem como está */
const pct = (p: string | number | null | undefined) => (p == null || p === "" ? null : typeof p === "number" ? `${p.toFixed(6).replace(".", ",")}%` : String(p));

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-2 sm:grid-cols-[13rem_1fr]">
      <span className="text-slate-500">{rotulo}</span>
      <span className="text-slate-800">{children}</span>
    </div>
  );
}

export default function QuadroReajuste({ r, cadastro, dataRef, demo, ocupado, onAtualizar, onAbrir }: {
  r: ReajusteAditivo;
  /** quem salvou o cadastro dos Reajustes por último (agora) */
  cadastro: { atualizado_nome: string | null; atualizado_em: string | null } | null;
  /** data de referência de agora (início do novo período ou hoje) */
  dataRef: string;
  demo: boolean; ocupado: boolean; onAtualizar: () => void; onAbrir: () => void;
}) {
  const manual = r.origem !== "reajustes";
  const lido = !manual && !!r.lido_em;
  const pedidos = (r.periodos ?? []).filter((p) => p.situacao !== "já aplicado");
  const comPrint = pedidos.filter((p) => p.print).length;
  const u = r.ultimo_reajuste;
  // alterou numa aba, avisa na outra (seção 8.3): o cadastro foi salvo depois da leitura, ou a data de referência mudou
  const mudouCadastro = lido && !!cadastro?.atualizado_em && cadastro.atualizado_em !== (r.cadastro_salvo ?? null);
  const mudouRef = lido && !!r.data_referencia && r.data_referencia !== dataRef;
  return (
    <div className="ml-5 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-slate-700">Reajuste</b>
        <span className="text-slate-500">(cadastro da aba Reajustes{cadastro?.atualizado_em ? ` – salvo por ${cadastro.atualizado_nome ?? "—"} em ${quando(cadastro.atualizado_em)}` : ""})</span>
        <span className="ml-auto flex flex-wrap gap-1">
          <button type="button" className={botao} onClick={onAbrir}>Abrir no Reajustes ↗</button>
          <button type="button" className={botao} disabled={ocupado} onClick={onAtualizar}>{ocupado ? "Lendo…" : "↻ Atualizar"}</button>
        </span>
      </div>
      {mudouCadastro && <div className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">O reajuste foi alterado na aba Reajustes por <b>{cadastro?.atualizado_nome ?? "—"}</b> em {quando(cadastro!.atualizado_em!)}: clique em ↻ Atualizar.</div>}
      {mudouRef && <div className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">A data de referência mudou ({r.data_referencia} → {dataRef}, início do novo período): clique em ↻ Atualizar para ver os reajustes devidos.</div>}
      {manual
        ? <p className="text-slate-600">Reajuste digitado à mão antes da revisão 10: índice <b>{r.indice ?? "—"}</b>, percentual <b>{r.percentual ?? "—"}</b>, valor <b>{r.valor == null ? "—" : brl(r.valor)}</b>. Clique em ↻ Atualizar para trazer do cadastro dos Reajustes.</p>
        : !lido
          ? <p className="text-slate-500">{ocupado ? "Lendo o cadastro do contrato nos Reajustes…" : "Clique em ↻ Atualizar para ler o cadastro do contrato nos Reajustes."}</p>
          : <div className="space-y-0.5">
              {r.indice != null && <Linha rotulo="Índice">{r.indice}{r.fonte_indice ? <span className="text-slate-500"> – {r.fonte_indice}</span> : null}</Linha>}
              {r.indice != null && <Linha rotulo="Cláusula">{r.clausula || <span className="text-amber-700">não informada no cadastro</span>}</Linha>}
              {r.data_orcamento && <Linha rotulo="Data do orçamento">{r.data_orcamento}</Linha>}
              {u && <Linha rotulo="Último reajuste aplicado">{u.ordem}º – {u.periodo} – efeitos {u.efeitos}{u.documento ? ` – ${u.documento}` : ""}{u.assinatura ? `, assinado em ${u.assinatura}` : ""}</Linha>}
              {r.data_partida && <Linha rotulo="Data de partida deste reajuste">{r.data_partida} <span className="text-slate-500">({r.data_partida_motivo})</span></Linha>}
              {r.data_orcamento && <Linha rotulo="Reajuste(s) deste aditivo">{pedidos.length
                ? pedidos.map((p) => <div key={p.ordem}>{p.ordem}º – {p.periodo} – efeitos {p.efeitos} – {pct(p.percentual) ?? <span className="text-amber-700">sem percentual</span>} – {p.print ? "print ✓" : <span className="text-amber-700">sem print</span>}</div>)
                : "nenhum devido até a data de referência"}
                {pedidos.length > 0 && <div className="text-slate-500">prints {comPrint}/{pedidos.length}{pedidos.length > 1 && r.percentual ? ` · acumulado ${r.percentual}` : ""}</div>}</Linha>}
              {r.valor_inicial != null && <Linha rotulo="Valor inicial">{brl(r.valor_inicial)} <span className="text-slate-500">(contrato inicial; os itens partem daqui)</span></Linha>}
              {r.valor_atual != null && <Linha rotulo="Valor atual">{brl(r.valor_atual)}</Linha>}
              {r.data_orcamento && <Linha rotulo="Valor que passará a ser">{r.valor_reajustado != null && r.valor != null ? <>{brl(r.valor_reajustado)} <span className="text-slate-500">(reajuste de {brl(r.valor)})</span></> : <span className="text-amber-700">— (falta percentual)</span>}</Linha>}
              <div className="text-[11px] text-slate-500">Data de referência: {r.data_referencia} (início do novo período; sem prorrogação, o dia da leitura). Lido em {quando(r.lido_em!)}.</div>
            </div>}
      {!!r.avisos?.length && (
        <ul className="space-y-0.5">{r.avisos.map((a) => <li key={a} className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">⚠️ {a}</li>)}</ul>
      )}
      {demo && <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">Contrato com dedicação exclusiva de mão de obra: a mão de obra é repactuada (marque Repactuação); o reajuste por índice só vale para os itens que o contrato preveja (insumos/materiais) – conferir.</p>}
      <p className="text-[11px] text-slate-500">Tudo somente leitura: para corrigir, use <b>Abrir no Reajustes</b> e, ao voltar, <b>↻ Atualizar</b>.</p>
    </div>
  );
}
