import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Vídeo e manual do fiscal na tela inicial de Termos Aditivos e de Reajustes (revisão 9 da SCON, 30/11/2026).
// O vídeo abre numa janela sobre a página; o manual (PDF) abre em outra aba e o link "baixar" salva o arquivo.
// Os arquivos ficam em public/tutoriais/ (https://gapmn.app/tutoriais/…, sem login). O site da unidade aponta para os
// mesmos endereços: NÃO renomear os arquivos. Para trocar um vídeo ou manual, substituir o arquivo com o mesmo nome e
// mudar VERSAO (o navegador deixa de usar o arquivo antigo do cache).
// Vídeos "Educativo" (regras básicas para o fiscal que está começando): Reajustes logo depois do tutorial, em verde
// (atualização da SCON de 07/12/2026); Termos Aditivos depois do manual, em âmbar (revisão 12, 08/12/2026).

const BASE = "/tutoriais";
const VERSAO = "2026-12-07";

export type ModuloTutorial = "aditivos" | "reajuste";
interface Extra {
  id: string; titulo: string; video: string; capa: string; arquivoVideo: string; duracao: string; dica: string;
  lugar: "depois-do-video" | "depois-do-manual"; cor: "verde" | "ambar";
}
interface Tutorial { titulo: string; video: string; capa: string; manual: string; arquivoManual: string; duracao: string; extras: Extra[] }
/** O que a janela do vídeo mostra (o tutorial ou um extra) */
interface NaJanela { rotulo: string; video: string; capa: string; manual?: string; arquivoVideo?: string }

const TUTORIAIS: Record<ModuloTutorial, Tutorial> = {
  aditivos: {
    titulo: "Termos Aditivos automáticos",
    video: `${BASE}/tutorial-termos-aditivos.mp4`,
    capa: `${BASE}/capa-tutorial-termos-aditivos.jpg`,
    manual: `${BASE}/manual-fiscal-termos-aditivos.pdf`,
    arquivoManual: "Manual do Fiscal - Termos Aditivos (gapmn.app).pdf",
    duracao: "6 min",
    extras: [{
      id: "educativo", titulo: "Educativo - Termos Aditivos", video: `${BASE}/educativo-termos-aditivos.mp4`,
      capa: `${BASE}/capa-educativo-termos-aditivos.jpg`, arquivoVideo: "Educativo - Termos Aditivos.mp4", duracao: "5 min",
      dica: "Regras básicas dos aditivos para quem está começando na fiscalização", lugar: "depois-do-manual", cor: "ambar",
    }],
  },
  reajuste: {
    titulo: "Reajuste por apostilamento",
    video: `${BASE}/tutorial-reajuste.mp4`,
    capa: `${BASE}/capa-tutorial-reajuste.jpg`,
    manual: `${BASE}/manual-fiscal-reajuste.pdf`,
    arquivoManual: "Manual do Fiscal - Reajuste (gapmn.app).pdf",
    duracao: "5 min",
    extras: [{
      id: "educativo-reajuste", titulo: "Educativo – Reajuste", video: `${BASE}/educativo-reajuste.mp4`,
      capa: `${BASE}/capa-educativo-reajuste.jpg`, arquivoVideo: "Educativo - Reajuste.mp4", duracao: "5 min",
      dica: "Regras básicas do reajuste para quem está começando na fiscalização", lugar: "depois-do-video", cor: "verde",
    }],
  },
};

const comVersao = (url: string) => `${url}?v=${VERSAO}`;

