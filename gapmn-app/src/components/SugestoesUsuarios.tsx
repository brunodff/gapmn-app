import { useEffect, useMemo, useState } from "react";
import { listarSugestoes, marcarSugestao, SITUACOES, type Situacao, type Sugestao } from "../lib/sugestoes";

const COR: Record<Situacao, string> = {
  nova: "bg-sky-100 text-sky-800", lida: "bg-slate-100 text-slate-700", em_andamento: "bg-amber-100 text-amber-800",
  feita: "bg-emerald-100 text-emerald-700", descartada: "bg-slate-100 text-slate-400",
};
const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Sugestões e melhorias escritas pelos usuários no menu lateral: só ADMIN e DEV (o banco também só deixa eles lerem). */
export default function SugestoesUsuarios({ usuario, aoMudar }: { usuario: string; aoMudar?: () => void }) {
  const [lista, setLista] = useState<Sugestao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Situacao | "abertas" | "todas">("abertas");
  const [busca, setBusca] = useState("");
  const [salvando, setSalvando] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let vivo = true;
    listarSugestoes()
      .then((l) => { if (vivo) { setLista(l); setErro(null); } })
      .catch((e) => { if (vivo) { setErro(e instanceof Error ? e.message : String(e)); setLista([]); } });
    return () => { vivo = false; };
  }, [recarga]);

  const contagem = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of lista ?? []) m.set(s.situacao, (m.get(s.situacao) ?? 0) + 1);
    return m;
  }, [lista]);
  const abertas = (lista ?? []).filter((s) => s.situacao !== "feita" && s.situacao !== "descartada").length;
  const visiveis = (lista ?? []).filter((s) =>
    (filtro === "todas" || (filtro === "abertas" ? s.situacao !== "feita" && s.situacao !== "descartada" : s.situacao === filtro))
    && (!busca.trim() || sem(`${s.texto} ${s.autor_nome ?? ""} ${s.autor_setor ?? ""} ${s.tela ?? ""}`).includes(sem(busca.trim()))));

  async function marcar(s: Sugestao, situacao: Situacao) {
    setSalvando(s.id);
    try {
      await marcarSugestao(s.id, situacao, usuario);
      setLista((l) => (l ?? []).map((x) => (x.id === s.id ? { ...x, situacao, atualizado_em: new Date().toISOString(), atualizado_por: usuario } : x)));
      aoMudar?.();
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setSalvando(null); }
  }

  const chip = (ativo: boolean) => `rounded-full border px-3 py-1 text-xs ${ativo ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-800">Sugestões dos usuários</h1>
          <p className="text-xs text-slate-500">O que os usuários escreveram no campo "Sugestões e melhorias" do menu lateral. Só ADMIN e DEV veem esta tela.</p>
        </div>
        <button onClick={() => setRecarga((n) => n + 1)} className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">↻ Atualizar</button>
      </div>
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</div>}

      <div className="flex flex-wrap items-center gap-2">
        <button className={chip(filtro === "abertas")} onClick={() => setFiltro("abertas")}>Em aberto ({abertas})</button>
        {SITUACOES.map(([k, nome]) => !!contagem.get(k) && (
          <button key={k} className={chip(filtro === k)} onClick={() => setFiltro(k)}>{nome} ({contagem.get(k)})</button>
        ))}
        <button className={chip(filtro === "todas")} onClick={() => setFiltro("todas")}>Todas ({lista?.length ?? 0})</button>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar no texto, nome ou setor…"
          className="ml-auto w-64 rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:ring-1 focus:ring-sky-300" />
      </div>

      {lista === null && <p className="text-xs text-slate-500">Carregando…</p>}
      {lista !== null && !visiveis.length && !erro && <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">Nenhuma sugestão neste filtro.</p>}
      <ul className="space-y-2">
        {visiveis.map((s) => (
          <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span className={`rounded-full px-2 py-0.5 font-semibold ${COR[s.situacao]}`}>{SITUACOES.find(([k]) => k === s.situacao)?.[1]}</span>
              <b className="text-slate-700">{s.autor_nome || "—"}</b>
              {s.autor_setor && <span>· {s.autor_setor}</span>}
              {s.autor_email && <a className="text-sky-700 hover:underline" href={`mailto:${s.autor_email}`}>· {s.autor_email}</a>}
              <span>· {new Date(s.criado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
              {s.tela && <span>· escrita na tela {s.tela}</span>}
              <select value={s.situacao} disabled={salvando === s.id} onChange={(e) => void marcar(s, e.target.value as Situacao)}
                className="ml-auto rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-sky-300">
                {SITUACOES.map(([k, nome]) => <option key={k} value={k}>{nome}</option>)}
              </select>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{s.texto}</p>
            {s.atualizado_em && <p className="mt-1 text-[10.5px] text-slate-400">marcada por {s.atualizado_por ?? "—"} em {new Date(s.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
