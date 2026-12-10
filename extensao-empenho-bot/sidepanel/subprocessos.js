/**
 * Tela "Subprocessos no SILOMS": um subprocesso por solicitação, com o PDF da
 * solicitação e o da declaração do SICAF. As solicitações vêm da fila de empenhos
 * (empenhadas ou não) ou direto do PDF arrastado nesta tela, sem empenho.
 *
 * O trabalho no SILOMS é do content script siloms/subprocesso.js, na aba do SILOMS
 * (lista "Documentos na Unidade"). Aqui: montar a fila a partir dos empenhos
 * gerados e dos PDFs arrastados, conferir os PDFs guardados, configurar e
 * acompanhar o andamento, que chega pelo storage (subproc_prog / subproc_log /
 * subproc_resultado).
 */
import { pdfsGuardados, chaveSolicitacao, chaveSicaf, guardarPdf } from '../runner/arquivos.js';
import { extractPdfText, parseSolicitacaoEmpenho } from '../runner/pdfParser.js';
import { UG_POR_UNIDADE } from './ugPorUnidade.js';
import { abaDoSicaf, conferirNoSicaf, fmtCnpj, lerDeclaracaoSicaf } from './sicaf.js';

const REGISTRO_KEY = 'empenhosGerados';            // o mesmo de runner/stateMachine.js
const AVULSAS_KEY = 'subproc_avulsas';             // solicitações que entraram só pelo PDF (sem empenho)
const CONFIG_KEY = 'subproc_config';
// Unidade do ePAG e fluxo mudam de uma unidade para outra: cada uma preenche os seus
// na tela de subprocessos (não há padrão)
const PADRAO = {
  epag: '',
  fluxo: '',
  planilha: '',          // endereço do Apps Script da planilha de controle (opcional)
  responsaveis: [],      // [{ nome, peso }] — sorteado por peso para cada subprocesso
};
const DIAS_PADRAO = 7;   // empenhos mais recentes que isso já vêm marcados

let ctx = null;          // { el, showScreen, escHtml, voltar }
let itens = [];
let config = { ...PADRAO };
let rodando = false;
let buscandoSicaf = false;
let abaSiloms = null;
let editandoUnidade = false;

const el = id => ctx.el(id);
const esc = s => ctx.escHtml(String(s ?? ''));

const SIGLA_POR_UG = Object.fromEntries(Object.entries(UG_POR_UNIDADE).map(([sigla, ug]) => [ug, sigla]));

// "Solicitação de Empenho 26S1603 - HAMN - 2026NE001547" (a NE só depois de emitida)
function nomePadrao(numero, ugCred, ne) {
  const sigla = SIGLA_POR_UG[String(ugCred ?? '').trim()] ?? String(ugCred ?? '').trim();
  const nota = /^\d{4}NE\d{6}$/.test(String(ne ?? '').trim()) ? String(ne).trim() : '';
  return `Solicitação de Empenho ${numero}${sigla ? ` - ${sigla}` : ''}${nota ? ` - ${nota}` : ''}`;
}

function sortearResponsavel() {
  const lista = config.responsaveis.filter(r => r.nome && r.peso > 0);
  const total = lista.reduce((s, r) => s + r.peso, 0);
  if (!total) return '';
  let n = Math.random() * total;
  for (const r of lista) { if ((n -= r.peso) < 0) return r.nome; }
  return lista[lista.length - 1].nome;
}

// ── Fila: empenhos gerados ──────────────────────────────────────────────────

