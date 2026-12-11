import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { VIDEOS_EDUCATIVOS, type TemaEducativo, type VideoEducativo } from "../lib/videosEducativos";

// Vídeo e manual do fiscal na tela inicial de Termos Aditivos e de Reajustes (revisão 9 da SCON, 30/11/2026) e a pasta
// "Vídeos educativos" (atualização de 10/12/2026 e revisão 14): os vídeos educativos saíram da barra e entraram numa pasta
// só, com filtro por tema. Em Reajustes a pasta abre no tema "Reajuste"; em Termos Aditivos, em "Termos Aditivos".
// O vídeo toca dentro da pasta ("← Voltar à pasta" ou Esc volta para a lista; ✕ ou clique fora fecham). Selos: NOVO
// nos primeiros 30 dias e "✓ assistido" depois de 90% do vídeo (só neste navegador). Os vídeos da pasta não têm
// "Baixar o vídeo". O tutorial da ferramenta e o manual continuam à vista, fora da pasta.
// Os arquivos ficam em public/tutoriais/ (https://gapmn.app/tutoriais/…, sem login). O site da unidade aponta para os
// mesmos endereços: NÃO renomear os arquivos. Para trocar um vídeo ou manual, substituir o arquivo com o mesmo nome e
// mudar VERSAO (o navegador deixa de usar o arquivo antigo do cache).
// Para incluir um vídeo educativo: copiar o .mp4 e a capa para public/tutoriais/educativos/ e acrescentar um item em
// VIDEOS_EDUCATIVOS (um tema novo ganha botão no filtro sozinho). Cloudflare: no máximo 25 MB por arquivo.

const BASE = "/tutoriais";
const VERSAO = "2026-12-10b";
const DIAS_NOVO = 30;
const CHAVE_ASSISTIDOS = "gapmn.tutoriais.assistidos";

export type ModuloTutorial = "aditivos" | "reajuste";
interface Tutorial {
  titulo: string; video: string; capa: string; manual: string; arquivoManual: string; duracao: string;
  /** tema em que a pasta abre nesta aba */
  temaEducativo: TemaEducativo;
}
/** O que a janela do vídeo mostra */
interface NaJanela { rotulo: string; video: string; capa: string; manual?: string; arquivoVideo?: string }

const TUTORIAIS: Record<ModuloTutorial, Tutorial> = {
  aditivos: {
    titulo: "Termos Aditivos automáticos",
    video: `${BASE}/tutorial-termos-aditivos.mp4`,
    capa: `${BASE}/capa-tutorial-termos-aditivos.jpg`,
    manual: `${BASE}/manual-fiscal-termos-aditivos.pdf`,
    arquivoManual: "Manual do Fiscal - Termos Aditivos (gapmn.app).pdf",
    duracao: "6 min",
    temaEducativo: "Termos Aditivos",
  },
  reajuste: {
    titulo: "Reajuste por apostilamento",
    video: `${BASE}/tutorial-reajuste.mp4`,
    capa: `${BASE}/capa-tutorial-reajuste.jpg`,
    manual: `${BASE}/manual-fiscal-reajuste.pdf`,
    arquivoManual: "Manual do Fiscal - Reajuste (gapmn.app).pdf",
    duracao: "5 min",
    temaEducativo: "Reajuste",
  },
};


const COR_TEMA: Record<string, string> = { "Reajuste": "#7dd3fc", "Termos Aditivos": "#fcd34d" };
const comVersao = (url: string) => `${url}?v=${VERSAO}`;

/* ---------- "assistido" (só neste navegador; se o navegador bloquear, não marca) ---------- */
function lerAssistidos(): Set<string> {
  try { return new Set(JSON.parse(window.localStorage.getItem(CHAVE_ASSISTIDOS) || "[]") as string[]); } catch { return new Set(); }
}
function gravarAssistido(id: string) {
  try {
    const s = lerAssistidos(); s.add(id);
    window.localStorage.setItem(CHAVE_ASSISTIDOS, JSON.stringify([...s]));
  } catch { /* navegador sem armazenamento: segue sem marcar */ }
}
function ehNovo(desde: string, agora: number) {
  const dias = (agora - new Date(`${desde}T00:00:00`).getTime()) / 86400000;
  return dias >= 0 && dias <= DIAS_NOVO;
}

