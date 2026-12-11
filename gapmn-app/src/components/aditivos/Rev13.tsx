import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PastaVideosEducativos } from "../TutorialAjuda";
import { videoPeloArquivo } from "../../lib/videosEducativos";
import { corDoRadar, etapaDaVez, type Calendario, type EntradaLimites, type Pendencia, type ResultadoLimites } from "../../lib/aditivos/rev13";
import { AJUDA_LISTA, chaveDaAjuda } from "../../lib/aditivos/ensino";

// Revisão 13 da SCON (10/12/2026), Termos Aditivos: calendário da prorrogação (13.1), limites do art. 125 (13.2), ajuda
// "?" da Lista (13.3), "Conferir antes de gerar" (13.5) e o radar de vencimentos da tela inicial (13.1).

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number, casas = 2) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
const COR_SITUACAO: Record<string, string> = {
  atrasada: "bg-red-100 text-red-800", hoje: "bg-amber-100 text-amber-900", "próxima": "bg-amber-50 text-amber-800", "em dia": "bg-emerald-50 text-emerald-800",
};

/** 13.1 – faixa "Calendário" no topo do aditivo com prorrogação */
export function FaixaCalendario({ cal, cju, ficha }: { cal: Calendario; cju: boolean; ficha: boolean }) {
  const [aberto, setAberto] = useState(true);
  const vez = etapaDaVez(cal);
  const cor = corDoRadar(cal);
  const borda = cor === "vermelho" ? "border-red-200 bg-red-50" : cor === "amarelo" ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50";
  return (
    <section className={`rounded-xl border p-3 ${borda}`} data-teste="calendario-prorrogacao">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong className="text-sm text-slate-800">📅 Calendário da prorrogação</strong>
        <span className="text-slate-600">fim da vigência {cal.fim_vigencia} · {cal.dias_restantes >= 0 ? `faltam ${cal.dias_restantes} dias` : `encerrada há ${-cal.dias_restantes} dias`}</span>
        {vez && cal.dias_restantes >= 0 && <span className={`rounded-full px-2 py-0.5 font-semibold ${COR_SITUACAO[vez.situacao]}`}>agora: {vez.etapa.toLowerCase()} (até {vez.data_limite})</span>}
        <button className="ml-auto text-[11px] text-sky-700 underline" onClick={() => setAberto(!aberto)}>{aberto ? "recolher" : "ver as etapas"}</button>
      </div>
      {cal.alerta && <p className="mt-1 text-xs font-semibold text-slate-800">{cal.alerta}</p>}
      {aberto && (
        <ol className="mt-2 grid gap-1 text-[11.5px] sm:grid-cols-2">
          {cal.etapas.map((e) => (
            <li key={e.chave} className="flex items-start gap-2 rounded-md bg-white/70 px-2 py-1">
              <span className="w-[74px] shrink-0 font-mono text-slate-600">{e.data_limite}</span>
              <span className="flex-1 text-slate-700">{e.etapa} <span className="text-slate-400">· D-{e.dias_antes} · {e.responsavel}</span></span>
              <span className={`shrink-0 rounded px-1.5 font-semibold ${COR_SITUACAO[e.situacao]}`}>{e.situacao}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-1 text-[10.5px] text-slate-500">
        Prazos sugeridos pela SCON, não prazos legais. {cju ? "Com alteração sem parecer referencial: envio à CJU." : "Com parecer referencial: atestado de adequação."}
        {ficha ? " Acima de R$ 1 milhão: Ficha de Autorização." : ""} Termo aditivo assinado depois do fim da vigência é nulo (RADA-e Manual I, 4.2.14).
      </p>
    </section>
  );
}

/** 13.2 – quadro "Limites do art. 125": histórico editável, base atualizada, % acumulados e situação da proposta */
export function LimitesArt125({ entrada, resultados, onChange, temAcrescimo, temSupressao, obra }: {
  entrada: EntradaLimites; resultados: ResultadoLimites[]; onChange: (e: EntradaLimites) => void;
  temAcrescimo: boolean; temSupressao: boolean; obra: boolean;
}) {
  const alt = entrada.alteracoes ?? [];
  const rea = entrada.reajustes ?? [];
  const resultado = resultados[0] ?? null;
  const ed = "rounded border border-slate-200 bg-white px-1.5 py-1 text-xs outline-none focus:ring-1 focus:ring-sky-300";
  const num = (s: string) => { const n = Number(s.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && s.trim() ? n : null; };
  return (
    <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-xs" data-teste="limites-art125">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <strong className="text-slate-800">Limites do art. 125 (Lei 14.133/2021)</strong>
        <span className="text-[11px] text-slate-500">acréscimos e supressões somados separadamente, sem compensar um com o outro (TCU, Acórdão 749/2010-Plenário)</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block"><span className="mb-0.5 block text-[11px] font-medium text-slate-600">Valor inicial do contrato (R$)</span>
          <input className={`${ed} w-full`} value={entrada.valor_inicial == null ? "" : String(entrada.valor_inicial).replace(".", ",")} onChange={(ev) => onChange({ ...entrada, valor_inicial: num(ev.target.value) })} /></label>
        <label className="mt-4 flex items-center gap-1.5"><input type="checkbox" checked={!!entrada.reforma} onChange={(ev) => onChange({ ...entrada, reforma: ev.target.checked })} />
          reforma de edifício ou equipamento (acréscimo até 50%)</label>
      </div>
      <div className="mt-2">
        <div className="mb-1 text-[11px] font-medium text-slate-600">Reajustes já aplicados (atualizam a base)</div>
        {rea.map((r, i) => (
          <div key={i} className="mb-1 flex gap-1.5">
            <input className={`${ed} w-32`} placeholder="efeitos dd/mm/aaaa" value={r.efeitos} onChange={(ev) => onChange({ ...entrada, reajustes: rea.map((x, j) => (j === i ? { ...x, efeitos: ev.target.value } : x)) })} />
            <input className={`${ed} w-28`} placeholder="percentual" value={r.percentual == null ? "" : String(r.percentual)} onChange={(ev) => onChange({ ...entrada, reajustes: rea.map((x, j) => (j === i ? { ...x, percentual: ev.target.value } : x)) })} />
            <button className="text-red-600" title="tirar" onClick={() => onChange({ ...entrada, reajustes: rea.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button className="text-[11px] text-sky-700 underline" onClick={() => onChange({ ...entrada, reajustes: [...rea, { efeitos: "", percentual: "" }] })}>+ reajuste</button>
      </div>
      <div className="mt-2">
        <div className="mb-1 text-[11px] font-medium text-slate-600">Acréscimos e supressões anteriores (TAs do SILOMS / Contratos.gov.br)</div>
        {alt.map((a, i) => {
          const h = resultado?.historico.find((x) => x.data === a.data && x.valor === a.valor && x.tipo === a.tipo);
          const set = (p: Partial<typeof a>) => onChange({ ...entrada, alteracoes: alt.map((x, j) => (j === i ? { ...x, ...p } : x)) });
          return (
            <div key={i} className="mb-1 flex flex-wrap items-center gap-1.5">
              <select className={`${ed} w-28`} value={a.tipo} onChange={(ev) => set({ tipo: ev.target.value as "acrescimo" | "supressao" })}><option value="acrescimo">acréscimo</option><option value="supressao">supressão</option></select>
              <input className={`${ed} w-28`} placeholder="valor (R$)" value={a.valor == null ? "" : String(a.valor).replace(".", ",")} onChange={(ev) => set({ valor: num(ev.target.value) })} />
              <input className={`${ed} w-28`} placeholder="data dd/mm/aaaa" value={a.data} onChange={(ev) => set({ data: ev.target.value })} />
              <input className={`${ed} w-40`} placeholder="documento (1º TA…)" value={a.documento ?? ""} onChange={(ev) => set({ documento: ev.target.value })} />
              <label className="flex items-center gap-1 text-[11px]" title="Alteração que não foi levada para o período atual (decisão da SCON)"><input type="checkbox" checked={a.replicado === false} onChange={(ev) => set({ replicado: ev.target.checked ? false : undefined })} /> não replicada na prorrogação</label>
              {h?.percentual != null && <span className="text-slate-500">{pct(h.percentual, 4)} de {brl(h.base!)}</span>}
              {h?.obs && <span className="text-amber-700">{h.obs}</span>}
              <button className="text-red-600" title="tirar" onClick={() => onChange({ ...entrada, alteracoes: alt.filter((_, j) => j !== i) })}>✕</button>
            </div>
          );
        })}
        <button className="text-[11px] text-sky-700 underline" onClick={() => onChange({ ...entrada, alteracoes: [...alt, { tipo: "acrescimo", valor: null, data: "" }] })}>+ alteração anterior</button>
      </div>
      {resultado ? (
        <div className="mt-2 grid gap-1 rounded-md bg-white p-2 sm:grid-cols-2">
          <div>Base atualizada hoje: <b>{brl(resultado.base_atual)}</b></div>
          <div>Acréscimos: <b>{pct(resultado.acrescimos_pct, 4)}</b> de {pct(resultado.limite_acrescimo_pct, 0)} · margem <b>{brl(resultado.margem_acrescimo)}</b></div>
          <div />
          <div>Supressões: <b>{pct(resultado.supressoes_pct, 4)}</b> de 25% · margem <b>{brl(resultado.margem_supressao_unilateral)}</b></div>
          {resultados.map((r) => r.proposta && (
            <div key={r.proposta.tipo} className={`sm:col-span-2 rounded px-2 py-1 font-semibold ${r.proposta.dentro_do_limite ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`} data-teste="situacao-proposta">
              {r.proposta.dentro_do_limite ? "✓ Cabe" : "✖ Não cabe"}: {r.proposta.tipo === "acrescimo" ? "acréscimo" : "supressão"} de {brl(r.proposta.valor)} = {pct(r.proposta.percentual, 4)} da base · {r.proposta.motivo}.
            </div>
          ))}
        </div>
      ) : <p className="mt-2 text-amber-700">Informe o valor inicial do contrato para calcular os limites.</p>}
      <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
        <li>Os limites valem para alterações unilaterais e consensuais, quantitativas e qualitativas (TCU, Acórdão 1.753/2026-Plenário).</li>
        {temSupressao && <li>Supressão acima de 25%: só por acordo com a contratada, fundamentada (RADA-e Manual I, 4.2.17) – vai à CJU.</li>}
        {temAcrescimo && <li>Acréscimo acima do limite: em regra vedado; exceção rara, por acordo, necessária para concluir o objeto – sempre CJU.</li>}
        {obra && <li className="font-semibold text-amber-800">Obras e serviços de engenharia: o aditivo não pode reduzir o desconto global da licitação (art. 128; TCU, Acórdão 2.638/2026-Plenário).</li>}
      </ul>
    </div>
  );
}

/** 13.3 – "?" ao lado do item da Lista (ou da seção): o que é, por que existe, onde conseguir, base legal e o vídeo */
export function AjudaItem({ chave, direita }: { chave: string; direita?: boolean }) {
  const k = chaveDaAjuda(chave);
  const a = k ? AJUDA_LISTA[k] : null;
  const [aberto, setAberto] = useState(false);
  const [video, setVideo] = useState<{ id: string; inicio: number } | null>(null);
  const caixa = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (ev: MouseEvent) => { if (!caixa.current?.contains(ev.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);
  if (!a) return null;
  const v = a.video ? videoPeloArquivo(a.video[0]) : null;
  return (
    <span ref={caixa} className="relative inline-block">
      <button type="button" aria-label={`Ajuda: ${a.titulo}`} data-teste={`ajuda-${chave}`} onClick={() => setAberto(!aberto)}
        className="ml-1 h-4 w-4 rounded-full border border-sky-300 bg-sky-50 text-[10px] font-bold leading-[14px] text-sky-700 hover:bg-sky-100">?</button>
      {aberto && (
        <span role="tooltip" className={`absolute ${direita ? "right-0" : "left-0"} top-5 z-40 block w-80 rounded-lg border border-slate-200 bg-white p-3 text-left text-[11.5px] font-normal leading-snug text-slate-700 shadow-xl`} data-teste="balao-ajuda">
          <b className="block text-slate-800">{a.titulo}</b>
          {a.o_que && <span className="mt-1 block"><b>O que é:</b> {a.o_que}</span>}
          {a.por_que && <span className="mt-1 block"><b>Por que existe:</b> {a.por_que}</span>}
          {a.onde && <span className="mt-1 block"><b>Onde conseguir:</b> {a.onde}</span>}
          {a.base && <span className="mt-1 block text-slate-500"><b>Base:</b> {a.base}</span>}
          {v && <button type="button" className="mt-2 rounded-md bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-500" data-teste="ver-no-video"
            onClick={() => { setVideo({ id: v.id, inicio: a.video![1] }); setAberto(false); }}>▶ ver no vídeo</button>}
        </span>
      )}
      {video && <PastaVideosEducativos temaInicial="Termos Aditivos" inicial={video.id} inicio={video.inicio} aoFechar={() => setVideo(null)} />}
    </span>
  );
}

/** 13.5 – janela "Conferir antes de gerar": pendências em 🔴/🟡 com link para a seção; só avisa (dá para gerar assim mesmo) */
export function ConferirAntesDeGerar({ assinatura, pendencias, onIr, onGerar, onFechar }: {
  assinatura: string; pendencias: Pendencia[]; onIr: (secao: string) => void; onGerar: () => void; onFechar: () => void;
}) {
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = (ev: KeyboardEvent) => { if (ev.key === "Escape") onFechar(); };
    document.addEventListener("keydown", t);
    fechar.current?.focus();
    return () => document.removeEventListener("keydown", t);
  }, [onFechar]);
  const vermelhas = pendencias.filter((p) => p.cor === "vermelho").length;
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4" onClick={onFechar}>
      <div role="dialog" aria-modal="true" aria-label="Conferir antes de gerar" data-teste="conferir-antes" onClick={(ev) => ev.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-white p-4 shadow-2xl">
        <div className="mb-2 flex items-start gap-2">
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-800">Conferir antes de gerar</h3>
            <p className="text-xs text-slate-500">Assinatura prevista em <b>{assinatura}</b>. {vermelhas ? `${vermelhas} pendência(s) em vermelho podem derrubar o aditivo.` : "Só pontos de atenção."}</p>
          </div>
          <button ref={fechar} className="rounded-lg border border-slate-200 px-2 text-slate-500" aria-label="Fechar" onClick={onFechar}>✕</button>
        </div>
        <ul className="max-h-[50vh] space-y-1 overflow-y-auto text-xs">
          {pendencias.map((p, i) => (
            <li key={i} className={`flex items-start gap-2 rounded-md border px-2 py-1 ${p.cor === "vermelho" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
              <span>{p.cor === "vermelho" ? "🔴" : "🟡"}</span><span className="flex-1">{p.texto}</span>
              <button className="shrink-0 text-[11px] text-sky-700 underline" onClick={() => onIr(p.secao)}>ir para a seção</button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50" onClick={onFechar}>Voltar e corrigir</button>
          <button className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600" data-teste="gerar-assim-mesmo" onClick={onGerar}>Gerar assim mesmo</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export interface LinhaRadar { numero_contrato: string; contrato: string; empresa: string; om: string; vigencia_fim: string; cal: Calendario; aditivo: string | null }
/** 13.1 – "Radar – contratos que vencem nos próximos 150 dias" (tela inicial de Termos Aditivos) */
export function Radar({ linhas, ocupado, onIniciar, onAbrir }: { linhas: LinhaRadar[]; ocupado: string | null; onIniciar: (numero: string) => void; onAbrir: (id: string) => void }) {
  const [todos, setTodos] = useState(false);
  const vis = todos ? linhas : linhas.slice(0, 8);
  const ponto = { vermelho: "bg-red-500", amarelo: "bg-amber-400", verde: "bg-emerald-500" } as const;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-teste="radar">
      <h3 className="mb-1 text-sm font-semibold text-slate-800">Radar – contratos que vencem nos próximos 150 dias <span className="font-normal text-slate-500">({linhas.length})</span></h3>
      <p className="mb-2 text-[11px] text-slate-500">Cor pela etapa do calendário da prorrogação: vermelho = etapa atrasada ou menos de 30 dias; amarelo = etapa vence em até 7 dias; verde = em dia.</p>
      {!linhas.length && <p className="text-xs text-slate-500">Nenhum contrato vence nos próximos 150 dias.</p>}
      {!!linhas.length && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="text-[10.5px] uppercase text-slate-500"><tr><th className="p-1.5" /><th className="p-1.5">Contrato</th><th className="p-1.5">Empresa</th><th className="p-1.5">OM</th><th className="p-1.5">Fim da vigência</th><th className="p-1.5">Etapa da vez</th><th className="p-1.5" /></tr></thead>
            <tbody>
              {vis.map((l) => {
                const cor = corDoRadar(l.cal);
                const vez = etapaDaVez(l.cal);
                return (
                  <tr key={l.numero_contrato} className="border-t border-slate-100" data-teste="linha-radar">
                    <td className="p-1.5"><span className={`inline-block h-2.5 w-2.5 rounded-full ${ponto[cor]}`} title={cor} data-cor={cor} /></td>
                    <td className="p-1.5 font-semibold text-slate-800 whitespace-nowrap">{l.contrato}</td>
                    <td className="max-w-[240px] truncate p-1.5 text-slate-600" title={l.empresa}>{l.empresa}</td>
                    <td className="p-1.5 text-slate-600">{l.om || "—"}</td>
                    <td className="p-1.5 whitespace-nowrap text-slate-700">{l.vigencia_fim} <span className={l.cal.dias_restantes < 30 ? "font-semibold text-red-700" : "text-slate-500"}>(faltam {l.cal.dias_restantes} d)</span></td>
                    <td className="p-1.5 text-slate-600">{vez ? <><span className={`rounded px-1 font-semibold ${COR_SITUACAO[vez.situacao]}`}>{vez.situacao}</span> {vez.etapa} (até {vez.data_limite})</> : "—"}</td>
                    <td className="p-1.5 text-right">
                      {l.aditivo
                        ? <button className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs hover:bg-slate-50" onClick={() => onAbrir(l.aditivo!)}>Abrir</button>
                        : <button className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs text-sky-700 hover:bg-sky-50 disabled:opacity-50" disabled={!!ocupado} onClick={() => onIniciar(l.numero_contrato)}>{ocupado === l.numero_contrato ? "Abrindo…" : "Iniciar aditivo"}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {linhas.length > 8 && <button className="mt-1 text-[11px] text-sky-700 underline" onClick={() => setTodos(!todos)}>{todos ? "mostrar só os 8 primeiros" : `ver os ${linhas.length}`}</button>}
    </section>
  );
}