async function carregarItens() {
  const d = await chrome.storage.local.get([REGISTRO_KEY, AVULSAS_KEY, CONFIG_KEY]);
  config = { ...PADRAO, ...(d[CONFIG_KEY] ?? {}) };
  // Todas as solicitações do registro — empenhadas e também as não empenhadas (o
  // subprocesso pode ser aberto mesmo sem NE). De cada solicitação vale o melhor
  // registro (emitida > em processamento > conferir > não empenhada) e, no empate, o
  // mais recente.
  const PRIORIDADE = { emitido: 4, pendente: 3, conferir: 2, falhou: 1 };
  const porSol = new Map();
  for (const r of d[REGISTRO_KEY] ?? []) {
    const st = r.status ?? 'conferir';
    if (!r.solicitacao || !PRIORIDADE[st]) continue;
    const atual = porSol.get(r.solicitacao);
    if (!atual || PRIORIDADE[st] >= PRIORIDADE[atual.status ?? 'conferir']) porSol.set(r.solicitacao, r);
  }
  // Arrastadas nesta tela, só para o subprocesso. Se a solicitação também passou pela
  // fila de empenho, vale o registro do empenho (tem a NE); o PAG do PDF completa o que faltar.
  for (const a of d[AVULSAS_KEY] ?? []) {
    if (!a.solicitacao) continue;
    const doEmpenho = porSol.get(a.solicitacao);
    if (doEmpenho) { if (!doEmpenho.pag && a.pag) porSol.set(a.solicitacao, { ...doEmpenho, pag: a.pag }); continue; }
    porSol.set(a.solicitacao, { ...a, avulsa: true });
  }
  const lista = [...porSol.values()].sort((a, b) => String(b.data).localeCompare(String(a.data)));
  const antigos = itens;
  itens = lista.map(r => {
    const ja = antigos.find(i => i.numero === r.solicitacao);
    if (r.avulsa) {
      const padrao = nomePadrao(r.solicitacao, r.ugCred, '');
      return {
        numero: r.solicitacao, ne: 'sem empenho', neReal: '', empenhada: false, avulsa: true, motivo: '',
        fornecedor: r.fornecedor ?? '', cnpj: String(r.cnpj ?? '').replace(/\D/g, ''),
        pag: ja?.pag ?? r.pag ?? '', nome: ja && ja.nome !== ja.padrao ? ja.nome : padrao, padrao,
        subprocesso: r.subprocesso ?? '', data: r.data,
        // Arrastada para criar o subprocesso: vem marcada (menos se já tem um)
        marcado: r.subprocesso && !ja?.subprocesso ? false : ja ? ja.marcado : !r.subprocesso,
      };
    }
    const st = r.status ?? 'conferir';
    const empenhada = st === 'emitido' || st === 'pendente';
    const ne = st === 'emitido' ? r.ne : st === 'pendente' ? 'NE em processamento' : st === 'falhou' ? 'não empenhada' : 'conferir no CNET';
    const neReal = st === 'emitido' && /^\d{4}NE\d{6}$/.test(String(r.ne ?? '')) ? r.ne : '';
    // Nome editado à mão fica; o padrão acompanha a NE (que chega depois da emissão)
    const padrao = nomePadrao(r.solicitacao, r.ugCred, neReal);
    return {
      id: r.id, numero: r.solicitacao, ne, neReal, empenhada,
      // Motivo inteiro, com a etapa: cortado em 110 caracteres sumia o principal
      // ("…tente n —") e não dava para saber em que etapa parou
      motivo: empenhada ? '' : (r.etapa != null && r.etapa !== '' && !/^Etapa\b/i.test(String(r.motivo ?? '')) ? `Etapa ${r.etapa}: ` : '') +
        String(r.motivo ?? '').replace(/\s+/g, ' ').trim().slice(0, 400),
      fornecedor: r.fornecedor ?? '', cnpj: String(r.cnpj ?? '').replace(/\D/g, ''),
      pag: ja?.pag ?? r.pag ?? '', nome: ja && ja.nome !== ja.padrao ? ja.nome : padrao, padrao,
      subprocesso: r.subprocesso ?? '', data: r.data,
      // Acabou de ganhar subprocesso: desmarca (outro clique em Criar duplicaria).
      // Não empenhada vem desmarcada: só vai se a pessoa marcar.
      marcado: r.subprocesso && !ja?.subprocesso ? false
        : ja ? ja.marcado : (empenhada && !r.subprocesso && Date.now() - new Date(r.data).getTime() < DIAS_PADRAO * 86400000),
    };
  });
  const guardados = await pdfsGuardados(itens.flatMap(i => [chaveSolicitacao(i.numero), chaveSicaf(i.cnpj)]));
  for (const i of itens) {
    i.temSol = !!guardados[chaveSolicitacao(i.numero)];
    i.temSicaf = !!(i.cnpj && guardados[chaveSicaf(i.cnpj)]);
  }
}

