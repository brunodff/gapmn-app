import { chaveUg } from "../../lib/contratos/filtroUg";

/** Caixa "UG" dos Reajustes e dos Termos Aditivos (UG responsável do contrato no SILOMS) */
export default function FiltroUg({ valor, opcoes, total, onChange, className = "" }: {
  valor: string; opcoes: { ug: string; n: number }[]; total: number; onChange: (ug: string) => void; className?: string;
}) {
  const fora = !!valor && !opcoes.some((o) => chaveUg(o.ug) === chaveUg(valor));
  return (
    <label className={`flex items-center gap-1.5 text-xs text-slate-600 ${className}`}>
      <span className="font-medium">UG</span>
      <select value={valor} onChange={(e) => onChange(e.target.value)} title="UG responsável pelo contrato (SILOMS). A escolha fica guardada neste navegador."
        className={`rounded-lg border px-2 py-1.5 text-xs outline-none focus:ring-1 focus:ring-sky-300 ${valor ? "border-sky-300 bg-sky-50 font-semibold text-sky-800" : "border-slate-200 bg-white"}`}>
        <option value="">Todas ({total})</option>
        {opcoes.map((o) => <option key={o.ug} value={o.ug}>{o.ug} ({o.n})</option>)}
        {fora && <option value={valor}>{valor} (0)</option>}
      </select>
    </label>
  );
}
