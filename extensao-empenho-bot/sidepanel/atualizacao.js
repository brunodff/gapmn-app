/**
 * Aviso de versão nova (desde a 2.10.1).
 *
 * O robô instalado "sem compactação" não se atualiza sozinho: até a 2.9.3 ele seguiu chamando um servidor
 * que saiu do ar e só dizia "MCP indisponível". Ao abrir o painel, compara a versão publicada no gapmn.app
 * (tabela extensao_versoes, linha robo-empenhos) com a instalada e, se houver uma mais nova, mostra a faixa
 * no topo com o link do pacote e o passo a passo. Só avisa: nada deixa de funcionar.
 * Instalado pela loja (o manifesto ganha update_url), quem atualiza é a loja: sem aviso.
 * Nada do usuário vai junto: é só a leitura da versão publicada.
 */

const URL_VERSAO = 'https://fychrtyyqbzlfbzbvzqp.supabase.co/rest/v1/extensao_versoes'
  + '?extensao=eq.robo-empenhos&select=versao,changelog,url_download';
const CHAVE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ5Y2hydHl5cWJ6bGZiemJ2enFwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA5Mzk5NzcsImV4cCI6MjA4NjUxNTk3N30.i27qaCYX9qZ6liL9iXaOtYgddWgKyiM5eoobIN1loFw';
const DOWNLOAD_PADRAO = 'https://gapmn.app/gapmn-empenho-bot.zip';
const PRAZO = 10000;

export function compararVersoes(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

async function versaoPublicada() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), PRAZO);
  try {
    const r = await fetch(URL_VERSAO, {
      headers: { apikey: CHAVE, Authorization: 'Bearer ' + CHAVE },
      signal: ctl.signal,
    });
    if (!r.ok) return null;
    const linhas = await r.json();
    return Array.isArray(linhas) ? linhas[0] ?? null : null;
  } finally {
    clearTimeout(t);
  }
}

/** Mostra a faixa se houver versão mais nova. Devolve a versão publicada mais nova, ou null. Nunca lança. */
export async function verificarVersaoNova() {
  try {
    const api = globalThis.browser ?? globalThis.chrome;
    const manifesto = api.runtime.getManifest();
    if (manifesto.update_url) return null;
    const linha = await versaoPublicada();
    if (!linha?.versao || compararVersoes(linha.versao, manifesto.version) <= 0) return null;

    const faixa = document.getElementById('aviso-versao');
    if (!faixa) return null;
    document.getElementById('aviso-versao-texto').textContent =
      `Versão nova do robô: ${linha.versao} (você tem a ${manifesto.version})`;
    const mudancas = document.getElementById('aviso-versao-mudancas');
    mudancas.textContent = linha.changelog ?? '';
    mudancas.hidden = !linha.changelog;
    const url = /^https:\/\//i.test(linha.url_download ?? '') ? linha.url_download : DOWNLOAD_PADRAO;
    document.getElementById('aviso-versao-baixar').href = url;
    document.getElementById('aviso-versao-como').onclick = () => {
      const passos = document.getElementById('aviso-versao-passos');
      passos.hidden = !passos.hidden;
    };
    document.getElementById('aviso-versao-fechar').onclick = () => { faixa.hidden = true; };
    faixa.hidden = false;
    return linha.versao;
  } catch {
    return null;
  }
}