/** Janela do vídeo (no body, fora da área que rola). Fecha com ✕, Esc ou clique fora; o vídeo para ao fechar. */
function VideoModal({ tutorial, aoFechar }: { tutorial: NaJanela; aoFechar: () => void }) {
  const fecharRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const aoFecharAtual = useRef(aoFechar);
  useEffect(() => { aoFecharAtual.current = aoFechar; }, [aoFechar]); // a página re-renderiza sem reiniciar o vídeo

  useEffect(() => {
    const video = videoRef.current;
    const teclado = (e: KeyboardEvent) => { if (e.key === "Escape") aoFecharAtual.current(); };
    document.addEventListener("keydown", teclado);
    const overflowAntes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    fecharRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", teclado);
      document.body.style.overflow = overflowAntes;
      video?.pause();
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" style={{ background: "rgba(2, 6, 23, 0.82)" }} onClick={aoFechar} data-teste="modal-fundo">
      <div role="dialog" aria-modal="true" aria-label={`Vídeo: ${tutorial.rotulo}`} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1120px] overflow-hidden rounded-2xl" style={{ background: "#0f172a", border: "1px solid #1e293b", boxShadow: "0 20px 60px rgba(0,0,0,.5)" }}>
        <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderBottom: "1px solid #1e293b", color: "#e2e8f0" }}>
          <strong className="text-sm">▶ {tutorial.rotulo}</strong>
          <button ref={fecharRef} type="button" onClick={aoFechar} aria-label="Fechar o vídeo" title="Fechar (Esc)"
            className="h-9 w-9 shrink-0 rounded-lg text-lg" style={{ border: "1px solid #334155", background: "#1e293b", color: "#e2e8f0" }}>✕</button>
        </div>
        <video ref={videoRef} src={comVersao(tutorial.video)} poster={comVersao(tutorial.capa)} controls autoPlay playsInline preload="metadata" data-teste="video"
          className="block w-full bg-black" style={{ maxHeight: "75vh" }}>
          Seu navegador não reproduz vídeos. <a href={comVersao(tutorial.video)}>Baixe o vídeo</a>.
        </video>
        <div className="flex flex-wrap gap-4 px-4 py-2.5 text-[13px]" style={{ color: "#94a3b8" }}>
          {tutorial.manual && <a href={comVersao(tutorial.manual)} target="_blank" rel="noopener noreferrer" style={{ color: "#93c5fd" }} className="underline">📄 Abrir o manual do fiscal (PDF)</a>}
          <a href={comVersao(tutorial.video)} target="_blank" rel="noopener noreferrer" style={{ color: "#93c5fd" }} className="underline">Abrir o vídeo em outra aba</a>
          {tutorial.arquivoVideo && <a href={comVersao(tutorial.video)} download={tutorial.arquivoVideo} style={{ color: "#93c5fd" }} className="underline">⬇ Baixar o vídeo</a>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const COR_EXTRA: Record<Extra["cor"], string> = {
  verde: "bg-emerald-600 text-white hover:bg-emerald-500",
  ambar: "border border-amber-500 bg-amber-50 text-amber-800 hover:bg-amber-100",
};

/** Linha com os botões, logo abaixo do título e da descrição da tela inicial da aba.
 *  Ordem: ▶ tutorial · [extras "depois-do-video"] · 📄 manual · baixar o manual · | · [extras "depois-do-manual"] */
export default function TutorialAjuda({ modulo }: { modulo: ModuloTutorial }) {
  const tutorial = TUTORIAIS[modulo];
  const [aberto, setAberto] = useState<string | null>(null); // null | "tutorial" | id do extra
  if (!tutorial) return null;
  const extra = tutorial.extras.find((x) => x.id === aberto);
  const botaoExtra = (x: Extra) => (
    <button key={x.id} type="button" onClick={() => setAberto(x.id)} title={x.dica} data-teste={`video-${x.id}`}
      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold ${COR_EXTRA[x.cor]}`}>
      ▶ {x.titulo} ({x.duracao})
    </button>
  );
  const depoisDoManual = tutorial.extras.filter((x) => x.lugar === "depois-do-manual");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2.5 text-sm" data-teste={`tutorial-${modulo}`}>
      <span className="mr-1 text-xs text-slate-500">Primeira vez aqui?</span>
      <button type="button" onClick={() => setAberto("tutorial")}
        className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-sky-500">
        ▶ Assistir ao vídeo ({tutorial.duracao})
      </button>
      {tutorial.extras.filter((x) => x.lugar === "depois-do-video").map(botaoExtra)}
      <a href={comVersao(tutorial.manual)} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-lg border border-sky-500 px-3.5 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50">
        📄 Ler o manual do fiscal (PDF)
      </a>
      <a href={comVersao(tutorial.manual)} download={tutorial.arquivoManual} className="text-[13px] text-sky-700 underline">⬇ baixar o manual</a>
      {depoisDoManual.length > 0 && <span className="mx-1 h-6 w-px bg-slate-300" aria-hidden="true" />}
      {depoisDoManual.map(botaoExtra)}
      {aberto === "tutorial" && <VideoModal tutorial={{ rotulo: `Tutorial – ${tutorial.titulo}`, video: tutorial.video, capa: tutorial.capa, manual: tutorial.manual }} aoFechar={() => setAberto(null)} />}
      {extra && <VideoModal tutorial={{ rotulo: extra.titulo, video: extra.video, capa: extra.capa, arquivoVideo: extra.arquivoVideo }} aoFechar={() => setAberto(null)} />}
    </div>
  );
}
