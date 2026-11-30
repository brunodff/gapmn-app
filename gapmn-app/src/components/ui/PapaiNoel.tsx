// Papai Noel no trenó cruzando o céu de estrelas da tela inicial (pedido do Bruno, 30/11/2026). Desenho próprio em SVG,
// só CSS (funciona no Firefox), sem clique (pointer-events: none). Já abre com o trenó na tela (atraso negativo da
// animação: começa no meio do primeiro voo) e, na página de login, com neve caindo. Aparece na época do Natal e some sozinho depois do
// Dia de Reis; quem pede menos movimento no sistema (prefers-reduced-motion) não vê a animação.
import type React from "react";

/** 20/11 a 06/01 */
function epocaDeNatal(hoje = new Date()): boolean {
  const m = hoje.getMonth(), d = hoje.getDate();
  return m === 11 || (m === 10 && d >= 20) || (m === 0 && d <= 6);
}

const CSS = `
.pn-voo { position: absolute; left: 0; top: var(--pn-topo, 16%); width: var(--pn-largura, clamp(170px, 22vw, 300px)); animation: pn-voo 34s linear -7s infinite; will-change: transform; }
.pn-balanco { animation: pn-balanco 1.8s ease-in-out infinite alternate; }
.pn-galope { transform-box: fill-box; transform-origin: center; animation: pn-galope .45s ease-in-out infinite alternate; }
.pn-galope2 { animation-delay: .22s; }
.pn-rastro { position: absolute; right: 88%; top: 74%; width: 70%; height: 2px; border-radius: 2px; filter: blur(.6px);
  background: linear-gradient(to right, transparent, rgba(255, 233, 160, .75)); }
.pn-brilho { position: absolute; width: 4px; height: 4px; border-radius: 50%; background: #fff3c4; box-shadow: 0 0 6px 2px rgba(255, 230, 150, .7);
  animation: pn-brilho 1.2s ease-in-out infinite; }
.pn-presente { position: absolute; width: 9%; animation: pn-cair 2.6s ease-in infinite; opacity: 0; }
@keyframes pn-voo {
  0%   { transform: translate(calc(-100% - 60px), 30px); }
  28%  { transform: translate(calc(50vw - 50%), -14px); }
  56%  { transform: translate(calc(100vw + 60px), 10px); }
  100% { transform: translate(calc(100vw + 60px), 10px); }
}
@keyframes pn-balanco { from { transform: translateY(-5px) rotate(-2deg); } to { transform: translateY(5px) rotate(1.5deg); } }
@keyframes pn-galope { from { transform: rotate(-4deg) translateY(-1px); } to { transform: rotate(4deg) translateY(1px); } }
@keyframes pn-brilho { 0%, 100% { opacity: .2; transform: scale(.6); } 50% { opacity: 1; transform: scale(1); } }
@keyframes pn-cair {
  0%   { opacity: 0; transform: translate(0, 0) rotate(0deg); }
  10%  { opacity: 1; }
  100% { opacity: 0; transform: translate(-28px, 150px) rotate(-160deg); }
}
@media (max-width: 767px) { .pn-voo { top: var(--pn-topo-cel, 70px); } }
@media (prefers-reduced-motion: reduce) { .pn-voo { display: none; } }
`;

/** Rena a galope, de frente para a direita (coordenadas locais ~60 × 50) */
function Rena({ x, y, classe }: { x: number; y: number; classe: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={classe}>
        {/* chifres */}
        <path d="M45 2 L42 -8 M42 -8 L38 -12 M42 -8 L45 -14 M43.5 -3 L39.5 -4.5 M49 2 L51 -8 M51 -8 L48 -13 M51 -8 L55 -11" stroke="#e3cfa8" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        {/* patas (galope: dianteiras para a frente, traseiras para trás) */}
        <path d="M36 25 L45 31 L49 29 M32 27 L39 35 L43 35 M12 27 L3 31 L0 29 M15 28 L7 36 L4 36" stroke="#5d3b1e" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {/* corpo, barriga e rabo */}
        <path d="M6 17 L0 13 L3 20 Z" fill="#d7b48a" />
        <ellipse cx="22" cy="21" rx="18" ry="9" fill="#8b5a2b" />
        <ellipse cx="22" cy="25" rx="12" ry="4" fill="#c8996a" />
        {/* pescoço, cabeça e focinho */}
        <path d="M33 17 L41 5 L47 8 L40 23 Z" fill="#8b5a2b" />
        <ellipse cx="48" cy="6" rx="7.5" ry="4.6" fill="#8b5a2b" />
        <ellipse cx="54.5" cy="7.5" rx="3.2" ry="2.7" fill="#6b4423" />
        <circle cx="57.2" cy="7" r="1.6" fill="#2b1a10" />
        <circle cx="48" cy="4.6" r="0.95" fill="#111" />
        <path d="M43 3 L38.5 0 L44 1.2 Z" fill="#6b4423" />
        {/* coleira com sino */}
        <path d="M36.5 13 L42.5 20" stroke="#c62828" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="41" cy="21.5" r="1.8" fill="#f4c542" />
      </g>
    </g>
  );
}

