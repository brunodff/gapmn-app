import { useMemo, useState } from "react";
import { GLOSSARIO, QUIZ } from "../../lib/aditivos/ensino";
import { PastaVideosEducativos } from "../TutorialAjuda";

// Página "Aprender" dos Termos Aditivos (revisão 13 da SCON, 13.6): glossário com busca e teste rápido de 10 perguntas,
// com a explicação de cada resposta e, no fim, a nota e as perguntas para rever (com a pasta de vídeos a um clique).
// Nada é gravado: o teste fica só nesta tela.

const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const botao = "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export default function Aprender({ onVoltar }: { onVoltar: () => void }) {
  const [aba, setAba] = useState<"glossario" | "teste">("glossario");
  return (
    <div className="space-y-3" data-teste="aprender">
      <div className="flex flex-wrap items-center gap-2">
        <button className={botao} onClick={onVoltar}>← Termos Aditivos</button>
        <h2 className="text-base font-bold text-slate-800">Aprender – Termos Aditivos</h2>
        <div className="ml-auto flex gap-1">
          {(["glossario", "teste"] as const).map((a) => (
            <button key={a} onClick={() => setAba(a)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${aba === a ? "border-sky-300 bg-sky-50 text-sky-800" : "border-slate-200 bg-white text-slate-600"}`}>
              {a === "glossario" ? `Glossário (${GLOSSARIO.length})` : `Teste rápido (${QUIZ.length} perguntas)`}
            </button>
          ))}
        </div>
      </div>
      {aba === "glossario" ? <Glossario /> : <Teste />}
    </div>
  );
}

function Glossario() {
  const [busca, setBusca] = useState("");
  const lista = useMemo(() => {
    const q = sem(busca.trim());
    return [...GLOSSARIO].sort((a, b) => a.termo.localeCompare(b.termo, "pt-BR"))
      .filter((t) => !q || sem(`${t.termo} ${t.definicao}`).includes(q));
  }, [busca]);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <input className="mb-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-sky-300" placeholder="Procure um termo: apostila, CJU, repactuação…"
        value={busca} onChange={(e) => setBusca(e.target.value)} data-teste="busca-glossario" />
      <dl className="grid gap-2 sm:grid-cols-2">
        {lista.map((t) => (
          <div key={t.termo} className="rounded-lg border border-slate-100 p-2" data-teste="termo">
            <dt className="text-sm font-semibold text-slate-800">{t.termo}</dt>
            <dd className="mt-0.5 text-xs text-slate-600">{t.definicao}</dd>
          </div>
        ))}
      </dl>
      {!lista.length && <p className="text-xs text-slate-500">Nenhum termo com esse texto.</p>}
    </section>
  );
}

function Teste() {
  const [respostas, setRespostas] = useState<(number | null)[]>(() => QUIZ.map(() => null));
  const [fim, setFim] = useState(false);
  const [pasta, setPasta] = useState(false);
  const acertos = respostas.filter((r, i) => r === QUIZ[i].correta).length;
  const respondidas = respostas.filter((r) => r != null).length;
  const rever = QUIZ.map((q, i) => ({ q, i })).filter(({ q, i }) => respostas[i] !== q.correta);
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {QUIZ.map((q, i) => {
        const r = respostas[i];
        return (
          <div key={i} className="rounded-lg border border-slate-100 p-3" data-teste="pergunta">
            <div className="text-sm font-semibold text-slate-800">{i + 1}. {q.pergunta}</div>
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {q.opcoes.map((o, j) => {
                const marcada = r === j;
                const cor = r == null ? "border-slate-200 hover:bg-slate-50" : j === q.correta ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : marcada ? "border-red-300 bg-red-50 text-red-700" : "border-slate-200 text-slate-400";
                return (
                  <button key={j} disabled={r != null} onClick={() => setRespostas((x) => x.map((y, k) => (k === i ? j : y)))}
                    className={`rounded-lg border px-2 py-1.5 text-left text-xs ${cor}`}>{String.fromCharCode(97 + j)}) {o}</button>
                );
              })}
            </div>
            {r != null && <p className={`mt-2 text-xs ${r === q.correta ? "text-emerald-700" : "text-red-700"}`}>{r === q.correta ? "✓ Certo." : "✖ Não."} {q.explicacao}</p>}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50" disabled={respondidas < QUIZ.length}
          onClick={() => setFim(true)} data-teste="ver-nota">Ver a nota</button>
        <span className="text-xs text-slate-500">{respondidas} de {QUIZ.length} respondidas</span>
        <button className={`${botao} ml-auto`} onClick={() => { setRespostas(QUIZ.map(() => null)); setFim(false); }}>Recomeçar</button>
      </div>
      {fim && (
        <div className={`rounded-lg border p-3 text-sm ${acertos >= 8 ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`} data-teste="nota">
          <b>Nota: {acertos} de {QUIZ.length}.</b> {acertos === QUIZ.length ? "Parabéns: você domina o básico dos aditivos." : "Reveja os pontos abaixo:"}
          {!!rever.length && (
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-700">{rever.map(({ q, i }) => <li key={i}>{i + 1}. {q.explicacao}</li>)}</ul>
          )}
          {!!rever.length && <button className={`${botao} mt-2`} onClick={() => setPasta(true)}>📁 Rever nos vídeos educativos</button>}
        </div>
      )}
      {pasta && <PastaVideosEducativos temaInicial="Termos Aditivos" aoFechar={() => setPasta(false)} />}
    </section>
  );
}