function renderLista() {
  const box = el('sp-lista');
  if (!itens.length) {
    box.innerHTML = '<div class="sp-vazio">Nenhuma solicitação ainda. Arraste acima o PDF de uma solicitação, ou empenhe pelo Contratos.gov.br: as processadas pelo robô (empenhadas ou não) também aparecem aqui.</div>';
    renderResumo();
    return;
  }
  box.innerHTML = itens.map((i, k) => `
    <div class="sp-item${i.marcado ? '' : ' sp-off'}" data-k="${k}">
      <label class="sp-l1"><input type="checkbox" class="sp-chk" ${i.marcado ? 'checked' : ''} ${rodando ? 'disabled' : ''}>
        <b>${esc(i.numero)}</b> → ${i.empenhada ? esc(i.ne) : i.avulsa ? `<span class="sp-avulsa">${esc(i.ne)}</span>` : `<span class="sp-nao-emp">${esc(i.ne)}</span>`}<span class="sp-forn">${esc(i.fornecedor)}</span>
        ${i.avulsa && !rodando ? '<button type="button" class="sp-rm" title="Tirar da lista (o subprocesso já criado no SILOMS não é afetado)">✕</button>' : ''}</label>
      ${!i.empenhada && !i.avulsa ? `<div class="sp-aviso">${i.motivo ? `motivo: ${esc(i.motivo)} — ` : ''}marque se quiser abrir o subprocesso mesmo assim</div>` : ''}
      ${i.subprocesso ? `<div class="sp-aviso">já tem subprocesso ${esc(i.subprocesso)} — marque só se quiser criar outro</div>` : ''}
      <div class="sp-campos">
        <label>PAG <input class="sp-pag form-input" value="${esc(i.pag)}" placeholder="não veio no PDF" ${rodando ? 'disabled' : ''}></label>
        <label>Nome <input class="sp-nome form-input" value="${esc(i.nome)}" ${rodando ? 'disabled' : ''}></label>
      </div>
      <div class="sp-docs">
        <span class="${i.temSol ? 'sp-ok' : 'sp-falta'}">📄 Solicitação ${i.temSol ? '✓' : '— PDF não guardado'}</span>
        <span class="${i.temSicaf ? 'sp-ok' : 'sp-falta'}">🧾 SICAF ${i.temSicaf ? '✓' : (i.cnpj ? '— falta' : '— sem CNPJ')}</span>
      </div>
    </div>`).join('');
  renderResumo();
}

function renderResumo() {
  const sel = itens.filter(i => i.marcado);
  const semPag = sel.filter(i => !i.pag.trim()).length;
  const semSol = sel.filter(i => !i.temSol).length;
  const semSicaf = sel.filter(i => !i.temSicaf).length;
  const partes = [`${sel.length} selecionada(s)`];
  if (semPag) partes.push(`<b class="sp-falta">${semPag} sem PAG</b>`);
  if (semSol) partes.push(`${semSol} sem o PDF da solicitação`);
  if (semSicaf) partes.push(`${semSicaf} sem a declaração do SICAF`);
  el('sp-resumo').innerHTML = partes.join(' · ');
  el('sp-btn-sicaf').style.display = semSicaf && !rodando ? '' : 'none';
  el('sp-btn-criar').disabled = rodando || buscandoSicaf || !sel.length || !!semPag;
}

// ── SILOMS e SICAF ───────────────────────────────────────────────────────────

async function conferirSiloms() {
  const abas = await chrome.tabs.query({ url: '*://*.siloms.intraer/*' });
  abaSiloms = abas.find(a => a.active) ?? abas[0] ?? null;
  let texto, tipo;
  if (!abaSiloms) {
    texto = 'Abra o SILOMS numa aba e entre em "Documentos na Unidade" (a lista com o botão Novo Subprocesso).'; tipo = 'aviso';
  } else {
    const r = await chrome.tabs.sendMessage(abaSiloms.id, { type: 'SUBPROC_PING' }).catch(() => null);
    if (!r?.ok) { texto = 'A aba do SILOMS não respondeu — recarregue-a (F5) depois de recarregar a extensão.'; tipo = 'aviso'; }
    else if (r.running) { texto = 'Criando subprocessos na aba do SILOMS…'; tipo = 'info'; }
    else if (r.pagina === 'list') { texto = 'SILOMS pronto: lista "Documentos na Unidade" aberta.'; tipo = 'ok'; }
    else { texto = 'Na aba do SILOMS, abra "Documentos na Unidade" (a lista com o botão Novo Subprocesso).'; tipo = 'aviso'; }
  }
  const m = el('sp-siloms');
  m.textContent = texto;
  m.className = 'sp-msg sp-' + tipo;
}

// A declaração do SICAF é buscada sozinha (ao arrastar a solicitação e antes de criar),
// pela mesma automação da revisão do empenho. Sem a aba do SICAF ou sem conseguir,
// só avisa: o subprocesso pode ir sem ela.
const AVISO_SEM_SICAF = 'SICAF não buscado: abra o SICAF numa aba, faça login e entre em Consulta › Situação do Fornecedor. ' +
  'Depois clique em "Baixar do SICAF as declarações que faltam" (ou arraste a declaração aqui).';

function motivoSicaf(r) {
  if (r?.estado === 'sem-aba') return 'a aba do SICAF não está aberta';
  if (r?.estado === 'sem-login') return 'o SICAF pediu login: entre de novo e clique em "Baixar do SICAF"';
  return r?.detalhe || r?.resumo || 'o SICAF não entregou a declaração';
}