function Presente({ cor, fita }: { cor: string; fita: string }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <rect x="1" y="3" width="10" height="8" rx="1" fill={cor} />
      <rect x="5" y="3" width="2" height="8" fill={fita} />
      <rect x="0.5" y="2" width="11" height="2.4" rx="0.6" fill={cor} stroke={fita} strokeWidth="0.6" />
      <path d="M6 2 Q3 -1 2.6 1.6 Q4 2.4 6 2 Q8 2.4 9.4 1.6 Q9 -1 6 2 Z" fill={fita} />
    </svg>
  );
}

const CSS_NEVE = `
.nv-trilho { position: absolute; top: 0; height: 100%; width: 0; animation: nv-cair linear infinite; will-change: transform; }
.nv-floco { position: absolute; bottom: 0; left: 0; color: #fff; line-height: 1; animation: nv-balanco ease-in-out infinite alternate; }
@keyframes nv-cair { from { transform: translateY(-102%); } to { transform: translateY(4%); } }
@keyframes nv-balanco { from { transform: translateX(-14px); } to { transform: translateX(14px); } }
@media (prefers-reduced-motion: reduce) { .nv-trilho { display: none; } }
`;
/** pseudoaleatório fixo por índice (a neve sai igual em toda renderização) */
const sorteio = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const FLOCOS = Array.from({ length: 48 }, (_, i) => {
  const glifo = i % 4 === 0;
  return {
    esquerda: sorteio(i, 1) * 100, duracao: 9 + sorteio(i, 2) * 10, atraso: -sorteio(i, 3) * 19, balanco: 2.5 + sorteio(i, 4) * 3,
    tamanho: glifo ? 10 + sorteio(i, 5) * 8 : 2 + sorteio(i, 5) * 3.5, opacidade: 0.45 + sorteio(i, 6) * 0.5, glifo,
  };
});

/** Neve caindo sobre o céu (só na página de login), já espalhada pela tela quando a página abre */
export function Neve() {
  if (!epocaDeNatal()) return null;
  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
      <style>{CSS_NEVE}</style>
      {FLOCOS.map((f, i) => (
        <div key={i} className="nv-trilho" style={{ left: `${f.esquerda}%`, animationDuration: `${f.duracao}s`, animationDelay: `${f.atraso}s` }}>
          <span className="nv-floco" style={{ animationDuration: `${f.balanco}s`, opacity: f.opacidade, ...(f.glifo
            ? { fontSize: f.tamanho, textShadow: "0 0 6px rgba(255,255,255,.6)" }
            : { width: f.tamanho, height: f.tamanho, borderRadius: "50%", background: "#fff", boxShadow: "0 0 4px rgba(255,255,255,.8)" }) }}>
            {f.glifo ? "❄" : null}
          </span>
        </div>
      ))}
    </div>
  );
}

