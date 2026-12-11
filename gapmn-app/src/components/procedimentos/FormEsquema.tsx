import { CampoNumero } from "../reajustes/campos";
import { gravar, ler, type Campo, type Dados, type SecaoForm } from "../../lib/procedimentos/esquemas";

// Formulário desenhado pelo esquema da aba (lib/procedimentos/esquemas.ts): cada campo lê e grava no caminho do
// dados.json do kit. Listas viram cartões (com listas dentro, como as verbas de cada empregado).

const inp = "w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:ring-1 focus:ring-sky-300";
const COL: Record<number, string> = { 1: "", 2: "sm:col-span-2", 3: "sm:col-span-3", 4: "sm:col-span-4" };

function opcoesDe(c: Campo, d: Dados): [string, string][] { return typeof c.op === "function" ? c.op(d) : c.op ?? []; }

function Rotulo({ c }: { c: Campo }) {
  return <span className="mb-0.5 block text-[11px] font-medium text-slate-600" title={c.dica}>{c.r}{c.dica ? <span className="ml-1 cursor-help text-slate-400">ⓘ</span> : null}</span>;
}

/** Um campo; `ctx` é o objeto onde ficam o valor e a condição "se" (o dados.json ou o item da lista); `raiz` dá as opções */
function CampoForm({ c, ctx, raiz, onChange, scon }: { c: Campo; ctx: Dados; raiz: Dados; onChange: (novo: Dados) => void; scon: boolean }) {
  const v = ler(ctx, c.p);
  if (c.soScon && !scon) {
    const txt = c.t === "simnao" ? (v === true ? "Sim" : v === false ? "Não" : "—") : v == null || v === "" ? "—" : String(v);
    return <div><Rotulo c={c} /><div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-600" data-teste={`campo-${c.p}`} title="Só a Seção de Contratos altera">{txt} 🔒</div></div>;
  }
  const set = (x: unknown) => onChange(gravar(ctx, c.p, x));
  const teste = `campo-${c.p}`;
  switch (c.t) {
    case "texto": case "data":
      return <label className="block"><Rotulo c={c} />
        <input className={inp} data-teste={teste} value={v == null ? "" : String(v)} placeholder={c.placeholder ?? (c.t === "data" ? "dd/mm/aaaa" : undefined)}
          onChange={(e) => set(e.target.value || (c.t === "data" ? null : ""))} /></label>;
    case "longo":
      return <label className="block"><Rotulo c={c} />
        <textarea className={`${inp} min-h-[56px]`} data-teste={teste} value={v == null ? "" : String(v)} placeholder={c.placeholder} onChange={(e) => set(e.target.value)} /></label>;
    case "numero": case "inteiro":
      return <label className="block"><Rotulo c={c} />
        <CampoNumero className="w-full" valor={typeof v === "number" ? v : v == null || v === "" ? null : Number(v)} casas={c.t === "inteiro" ? 0 : 2} placeholder={c.placeholder} onChange={set} /></label>;
    case "simnao":
      return <label className="block"><Rotulo c={c} />
        <select className={inp} data-teste={teste} value={v === true ? "s" : v === false ? "n" : ""} onChange={(e) => set(e.target.value === "s" ? true : e.target.value === "n" ? false : null)}>
          <option value="">—</option><option value="s">Sim</option><option value="n">Não</option></select></label>;
    case "simnaoAuto":
      return <label className="block"><Rotulo c={c} />
        <select className={`${inp} ${v === true ? "border-emerald-300 bg-emerald-50" : v === false ? "border-slate-300 bg-slate-50" : ""}`} data-teste={teste}
          value={v === true ? "s" : v === false ? "n" : ""} onChange={(e) => set(e.target.value === "s" ? true : e.target.value === "n" ? false : null)}>
          <option value="">— deixar o kit deduzir pelos valores e o cadastro —</option><option value="s">Sim</option><option value="n">Não</option></select></label>;
    case "opcoes":
      return <label className="block"><Rotulo c={c} />
        <select className={inp} data-teste={teste} value={v == null ? "" : String(v)} onChange={(e) => set(e.target.value)}>
          {!opcoesDe(c, raiz).some(([k]) => k === "") && <option value="">—</option>}
          {opcoesDe(c, raiz).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select></label>;
    case "listaTexto": {
      const l = Array.isArray(v) ? (v as unknown[]).map(String) : [];
      return <label className="block"><Rotulo c={c} />
        <textarea className={`${inp} min-h-[56px]`} data-teste={teste} value={l.join("\n")} placeholder="um por linha"
          onChange={(e) => set(e.target.value.split("\n").map((x) => x.trimStart()).filter((x, i, a) => x || i < a.length - 1))}
          onBlur={(e) => set(e.target.value.split("\n").map((x) => x.trim()).filter(Boolean))} /></label>;
    }
    case "multi": {
      const l = Array.isArray(v) ? (v as string[]) : [];
      return <div><Rotulo c={c} />
        <div className="grid gap-1 sm:grid-cols-2" data-teste={teste}>
          {opcoesDe(c, raiz).map(([k, n]) => (
            <label key={k} className="flex items-start gap-1.5 text-xs text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={l.includes(k)} onChange={(e) => set(e.target.checked ? [...l, k] : l.filter((x) => x !== k))} />{n}
            </label>
          ))}
        </div></div>;
    }
    case "duasDatas": {
      const l = Array.isArray(v) ? (v as string[]) : ["", ""];
      return <div><Rotulo c={c} />
        <div className="flex gap-1.5">
          {[0, 1].map((i) => <input key={i} className={inp} placeholder={i ? "fim dd/mm/aaaa" : "início dd/mm/aaaa"} value={l[i] ?? ""}
            onChange={(e) => set(i ? [l[0] ?? "", e.target.value] : [e.target.value, l[1] ?? ""])} />)}
        </div></div>;
    }
    case "lista": {
      const itens = Array.isArray(v) ? (v as Dados[]) : [];
      const setItem = (i: number, novo: Dados) => set(itens.map((x, j) => (j === i ? novo : x)));
      return (
        <div data-teste={teste}>
          <div className="mb-1 flex items-center gap-2"><Rotulo c={c} /><span className="text-[11px] text-slate-400">{itens.length}</span></div>
          <div className="space-y-2">
            {itens.map((it, i) => (
              <div key={i} className="rounded-lg border border-slate-200 bg-slate-50/60 p-2" data-teste="item-lista">
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500"><span>#{i + 1}</span>
                  <button className="text-red-600 hover:underline" onClick={() => set(itens.filter((_, j) => j !== i))}>remover</button></div>
                <Grade campos={c.campos ?? []} ctx={it} raiz={raiz} scon={scon} onChange={(n) => setItem(i, n)} />
              </div>
            ))}
          </div>
          <button className="mt-1 text-[11px] font-medium text-sky-700 hover:underline" onClick={() => set([...itens, {}])}>{c.novo ?? "+ item"}</button>
        </div>
      );
    }
  }
}

function Grade({ campos, ctx, raiz, onChange, scon }: { campos: Campo[]; ctx: Dados; raiz: Dados; onChange: (novo: Dados) => void; scon: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-4">
      {campos.filter((c) => !c.se || c.se(ctx)).map((c) => (
        <div key={c.p} className={COL[c.larg ?? 1]}><CampoForm c={c} ctx={ctx} raiz={raiz} scon={scon} onChange={onChange} /></div>
      ))}
    </div>
  );
}

export default function FormEsquema({ secoes, dados, onChange, scon = false }: { secoes: SecaoForm[]; dados: Dados; onChange: (d: Dados) => void; scon?: boolean }) {
  return (
    <div className="space-y-3">
      {secoes.filter((s) => !s.se || s.se(dados)).map((s) => (
        <section key={s.id} id={`sec-${s.id}`} className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-teste={`secao-${s.id}`}>
          <h3 className="text-sm font-semibold text-slate-800">{s.titulo}</h3>
          {s.dica && <p className="mb-2 text-[11px] text-slate-500">{s.dica}</p>}
          <div className={s.dica ? "" : "mt-2"}><Grade campos={s.campos} ctx={dados} raiz={dados} scon={scon} onChange={onChange} /></div>
        </section>
      ))}
    </div>
  );
}