/** Baixa no SICAF aberto a declaração de cada CNPJ; devolve as linhas { ok, texto } do resultado. */
async function buscarSicaf(cnpjs, aoAvancar = () => {}) {
  const lista = [...new Set(cnpjs.filter(c => c.length === 14))];
  if (!lista.length) return [];
  if (!(await abaDoSicaf())) return [{ ok: false, texto: AVISO_SEM_SICAF }];
  buscandoSicaf = true;
  renderResumo();
  const linhas = [];
  try {
    for (let n = 0; n < lista.length; n++) {
      const c = lista[n];
      const rotulo = `SICAF ${lista.length > 1 ? `${n + 1}/${lista.length} ` : ''}— ${fmtCnpj(c)}`;
      aoAvancar(`${rotulo}…`);
      const r = await conferirNoSicaf(c, { forcar: true, aoAvancar: e => aoAvancar(`${rotulo}: ${e}…`) });
      // Só vale o PDF guardado: é ele que vai anexado ao subprocesso
      const guardado = !!(await pdfsGuardados([chaveSicaf(c)]))[chaveSicaf(c)];
      linhas.push(guardado
        ? { ok: true, texto: `✓ SICAF de ${fmtCnpj(c)} baixado${r?.razaoSocial ? ` (${r.razaoSocial})` : ''}` }
        : { ok: false, texto: `✗ SICAF de ${fmtCnpj(c)} não baixado: ${motivoSicaf(r)}` });
    }
  } finally {
    buscandoSicaf = false;
  }
  return linhas;
}

function mostrarLinhas(linhas, andamento = '') {
  const msg = el('sp-drop-msg');
  msg.style.display = linhas.length || andamento ? '' : 'none';
  msg.innerHTML = linhas.map(l => `<span class="${l.ok ? 'sp-ok' : 'sp-falta'}">${esc(l.texto)}</span>`).join('') +
    (andamento ? `<span class="sp-dica">🔎 ${esc(andamento)}</span>` : '');
}

async function baixarSicafQueFaltam() {
  const faltam = itens.filter(i => i.marcado && !i.temSicaf && i.cnpj.length === 14).map(i => i.cnpj);
  if (!faltam.length) return;
  const b = el('sp-btn-sicaf');
  b.disabled = true;
  const linhas = await buscarSicaf(faltam, t => { b.textContent = `🔎 ${t}`; });
  b.disabled = false;
  b.textContent = '🔎 Baixar do SICAF as declarações que faltam';
  await carregarItens();
  renderLista();
  mostrarLinhas(linhas);
}

// ── PDF arrastado: subprocesso sem empenho ──────────────────────────────────

async function lerPdfsArrastados(files) {
  const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!pdfs.length || rodando) return;
  const msg = el('sp-drop-msg');
  msg.style.display = '';
  msg.textContent = `Lendo ${pdfs.length} PDF(s)…`;
  const linhas = [];
  const marcar = new Set();
  const { [AVULSAS_KEY]: guardadas = [] } = await chrome.storage.local.get(AVULSAS_KEY);
  const avulsas = [...guardadas];
  for (const file of pdfs) {
    try {
      const buf = await file.arrayBuffer();
      const copia = buf.slice(0);   // o original vai para o pdf.js; a cópia é o arquivo anexado no SILOMS
      const texto = await extractPdfText(buf);
      // Declaração do SICAF: vai anexada ao subprocesso das solicitações do mesmo CNPJ
      const declaracao = lerDeclaracaoSicaf(texto);
      if (declaracao) {
        await guardarPdf(chaveSicaf(declaracao.cnpj), file.name, copia);
        linhas.push({ ok: true, texto: `✓ ${file.name}: declaração do SICAF de ${fmtCnpj(declaracao.cnpj)}` });
        continue;
      }
      const p = parseSolicitacaoEmpenho(texto);
      if (!p.ok || !p.solicitacao) {
        linhas.push({ ok: false, texto: `✗ ${file.name}: não reconheci como solicitação de empenho${p.error ? ` (${p.error})` : ''}` });
        continue;
      }
      const numero = String(p.solicitacao).trim();
      await guardarPdf(chaveSolicitacao(numero), file.name, copia);
      const naLista = itens.find(i => i.numero === numero && !i.avulsa);
      if (naLista) {
        // Já passou pela fila de empenho: vale aquele registro, só completa o PAG
        if (!naLista.pag && p.pag) naLista.pag = p.pag;
      } else {
        const k = avulsas.findIndex(a => a.solicitacao === numero);
        const nova = {
          solicitacao: numero, data: new Date().toISOString(), arquivo: file.name,
          fornecedor: p.fornecedorNome ?? '', cnpj: String(p.fornecedorCnpj ?? '').replace(/\D/g, ''),
          pag: p.pag ?? '', ugCred: p.ugCred ?? '',
        };
        // Arrastada de novo: atualiza os dados e mantém o subprocesso que já tiver
        if (k >= 0) avulsas[k] = { ...avulsas[k], ...nova, subprocesso: avulsas[k].subprocesso ?? '' };
        else avulsas.push(nova);
      }
      const jaTem = (naLista ?? avulsas.find(a => a.solicitacao === numero))?.subprocesso;
      if (!jaTem) marcar.add(numero);
      linhas.push({ ok: true, texto: `✓ ${numero}${p.fornecedorNome ? ` — ${p.fornecedorNome}` : ''}` +
        (jaTem ? ` (já tem subprocesso ${jaTem}: marque só se quiser outro)` : !p.pag ? ' (sem PAG no PDF: preencha abaixo)' : '') });
    } catch (e) {
      linhas.push({ ok: false, texto: `✗ ${file.name}: ${e?.message ?? e}` });
    }
  }
  await chrome.storage.local.set({ [AVULSAS_KEY]: avulsas.slice(-200) });
  await carregarItens();
  for (const i of itens) if (marcar.has(i.numero)) i.marcado = true;
  renderLista();
  mostrarLinhas(linhas);
  // Declaração do SICAF de quem ainda não tem: busca agora no SICAF aberto
  const semSicaf = itens.filter(i => marcar.has(i.numero) && !i.temSicaf && i.cnpj.length === 14).map(i => i.cnpj);
  if (semSicaf.length) {
    linhas.push(...await buscarSicaf(semSicaf, t => mostrarLinhas(linhas, t)));
    await carregarItens();
    renderLista();
    mostrarLinhas(linhas);
  }
}