/** topo/largura/topoCelular: onde o trenó voa (padrão: céu da página inicial) */
export default function PapaiNoel({ topo, largura, topoCelular }: { topo?: string; largura?: string; topoCelular?: string }) {
  if (!epocaDeNatal()) return null;
  const lugar = { "--pn-topo": topo, "--pn-largura": largura, "--pn-topo-cel": topoCelular } as React.CSSProperties;
  return (
    <div aria-hidden="true" style={lugar}>
      <style>{CSS}</style>
      <div className="pn-voo">
        <div className="pn-balanco" style={{ position: "relative" }}>
          {/* rastro de estrelas atrás do trenó */}
          <div className="pn-rastro" />
          {[[2, 70, 0], [10, 80, .3], [-6, 76, .6], [-14, 68, .9]].map(([x, y, a], i) => (
            <span key={i} className="pn-brilho" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${a}s` }} />
          ))}
          {/* presentes caindo do saco */}
          {[["#e53935", "#fdd835", 0], ["#1e88e5", "#fafafa", .9], ["#43a047", "#e53935", 1.7]].map(([cor, fita, a], i) => (
            <div key={i} className="pn-presente" style={{ left: `${18 + i * 4}%`, top: "38%", animationDelay: `${a}s` }}>
              <Presente cor={String(cor)} fita={String(fita)} />
            </div>
          ))}
          <svg viewBox="0 -16 320 120" width="100%" style={{ display: "block", overflow: "visible", filter: "drop-shadow(0 0 6px rgba(255, 230, 160, .25))" }}>
            {/* rédeas */}
            <path d="M131 64 Q165 50 203 54 Q236 50 266 47" stroke="#f4c542" strokeWidth="1.4" fill="none" />
            <Rena x={178} y={36} classe="pn-galope" />
            <Rena x={243} y={30} classe="pn-galope pn-galope2" />
            {/* saco com presentes */}
            <rect x="55" y="27" width="11" height="11" rx="1" fill="#1e88e5" /><rect x="59.5" y="27" width="2" height="11" fill="#fdd835" />
            <rect x="66" y="24" width="10" height="13" rx="1" fill="#43a047" /><rect x="70" y="24" width="2" height="13" fill="#e53935" />
            <rect x="60" y="19" width="9" height="9" rx="1" fill="#fdd835" /><rect x="63.5" y="19" width="2" height="9" fill="#e53935" />
            <path d="M50 72 Q42 50 56 38 Q66 34 76 39 Q88 52 80 72 Z" fill="#8d6e63" />
            <path d="M56 40 Q65 35 74 40" stroke="#5d4037" strokeWidth="2" fill="none" />
            {/* Papai Noel */}
            <path d="M106 55 Q119 58 128 63" stroke="#d32f2f" strokeWidth="7" strokeLinecap="round" fill="none" />
            <circle cx="130" cy="64" r="3.6" fill="#1b5e20" />
            <path d="M80 74 Q77 49 96 45 Q115 47 115 74 Z" fill="#d32f2f" />
            <path d="M87 48 Q96 52 106 47" stroke="#fafafa" strokeWidth="3" strokeLinecap="round" fill="none" />
            <circle cx="100" cy="35" r="8.2" fill="#f5c6a5" />
            <path d="M91 36 Q91.5 51 100 54 Q109 51 109.5 36 Q104.5 41.5 100 40.5 Q95.5 41.5 91 36 Z" fill="#fafafa" />
            <path d="M95 39.5 Q100 36.5 105.5 39.5 Q100 41.8 95 39.5 Z" fill="#eeeeee" />
            <circle cx="102" cy="37" r="1.7" fill="#e8897b" />
            <circle cx="104" cy="33.2" r="0.95" fill="#333" />
            <path d="M91 30 Q98 19.5 109 29 Q100 21 85 20 Q88.5 24 91 30 Z" fill="#d32f2f" />
            <path d="M90 31.5 Q100 25.5 110.5 30.5 L109.5 33.5 Q100 29 91 34.5 Z" fill="#fafafa" />
            <circle cx="84" cy="20" r="3.2" fill="#fafafa" />
            {/* trenó */}
            <path d="M33 58 Q27 46 37 45 Q33 51 40 56 L44 72 L104 72 Q124 72 134 61 L141 64 Q140 90 118 90 L50 90 Q30 90 33 58 Z" fill="#c62828" />
            <path d="M37 45 Q33 51 40 56 L44 72 L104 72 Q124 72 134 61" stroke="#f4c542" strokeWidth="2" fill="none" strokeLinejoin="round" />
            <path d="M58 80 Q66 74 74 80 Q66 86 58 80 Z M88 80 Q96 74 104 80 Q96 86 88 80 Z" fill="#f4c542" opacity="0.85" />
            <path d="M52 90 L52 97 M112 90 L112 97" stroke="#f4c542" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M26 97 L140 97 Q156 97 154 87 Q152 80 145 83" stroke="#f4c542" strokeWidth="3" strokeLinecap="round" fill="none" />
          </svg>
        </div>
      </div>
    </div>
  );
}