const JANELA = { background: "#0f172a", border: "1px solid #1e293b", boxShadow: "0 20px 60px rgba(0,0,0,.5)" };
const BOTAO_ESCURO = { border: "1px solid #334155", background: "#1e293b", color: "#e2e8f0" };

/** Prende o Esc (chama sempre a versão atual da função), trava a rolagem da página por trás e põe o foco no botão. */
function useJanela(aoEsc: () => void, focoRef: React.RefObject<HTMLButtonElement | null>) {
  const aoEscRef = useRef(aoEsc);
  useEffect(() => { aoEscRef.current = aoEsc; }, [aoEsc]);
  useEffect(() => {
    const teclado = (e: KeyboardEvent) => { if (e.key === "Escape") aoEscRef.current(); };
    document.addEventListener("keydown", teclado);
    const overflowAntes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focoRef.current?.focus();
    return () => { document.removeEventListener("keydown", teclado); document.body.style.overflow = overflowAntes; };
  }, [focoRef]);
}

function IconePasta({ className = "h-[18px] w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 20" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d="M2 4a2 2 0 0 1 2-2h5l2 2.5h9a2 2 0 0 1 2 2V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#f59e0b" />
      <path d="M2 7.5h20V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#fbbf24" />
      <path d="M10 9.5v5.5l4.6-2.75z" fill="#78350f" />
    </svg>
  );
}

/** Janela do vídeo (no body, fora da área que rola). Fecha com ✕, Esc ou clique fora; o vídeo para ao fechar.
 *  aoVoltar: mostra "← Voltar à pasta" e o Esc passa a voltar; inicio: começa no segundo indicado (ajuda "?");
 *  aoAssistir: chamada uma vez quando a pessoa passa de 90% do vídeo. */
export function VideoModal({ tutorial, aoFechar, aoVoltar, inicio = 0, aoAssistir }: {
  tutorial: NaJanela; aoFechar: () => void; aoVoltar?: () => void; inicio?: number; aoAssistir?: () => void;
}) {
  const fecharRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const marcou = useRef(false);
  useJanela(aoVoltar ?? aoFechar, fecharRef);
  useEffect(() => { const v = videoRef.current; return () => v?.pause(); }, []);
  const progresso = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    if (aoAssistir && !marcou.current && v.duration && v.currentTime / v.duration >= 0.9) { marcou.current = true; aoAssistir(); }
  };

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" style={{ background: "rgba(2, 6, 23, 0.82)" }} onClick={aoFechar} data-teste="modal-fundo">
      <div role="dialog" aria-modal="true" aria-label={`Vídeo: ${tutorial.rotulo}`} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1120px] overflow-hidden rounded-2xl" style={JANELA}>
        <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderBottom: "1px solid #1e293b", color: "#e2e8f0" }}>
          <div className="flex min-w-0 items-center gap-3">
            {aoVoltar && (
              <button type="button" onClick={aoVoltar} title="Voltar à pasta (Esc)" data-teste="btn-voltar"
                className="h-9 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm" style={BOTAO_ESCURO}>← Voltar à pasta</button>
            )}
            <strong className="truncate text-sm">▶ {tutorial.rotulo}</strong>
          </div>
          <button ref={fecharRef} type="button" onClick={aoFechar} aria-label="Fechar o vídeo" title={aoVoltar ? "Fechar tudo" : "Fechar (Esc)"}
            className="h-9 w-9 shrink-0 rounded-lg text-lg" style={BOTAO_ESCURO}>✕</button>
        </div>
        <video ref={videoRef} src={comVersao(tutorial.video) + (inicio > 0 ? `#t=${inicio}` : "")} poster={comVersao(tutorial.capa)}
          controls autoPlay playsInline preload="metadata" data-teste="video" className="block w-full bg-black" style={{ maxHeight: "75vh" }}
          onTimeUpdate={progresso}>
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

/** Botão da pasta na linha "Primeira vez aqui?" (no lugar dos antigos "▶ Educativo – …") */
export function BotaoPastaEducativos({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} data-teste="pasta-videos-educativos" title="Vídeos educativos para os fiscais"
      className="inline-flex items-center gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100">
      <IconePasta />
      Vídeos educativos
      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs">{VIDEOS_EDUCATIVOS.length}</span>
    </button>
  );
}