async function tirarAvulsa(numero) {
  const { [AVULSAS_KEY]: lista = [] } = await chrome.storage.local.get(AVULSAS_KEY);
  await chrome.storage.local.set({ [AVULSAS_KEY]: lista.filter(a => a.solicitacao !== numero) });
  itens = itens.filter(i => !(i.avulsa && i.numero === numero));
  renderLista();
}

// ── Configuração ─────────────────────────────────────────────────────────────

async function salvarConfig() {
  await chrome.storage.local.set({ [CONFIG_KEY]: config });
}

// ── Dados da unidade (ePAG e fluxo) ─────────────────────────────────────────
const unidadeOk = () => !!(config.epag && config.fluxo);
const faltaUnidade = () => [!config.epag && 'a unidade do ePAG', !config.fluxo && 'o nome do fluxo'].filter(Boolean).join(' e ');

function renderUnidade(salvoAgora = false) {
  const resumo = unidadeOk() && !editandoUnidade;
  el('sp-unidade-form').style.display = resumo ? 'none' : '';
  el('sp-unidade-resumo').style.display = resumo ? '' : 'none';
  el('sp-unidade').classList.toggle('sp-unidade-falta', !unidadeOk());
  if (resumo) {
    el('sp-unidade-texto').innerHTML = `ePAG <b>${esc(config.epag)}</b> · fluxo <b>${esc(config.fluxo)}</b>` +
      (salvoAgora ? ' <span class="sp-ok">✓ salvo</span>' : '');
  }
}

async function salvarUnidade() {
  config.epag = el('sp-cfg-epag').value.replace(/\s+/g, ' ').trim();
  config.fluxo = el('sp-cfg-fluxo').value.replace(/\s+/g, ' ').trim();
  await salvarConfig();
  if (unidadeOk()) {
    editandoUnidade = false;
    renderUnidade(true);
  } else {
    el('sp-cfg-msg').textContent = `Salvo. Falta preencher ${faltaUnidade()}.`;
    renderUnidade();
  }
}

function renderConfig() {
  el('sp-cfg-epag').value = config.epag;
  el('sp-cfg-fluxo').value = config.fluxo;
  renderUnidade();
  el('sp-cfg-planilha').value = config.planilha;
  const total = config.responsaveis.reduce((s, r) => s + (r.peso || 0), 0);
  el('sp-resp-lista').innerHTML = config.responsaveis.length
    ? config.responsaveis.map((r, k) => `<div class="sp-resp"><span>${esc(r.nome)}</span>
        <span class="sp-pct">${total ? Math.round(r.peso / total * 100) : 0}%</span>
        <button class="sp-resp-rm eg-btn eg-btn-danger" data-k="${k}" title="Remover">✕</button></div>`).join('')
    : '<div class="sp-dica">Nenhum responsável — o subprocesso vai sem responsável para a planilha.</div>';
}

// ── Criar ────────────────────────────────────────────────────────────────────

async function criar() {
  let sel = itens.filter(i => i.marcado);
  if (!sel.length || buscandoSicaf) return;
  if (sel.some(i => !i.pag.trim())) { alert('Preencha o PAG das solicitações marcadas.'); return; }
  // Antes de criar, tenta baixar as declarações do SICAF que faltam (com o SICAF aberto)
  const semSicaf = sel.filter(i => !i.temSicaf && i.cnpj.length === 14).map(i => i.cnpj);
  if (semSicaf.length && await abaDoSicaf()) {
    const linhas = await buscarSicaf(semSicaf, t => mostrarMsg(`Antes de criar: ${t}`, 'info'));
    mostrarMsg('', 'info');
    await carregarItens();
    renderLista();
    mostrarLinhas(linhas);
    sel = itens.filter(i => i.marcado);
  }
  const semDoc = sel.filter(i => !i.temSol || !i.temSicaf);
  if (semDoc.length && !confirm(`${semDoc.length} subprocesso(s) vão sem algum dos documentos:\n\n` +
      semDoc.map(i => `• ${i.numero}: ${[!i.temSol && 'solicitação', !i.temSicaf && 'SICAF'].filter(Boolean).join(' e ')}`).join('\n') +
      (semDoc.some(i => !i.temSicaf) ? '\n\nPara o SICAF ir junto: abra o SICAF numa aba, faça login e clique em Cancelar e depois em Criar de novo.' : '') +
      '\n\nOK: criar assim mesmo · Cancelar: voltar')) return;
  // O que foi digitado e não salvo vale para esta rodada (e fica salvo)
  if (el('sp-unidade-form').style.display !== 'none') await salvarUnidade();
  // Sem ePAG ou fluxo: só avisa — o robô cria e deixa o campo para completar no SILOMS
  if (!unidadeOk() && !confirm(`Falta preencher ${faltaUnidade()} no quadro "Dados da sua unidade no SILOMS".\n\n` +
      `O robô cria os subprocessos e deixa ${!config.epag && !config.fluxo ? 'esses campos' : 'esse campo'} para você completar no SILOMS.\n\n` +
      'OK: criar assim mesmo · Cancelar: voltar e preencher')) {
    editandoUnidade = true;
    renderUnidade();
    el(!config.epag ? 'sp-cfg-epag' : 'sp-cfg-fluxo').focus();
    return;
  }
  await conferirSiloms();
  if (!abaSiloms) { alert(el('sp-siloms').textContent); return; }

  const fila = sel.map(i => ({
    numero: i.numero, nome: i.nome.trim(), pag: i.pag.trim(), ne: i.neReal, responsavel: sortearResponsavel(),
    docs: [
      { tipo: 'sol', rotulo: 'solicitação', chave: chaveSolicitacao(i.numero), disponivel: i.temSol,
        arquivo: `Solicitacao_de_Empenho_${i.numero}.pdf`, assunto: `Solicitação de Empenho ${i.numero}` },
      { tipo: 'sicaf', rotulo: 'declaração do SICAF', chave: chaveSicaf(i.cnpj), disponivel: i.temSicaf,
        arquivo: `SICAF_${i.cnpj || 'sem_cnpj'}.pdf`, assunto: `Declaração SICAF - ${i.fornecedor}`.slice(0, 120) },
    ],
  }));
  // Aba em primeiro plano: em segundo plano o navegador atrasa os tempos do robô
  try { await chrome.tabs.update(abaSiloms.id, { active: true }); } catch { /* segue */ }
  const r = await chrome.tabs.sendMessage(abaSiloms.id, {
    type: 'SUBPROC_INICIAR', items: fila,
    config: { epag: config.epag, fluxo: config.fluxo, planilha: config.planilha },
  }).catch(e => ({ ok: false, erro: e.message }));
  if (!r?.ok) { mostrarMsg('Não iniciou: ' + (r?.erro || 'a aba do SILOMS não respondeu — recarregue-a (F5)'), 'erro'); return; }
  el('sp-resultado').innerHTML = '';
  mostrarMsg(`Criando ${fila.length} subprocesso(s)… acompanhe abaixo. Não mexa na aba do SILOMS enquanto o robô trabalha.`, 'info');
}

async function parar() {
  const abas = await chrome.tabs.query({ url: '*://*.siloms.intraer/*' });
  for (const a of abas) await chrome.tabs.sendMessage(a.id, { type: 'SUBPROC_ABORTAR' }).catch(() => {});
}