function Cartao({ video, visto, novo, aoAbrir }: { video: VideoEducativo; visto: boolean; novo: boolean; aoAbrir: () => void }) {
  return (
    <button type="button" onClick={aoAbrir} data-teste={`video-${video.id}`}
      aria-label={`${video.titulo}, ${video.duracao}${visto ? ", já assistido" : ""}`}
      className="flex flex-col overflow-hidden rounded-xl text-left transition hover:-translate-y-0.5"
      style={{ background: "#111c33", border: "1px solid #1e293b", color: "#e2e8f0" }}>
      <div className="relative aspect-video w-full overflow-hidden bg-black">
        <img src={comVersao(video.capa)} alt="" loading="lazy" className="block h-full w-full object-cover" />
        <span aria-hidden="true" className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full pl-0.5 text-base text-white"
          style={{ background: "rgba(15, 23, 42, 0.72)", border: "2px solid rgba(255,255,255,.85)" }}>▶</span>
        <span className="absolute bottom-2 right-2 rounded px-1.5 py-0.5 text-xs font-bold text-white" style={{ background: "rgba(0,0,0,.78)" }}>{video.duracao}</span>
        {visto && <span className="absolute left-2 top-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-extrabold text-white" data-teste="selo-visto">✓ assistido</span>}
        {!visto && novo && <span className="absolute left-2 top-2 rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-extrabold text-slate-900" data-teste="selo-novo">NOVO</span>}
      </div>
      <div className="px-3 pb-3 pt-2.5">
        <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: COR_TEMA[video.tema] ?? "#93c5fd" }}>
          {video.tema}{video.serie ? ` · ${video.serie}` : ""}
        </div>
        <div className="text-sm font-bold leading-snug">{video.titulo}</div>
        <div className="mt-1 text-[13px] leading-snug" style={{ color: "#94a3b8" }}>{video.dica}</div>
      </div>
    </button>
  );
}

/** Pasta "Vídeos educativos". Abre na lista do tema da aba; clicar num cartão toca o vídeo ali mesmo. Também serve
 *  para a ajuda "?" da Lista abrir um vídeo já no ponto certo, com a pasta a um clique:
 *  <PastaVideosEducativos temaInicial="Termos Aditivos" inicial="educativo" inicio={95} aoFechar={…} /> */
export function PastaVideosEducativos({ temaInicial, inicial = null, inicio = 0, aoFechar }: {
  temaInicial?: TemaEducativo; inicial?: string | null; inicio?: number; aoFechar: () => void;
}) {
  const temas = ["Todos", ...new Set(VIDEOS_EDUCATIVOS.map((v) => v.tema))];
  const [tema, setTema] = useState<string>(temaInicial && temas.includes(temaInicial) ? temaInicial : "Todos");
  const [atual, setAtual] = useState<string | null>(inicial);
  const [segundo, setSegundo] = useState(inicial ? inicio : 0); // só o 1º vídeo começa no "inicio"
  const [vistos, setVistos] = useState(lerAssistidos);
  const [agora] = useState(() => Date.now());
  const fecharRef = useRef<HTMLButtonElement>(null);
  const video = VIDEOS_EDUCATIVOS.find((v) => v.id === atual);

  if (video) {
    return (
      <VideoModal key={video.id} tutorial={{ rotulo: `${video.tema} – ${video.serie ? `${video.serie} – ` : ""}${video.titulo}`, video: video.video, capa: video.capa }}
        inicio={segundo} aoFechar={aoFechar} aoVoltar={() => { setSegundo(0); setAtual(null); }}
        aoAssistir={() => { gravarAssistido(video.id); setVistos(lerAssistidos()); }} />
    );
  }
  return <ListaPasta temas={temas} tema={tema} setTema={setTema} vistos={vistos} agora={agora} fecharRef={fecharRef}
    aoAbrir={(id) => { setSegundo(0); setAtual(id); }} aoFechar={aoFechar} />;
}

function ListaPasta({ temas, tema, setTema, vistos, agora, fecharRef, aoAbrir, aoFechar }: {
  temas: string[]; tema: string; setTema: (t: string) => void; vistos: Set<string>; agora: number;
  fecharRef: React.RefObject<HTMLButtonElement | null>; aoAbrir: (id: string) => void; aoFechar: () => void;
}) {
  useJanela(aoFechar, fecharRef);
  const total = VIDEOS_EDUCATIVOS.length;
  const quantosVistos = VIDEOS_EDUCATIVOS.filter((v) => vistos.has(v.id)).length;
  const qtd = (t: string) => (t === "Todos" ? total : VIDEOS_EDUCATIVOS.filter((v) => v.tema === t).length);
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" style={{ background: "rgba(2, 6, 23, 0.82)" }} onClick={aoFechar} data-teste="modal-fundo">
      <div role="dialog" aria-modal="true" aria-label="Vídeos educativos" onClick={(e) => e.stopPropagation()} data-teste="janela-videos-educativos"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-[1120px] flex-col overflow-hidden rounded-2xl" style={JANELA}>
        <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderBottom: "1px solid #1e293b", color: "#e2e8f0" }}>
          <div className="flex min-w-0 items-center gap-2.5">
            <IconePasta />
            <div className="min-w-0">
              <strong className="text-sm">Vídeos educativos</strong>
              <div className="text-[13px]" style={{ color: "#94a3b8" }} data-teste="resumo-pasta">
                Para os fiscais de contrato · {total} vídeos · o vídeo abre aqui mesmo{quantosVistos > 0 ? ` · você já assistiu ${quantosVistos} de ${total}` : ""}
              </div>
            </div>
          </div>
          <button ref={fecharRef} type="button" onClick={aoFechar} aria-label="Fechar a pasta" title="Fechar (Esc)"
            className="h-9 w-9 shrink-0 rounded-lg text-lg" style={BOTAO_ESCURO}>✕</button>
        </div>
        <div className="overflow-y-auto px-4 pb-5 pt-3">
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por tema" data-teste="filtros">
            {temas.map((t) => (
              <button key={t} type="button" aria-pressed={tema === t} onClick={() => setTema(t)} data-teste={`filtro-${t}`}
                className="rounded-full px-3 py-1.5 text-[13px] font-semibold"
                style={tema === t ? { border: "1px solid #f59e0b", background: "rgba(245,158,11,.16)", color: "#fcd34d" }
                  : { border: "1px solid #334155", background: "#1e293b", color: "#cbd5e1" }}>
                {t} ({qtd(t)})
              </button>
            ))}
          </div>
          <div className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
            {VIDEOS_EDUCATIVOS.filter((v) => tema === "Todos" || v.tema === tema).map((v) => (
              <Cartao key={v.id} video={v} visto={vistos.has(v.id)} novo={ehNovo(v.desde, agora)} aoAbrir={() => aoAbrir(v.id)} />
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Linha com os botões, logo abaixo do título e da descrição da tela inicial da aba.
 *  Ordem: ▶ tutorial · 📄 manual · baixar o manual · | · 📁 Vídeos educativos */
export default function TutorialAjuda({ modulo }: { modulo: ModuloTutorial }) {
  const tutorial = TUTORIAIS[modulo];
  const [aberto, setAberto] = useState<null | "tutorial" | "pasta">(null);
  if (!tutorial) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2.5 text-sm" data-teste={`tutorial-${modulo}`}>
      <span className="mr-1 text-xs text-slate-500">Primeira vez aqui?</span>
      <button type="button" onClick={() => setAberto("tutorial")} data-teste="btn-tutorial"
        className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-sky-500">
        ▶ Assistir ao vídeo ({tutorial.duracao})
      </button>
      <a href={comVersao(tutorial.manual)} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-lg border border-sky-500 px-3.5 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50">
        📄 Ler o manual do fiscal (PDF)
      </a>
      <a href={comVersao(tutorial.manual)} download={tutorial.arquivoManual} className="text-[13px] text-sky-700 underline">⬇ baixar o manual</a>
      <span className="mx-1 h-6 w-px bg-slate-300" aria-hidden="true" />
      <BotaoPastaEducativos onClick={() => setAberto("pasta")} />
      {aberto === "tutorial" && <VideoModal tutorial={{ rotulo: `Tutorial – ${tutorial.titulo}`, video: tutorial.video, capa: tutorial.capa, manual: tutorial.manual }} aoFechar={() => setAberto(null)} />}
      {aberto === "pasta" && <PastaVideosEducativos temaInicial={tutorial.temaEducativo} aoFechar={() => setAberto(null)} />}
    </div>
  );
}