function mostrarMsg(texto, tipo) {
  const m = el('sp-andamento');
  m.textContent = texto;
  m.className = 'sp-msg sp-' + tipo;
  m.style.display = texto ? '' : 'none';
}

// ── Andamento (vem da aba do SILOMS pelo storage) ────────────────────────────

function mostrarProg(p) {
  rodando = !!p?.running;
  el('sp-btn-criar').style.display = rodando ? 'none' : '';
  el('sp-btn-parar').style.display = rodando ? '' : 'none';
  const barra = el('sp-barra');
  barra.style.display = rodando ? '' : 'none';
  if (p?.total) barra.firstElementChild.style.width = Math.round(p.cur / p.total * 100) + '%';
  if (p?.sub) mostrarMsg((rodando && p.total ? `${p.cur} de ${p.total} — ` : '') + p.sub, rodando ? 'info' : p.concluido ? 'ok' : 'aviso');
  renderLista();
}

function mostrarLog(linhas) {
  const box = el('sp-log');
  box.style.display = linhas?.length ? '' : 'none';
  box.innerHTML = (linhas ?? []).map(l => `<div class="log-line log-${l.lvl === 'err' ? 'error' : l.lvl === 'ok' ? 'success' : l.lvl === 'warn' ? 'warn' : 'info'}">${esc(l.line)}</div>`).join('');
  box.scrollTop = box.scrollHeight;
}

const ROTULO_DOC = { sol: 'Solicitação', sicaf: 'SICAF' };
const ICONE = { ok: '✓', faltou: '— faltou o PDF', erro: '✗', conferir: '⚠ conferir', enviado: '⚠ conferir' };

async function mostrarResultado(r) {
  const box = el('sp-resultado');
  if (!r?.results?.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="sp-res-titulo">RESULTADO</div>` + r.results.map(x => {
    const erro = String(x.docNr).startsWith('ERRO');
    return `<div class="sp-res ${erro ? 'sp-res-erro' : ''}">
      <div><b>${esc(x.numero)}</b> → ${erro ? `<span class="sp-falta">${esc(x.docNr.replace(/^ERRO:\s*/, ''))}</span>` : `subprocesso <b>${esc(x.docNr)}</b>`}
        ${x.responsavel ? `<span class="sp-forn">${esc(x.responsavel)}</span>` : ''}</div>
      ${(x.docs ?? []).map(d => `<div class="sp-res-doc ${d.status === 'ok' ? 'sp-ok' : 'sp-falta'}">${ROTULO_DOC[d.tipo] ?? d.tipo}: ${ICONE[d.status] ?? d.status}${d.motivo ? ` — ${esc(d.motivo)}` : ''}</div>`).join('')}
    </div>`;
  }).join('');
  // Anota o subprocesso no registro dos empenhos e nas arrastadas (a fila seguinte já sabe)
  const d = await chrome.storage.local.get([REGISTRO_KEY, AVULSAS_KEY]);
  const criados = new Map(r.results.filter(x => !String(x.docNr).startsWith('ERRO')).map(x => [x.numero, x]));
  const avulsas = d[AVULSAS_KEY] ?? [];
  if (avulsas.some(a => criados.has(a.solicitacao) && a.subprocesso !== criados.get(a.solicitacao).docNr)) {
    await chrome.storage.local.set({ [AVULSAS_KEY]: avulsas.map(a => criados.has(a.solicitacao)
      ? { ...a, subprocesso: criados.get(a.solicitacao).docNr } : a) });
  }
  if (criados.size) {
    // Todos os registros da solicitação (também os de não empenhada: a lista avisa
    // "já tem subprocesso" e não deixa criar outro sem querer)
    const lista = (d[REGISTRO_KEY] ?? []).map(reg => criados.has(reg.solicitacao)
      ? { ...reg, subprocesso: criados.get(reg.solicitacao).docNr,
          subprocessoDocs: (criados.get(reg.solicitacao).docs ?? []).map(x => `${ROTULO_DOC[x.tipo] ?? x.tipo}: ${x.status}`).join(', ') }
      : reg);
    await chrome.storage.local.set({ [REGISTRO_KEY]: lista });
  }
}

// ── Montagem ─────────────────────────────────────────────────────────────────

export function setupSubprocessos(contexto) {
  ctx = contexto;
  el('sp-voltar').addEventListener('click', () => ctx.voltar());
  el('sp-btn-criar').addEventListener('click', criar);
  el('sp-btn-parar').addEventListener('click', parar);
  el('sp-btn-sicaf').addEventListener('click', baixarSicafQueFaltam);
  el('sp-btn-recarregar').addEventListener('click', async () => { await carregarItens(); renderLista(); conferirSiloms(); });

  // PDF da solicitação direto nesta tela (subprocesso sem empenho). O painel inteiro
  // aceita o arrasto quando esta tela está aberta (panel.js já evita o padrão do navegador).
  const zona = el('sp-drop');
  const arquivo = el('sp-file');
  const telaAberta = () => document.getElementById('screen-subprocessos')?.classList.contains('active');
  zona.addEventListener('click', () => { if (!rodando) arquivo.click(); });
  zona.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !rodando) { e.preventDefault(); arquivo.click(); } });
  arquivo.addEventListener('change', async () => {
    const files = Array.from(arquivo.files ?? []);
    arquivo.value = '';   // permite escolher o mesmo arquivo de novo
    await lerPdfsArrastados(files);
  });
  document.addEventListener('dragover', e => { if (telaAberta()) { e.preventDefault(); zona.classList.add('drag-over'); } });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) zona.classList.remove('drag-over'); });
  document.addEventListener('drop', async e => {
    zona.classList.remove('drag-over');
    if (!telaAberta()) return;
    e.preventDefault();
    await lerPdfsArrastados(Array.from(e.dataTransfer?.files ?? []));
  });

  el('sp-lista').addEventListener('click', e => {
    const b = e.target.closest('.sp-rm');
    if (!b) return;
    e.preventDefault();   // o botão está dentro do label: não muda a marcação
    const i = itens[Number(b.closest('.sp-item').dataset.k)];
    if (i?.avulsa) tirarAvulsa(i.numero);
  });
  el('sp-lista').addEventListener('change', e => {
    const card = e.target.closest('.sp-item');
    if (!card) return;
    const i = itens[Number(card.dataset.k)];
    if (e.target.classList.contains('sp-chk')) { i.marcado = e.target.checked; card.classList.toggle('sp-off', !i.marcado); }
    renderResumo();
  });
  el('sp-lista').addEventListener('input', e => {
    const card = e.target.closest('.sp-item');
    if (!card) return;
    const i = itens[Number(card.dataset.k)];
    if (e.target.classList.contains('sp-pag')) i.pag = e.target.value;
    if (e.target.classList.contains('sp-nome')) i.nome = e.target.value;
    renderResumo();
  });

  el('sp-cfg-planilha').addEventListener('change', () => { config.planilha = el('sp-cfg-planilha').value.trim(); salvarConfig(); });
  el('sp-cfg-salvar').addEventListener('click', salvarUnidade);
  for (const id of ['sp-cfg-epag', 'sp-cfg-fluxo']) {
    el(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); salvarUnidade(); } });
  }
  el('sp-cfg-alterar').addEventListener('click', () => {
    editandoUnidade = true;
    renderUnidade();
    el('sp-cfg-msg').textContent = 'Altere e clique em Salvar.';
    el('sp-cfg-epag').focus();
  });
  el('sp-resp-add').addEventListener('click', () => {
    const nome = el('sp-resp-nome').value.trim().toUpperCase();
    const peso = Math.max(1, parseInt(el('sp-resp-peso').value, 10) || 0);
    if (!nome) return;
    config.responsaveis = [...config.responsaveis.filter(r => r.nome !== nome), { nome, peso }];
    el('sp-resp-nome').value = '';
    salvarConfig();
    renderConfig();
  });
  el('sp-resp-lista').addEventListener('click', e => {
    const b = e.target.closest('.sp-resp-rm');
    if (!b) return;
    config.responsaveis.splice(Number(b.dataset.k), 1);
    salvarConfig();
    renderConfig();
  });

  chrome.storage.onChanged.addListener((mud, area) => {
    if (area !== 'local') return;
    if (mud.subproc_prog) mostrarProg(mud.subproc_prog.newValue);
    if (mud.subproc_log) mostrarLog(mud.subproc_log.newValue);
    if (mud.subproc_resultado) mostrarResultado(mud.subproc_resultado.newValue).then(async () => { await carregarItens(); renderLista(); });
  });
}

export async function abrirSubprocessos() {
  ctx.showScreen('subprocessos');
  await carregarItens();
  renderConfig();
  const d = await chrome.storage.local.get(['subproc_prog', 'subproc_log', 'subproc_resultado']);
  mostrarLog(d.subproc_log);
  await mostrarResultado(d.subproc_resultado);
  // Andamento salvo de antes só vale como "em andamento" se a aba confirmar
  rodando = false;
  renderLista();
  await conferirSiloms();
  const r = abaSiloms ? await chrome.tabs.sendMessage(abaSiloms.id, { type: 'SUBPROC_PING' }).catch(() => null) : null;
  mostrarProg({ ...(d.subproc_prog ?? {}), running: !!r?.running });
}
