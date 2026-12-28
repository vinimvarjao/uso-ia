'use strict';
// Ordem dos planos (e das cores): a do config.json da VPS; o que faltar entra na ordem das contas.
let PLANOS = ['Outros'], raiz = '';
const semOrigem = conta => (conta || '').replace(/ \((VPS|PC)\)$/, '');
const cor = p => `var(--s${PLANOS.indexOf(p) + 1})`;
const planoDe = conta => { const p = semOrigem(conta); return PLANOS.includes(p) ? p : 'Outros'; };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt = n => n >= 1e6 ? (n / 1e6).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' mi' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString('pt-BR') + ' mil' : String(Math.round(n));
const diaDe = d => new Date(d).toLocaleDateString('sv-SE', {timeZone: 'America/Fortaleza'});
const quando = d => new Date(d).toLocaleString('pt-BR', {timeZone: 'America/Fortaleza', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}).replace('.,', ',');
const diaBR = s => s.slice(8) + '/' + s.slice(5, 7);
const mediana = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const GATILHO = {dm: 'Conversa direta', mention: 'Menção em grupo', router: 'Roteamento de mensagem'};
const estado = {periodo: '7', de: '', ate: '', origem: 'tudo', grupo: 'quem', cache: false};
let linhas = [], contas = [], historico = [], atividade = [], pcAte = 0, contextos = [], todosContextos = false;
const GRANDE = 2e5;

// Divide o uso de uma janela: o que subiu sem nada rodar no agentes.chat nem no PC veio de outras fontes.
function divide(plano, janela, fim, usado) {
  const leituras = historico.filter(h => planoDe(h.conta) === plano && h.janela === janela && Math.abs(new Date(h.renova) - fim) < 36e5)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  let maior = leituras[0]?.usado ?? usado, visto = 0, fora = 0, ultima = new Date(leituras[0]?.at || 0).getTime();
  const antes = Math.min(maior, usado);
  for (const h of leituras.slice(1)) {
    const t = new Date(h.at).getTime();
    if (t > pcAte) break; // o PC ainda não enviou o que fez depois disso
    const subiu = h.usado - maior;
    if (subiu > 0) {
      const rodou = atividade.some(a => (!a.conta || planoDe(a.conta) === plano) &&
        new Date(a.de).getTime() <= t + 12e4 && (a.ate ? new Date(a.ate).getTime() : Infinity) >= ultima - 12e4);
      if (rodou) visto += subiu; else fora += subiu;
      maior = h.usado;
    }
    ultima = t;
  }
  return {visto, fora, antes, resto: Math.max(0, usado - visto - fora - antes), desde: leituras[0]?.at};
}


const valor = l => l.novo + (estado.cache ? l.cache : 0);
const soma = ls => ls.reduce((a, l) => a + valor(l), 0);
function agrupa(ls, chave) { const m = new Map(); for (const l of ls) { const k = chave(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); } return m; }
function diasAtras(n) { const r = []; for (let i = n - 1; i >= 0; i--) r.push(diaDe(Date.now() - i * 864e5)); return r; }
const soDia = s => new Date(s + 'T12:00:00-03:00').getTime();
function intervalo(de, ate) { const r = []; for (let t = soDia(de); t <= soDia(ate); t += 864e5) r.push(diaDe(t)); return r; }
function diasDoPeriodo() {
  const p = estado.periodo, hoje = diaDe(Date.now()), ontem = diaDe(Date.now() - 864e5);
  if (p === 'hoje') return [hoje];
  if (p === 'ontem') return [ontem];
  if (p === 'mes') return intervalo(hoje.slice(0, 8) + '01', hoje);
  if (p === 'mespassado') { const fim = diaDe(soDia(hoje.slice(0, 8) + '01') - 864e5); return intervalo(fim.slice(0, 8) + '01', fim); }
  if (p === 'livre') { const a = estado.de || hoje, b = estado.ate || hoje; return intervalo(a < b ? a : b, a < b ? b : a).slice(-366); }
  return diasAtras(Number(p));
}

// De onde vem cada linha: no agentes.chat é um agente, no PC é uma pasta.
const ICONES = {
  agentes: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="5" width="11" height="8.5" rx="2.5"/><path d="M8 5V2.5M6 8.5v1.5M10 8.5v1.5"/></svg>',
  pc: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 4.25c0-.7.55-1.25 1.25-1.25h3l1.5 1.75H13c.7 0 1.25.55 1.25 1.25v5.75c0 .7-.55 1.25-1.25 1.25H3c-.7 0-1.25-.55-1.25-1.25z"/></svg>'
};
const pasta = q => q === raiz ? q + ' (pasta raiz)' : q;
const chaveQuem = l => l.origem + '|' + l.quem;
const chaveTarefa = l => chaveQuem(l) + '|' + l.tarefa;
const onde = l => `<span class="origem">${l.origem === 'pc' ? 'PC' : 'agentes.chat'}</span><span class="quem">${ICONES[l.origem]}${l.origem === 'pc' ? 'pasta ' + esc(pasta(l.quem)) : 'agente ' + esc(l.quem)}</span>`;

function planos() {
  const porPlano = new Map();
  for (const c of contas) {
    if (!c.uso || !c.uso.windows) continue;
    const p = planoDe(c.conta), atual = porPlano.get(p);
    if (!atual || c.uso.at > atual.at) porPlano.set(p, c.uso);
  }
  $('#planos').innerHTML = PLANOS.filter(p => porPlano.has(p)).map(p => {
    const uso = porPlano.get(p);
    const janelas = uso.windows.filter(w => w.kind === 'five_hour' || w.kind === 'seven_day').map(w => {
      const total = w.kind === 'five_hour' ? 5 * 36e5 : 7 * 864e5, fim = new Date(w.resetsAt).getTime(), agora = Date.now();
      const venceu = fim <= agora, usado = venceu ? 0 : w.usedPercent, passou = venceu ? 0 : Math.min(1, Math.max(0, 1 - (fim - agora) / total));
      let aviso = '';
      if (usado >= 100) aviso = 'Limite atingido.';
      else if (passou > .1 && usado > 20 && usado / 100 > passou) aviso = `Nesse ritmo acaba ${quando(fim - total + passou * total * 100 / usado)}.`;
      const d = venceu ? {visto: 0, fora: 0, antes: 0, resto: 0} : divide(p, w.kind, fim, usado);
      const semDivisao = d.antes + d.resto;
      const fatias = `<i style="left:0;width:${d.visto}%;background:${cor(p)}"></i><i class="fora" style="left:${d.visto}%;width:${d.fora}%;color:${cor(p)}"></i><i class="semdado" style="left:${d.visto + d.fora}%;width:${semDivisao}%;background:${cor(p)}"></i>`;
      const partes = venceu || !usado ? '' : `<dl class="partes"><div><dt>agentes.chat ou PC</dt><dd>${d.visto}%</dd></div><div><dt>Outras fontes, no mínimo</dt><dd>${d.fora}%</dd></div><div><dt>Sem separar</dt><dd>${semDivisao}%</dd></div></dl>`;
      return `<div class="janela"><div class="topo"><span>${w.kind === 'five_hour' ? 'Janela de 5 horas' : 'Semana'}</span><strong>${Math.max(0, 100 - usado)}% livre</strong></div>
        <div class="trilho" role="img" aria-label="${usado}% usado, ${Math.round(passou * 100)}% do período passou">${fatias}${venceu ? '' : `<b style="left:${passou * 100}%"></b>`}</div>
        <div class="fraco">${usado}% usado · ${venceu ? 'já renovou' : 'renova ' + quando(fim)}</div>${partes}${aviso ? `<div class="aviso">${aviso}</div>` : ''}</div>`;
    }).join('');
    return `<div class="plano"><h3><span class="ponto" style="background:${cor(p)}"></span>${esc(p)}</h3>${janelas}<div class="fraco">Lido ${quando(uso.at)}</div></div>`;
  }).join('') || '<p>Sem leitura de limites ainda.</p>';
}

function anormal() {
  const achados = [], recentes = new Set(diasAtras(2));
  // Rotinas: a última execução contra o costume das anteriores.
  for (const [nome, ls] of agrupa(linhas.filter(l => l.rotina), l => l.tarefa)) {
    const execs = [...agrupa(ls, l => l.id).values()].map(x => ({at: x[0].at, v: x.reduce((a, l) => a + l.novo, 0), alterada: x[0].alterada})).sort((a, b) => a.at < b.at ? -1 : 1);
    if (execs.length < 4) continue;
    const ult = execs.at(-1), costume = mediana(execs.slice(0, -1).map(e => e.v));
    if (ult.v > 2 * costume && Date.now() - new Date(ult.at) < 7 * 864e5)
      achados.push({p: ult.v / costume, t: `<strong>${esc(nome)}</strong> gastou ${fmt(ult.v)} na última execução. O costume é ${fmt(costume)}.`,
        s: onde(ls[0]) + ' ' + quando(ult.at) + (ult.alterada ? ` · rotina alterada pela última vez em ${diaBR(diaDe(ult.alterada))}` : '')});
  }
  // Agentes e projetos: um dia recente contra os dias ativos das duas semanas anteriores.
  for (const [, ls] of agrupa(linhas, chaveQuem)) {
    const porDia = agrupa(ls, l => l.dia);
    for (const d of recentes) {
      if (!porDia.has(d)) continue;
      const v = porDia.get(d).reduce((a, l) => a + l.novo, 0), limite = diaDe(new Date(d + 'T12:00:00-03:00') - 14 * 864e5);
      const antes = [...porDia].filter(([k]) => k < d && k >= limite).map(([, x]) => x.reduce((a, l) => a + l.novo, 0));
      if (antes.length < 3) continue;
      const costume = mediana(antes);
      if (v > 2 * costume && v > 1e5) achados.push({p: v / costume, t: `<strong>${esc(ls[0].origem === 'pc' ? pasta(ls[0].quem) : ls[0].quem)}</strong> gastou ${fmt(v)} em ${diaBR(d)}. Um dia normal é ${fmt(costume)}.`, s: onde(ls[0])});
    }
  }
  $('#anormal').innerHTML = achados.sort((a, b) => b.p - a.p).slice(0, 8).map(a =>
    `<li>${a.t} <span class="aviso">${a.p.toLocaleString('pt-BR', {maximumFractionDigits: 1})}×</span><div class="meta contexto">${a.s}</div></li>`).join('')
    || '<li class="fraco">Nada passou do dobro do costume. Só entra aqui o que já tem pelo menos três medições para comparar.</li>';
}

const daOrigem = l => estado.origem === 'tudo' || l.origem === estado.origem;
function filtradas() { const dias = new Set(diasDoPeriodo()); return linhas.filter(l => dias.has(l.dia) && daOrigem(l)); }

let colunas = new Map();
function cabecalho(dia) {
  const unidade = estado.cache ? 'com releitura de cache' : 'novos, sem releitura de cache';
  const ls = dia ? colunas.get(dia) || [] : filtradas(), dias = diasDoPeriodo();
  const nome = dia ? 'em ' + diaBR(dia) : dias.length === 1 ? 'em ' + diaBR(dias[0]) : `de ${diaBR(dias[0])} a ${diaBR(dias.at(-1))}`;
  $('#total').innerHTML = `${fmt(soma(ls))} <span>tokens ${unidade}, ${nome}</span>`;
  $('#detalhe-total').innerHTML = ['agentes', 'pc'].map(o => `<span>${o === 'pc' ? 'PC' : 'agentes.chat'}: <strong>${fmt(soma(ls.filter(l => l.origem === o)))}</strong></span>`).join('');
}

function grafico() {
  const escolhidos = diasDoPeriodo(), marcados = new Set(escolhidos);
  // Com um dia só, os seis anteriores aparecem apagados, para comparar.
  const dias = escolhidos.length >= 7 ? escolhidos : intervalo(diaDe(soDia(escolhidos.at(-1)) - 6 * 864e5), escolhidos.at(-1));
  const visiveis = new Set(dias), base = linhas.filter(l => visiveis.has(l.dia) && daOrigem(l));
  colunas = agrupa(base, l => l.dia);
  const L = Math.max(320, $('#grafico').clientWidth), A = 200, esq = 44;
  const max = Math.max(1, ...dias.map(d => soma(colunas.get(d) || []))), passo = (L - esq) / dias.length, larg = Math.max(2, Math.min(24, passo - 2));
  let svg = '';
  for (const f of [0, .5, 1]) { const y = A - f * (A - 10); svg += `<line x1="${esq}" x2="${L}" y1="${y}" y2="${y}" stroke="var(--linha)"/><text x="0" y="${y + 4}">${f ? fmt(max * f) : '0'}</text>`; }
  const cada = Math.ceil(dias.length / ((L - esq) / 48));
  dias.forEach((d, i) => {
    const x = esq + i * passo + (passo - larg) / 2, doDia = colunas.get(d) || [];
    let y = A, r = '';
    for (const p of PLANOS) { const v = soma(doDia.filter(l => l.plano === p)); if (!v) continue; const h = v / max * (A - 10); y -= h; r += `<rect x="${x}" y="${y}" width="${larg}" height="${Math.max(1, h - (h > 4 ? 2 : 0))}" rx="2" fill="${cor(p)}"/>`; }
    svg += `<g class="col${marcados.has(d) ? '' : ' fora-do-periodo'}" tabindex="0" data-d="${d}" data-x="${x + larg / 2}" aria-label="${diaBR(d)}: ${fmt(soma(doDia))}"><rect x="${esq + i * passo}" y="0" width="${passo}" height="${A}" fill="transparent"/>${r}</g>`;
    if ((dias.length - 1 - i) % cada === 0) svg += `<text x="${x + larg / 2}" y="${A + 16}" text-anchor="middle">${diaBR(d)}</text>`;
  });
  $('#grafico').innerHTML = `<svg viewBox="0 0 ${L} ${A + 22}" role="group" aria-label="Tokens por dia e por plano">${svg}</svg><div id="balao" hidden></div>`;
  $('#legenda').innerHTML = PLANOS.filter(p => base.some(l => l.plano === p)).map(p => `<li><span class="ponto" style="background:${cor(p)}"></span>${p}</li>`).join('');
}

function mostraDia(col) {
  const d = col.dataset.d, ls = colunas.get(d) || [], balao = $('#balao');
  const partes = PLANOS.map(p => [p, soma(ls.filter(l => l.plano === p))]).filter(x => x[1] > 0);
  balao.innerHTML = `<div class="linha"><strong>${diaBR(d)}</strong><strong>${fmt(soma(ls))}</strong></div>` +
    partes.map(([p, v]) => `<div class="linha"><span><span class="ponto" style="background:${cor(p)}"></span>${p}</span><span>${fmt(v)}</span></div>`).join('');
  balao.hidden = false;
  // Ao lado da barra apontada, sem sair do gráfico.
  const caixa = $('#grafico').clientWidth, x = Number(col.dataset.x) * caixa / Math.max(320, caixa);
  balao.style.left = (x + 16 + balao.offsetWidth <= caixa ? x + 16 : Math.max(0, x - 16 - balao.offsetWidth)) + 'px';
  cabecalho(d);
}
function escondeDia() { if ($('#balao')) $('#balao').hidden = true; cabecalho(); }

const item = (titulo, meta, v, base) => `<div class="item"><span class="nome">${titulo}</span><span><strong>${fmt(v)}</strong> <span class="fraco">${Math.round(v / base * 100)}%</span></span></div>${meta ? `<div class="meta">${meta}</div>` : ''}`;
const ramo = l => l.ramoDe ? `<span>ramificação de “${esc(l.ramoDe)}”</span>` : '';
const maiores = (ls, chave) => [...agrupa(ls, chave)].map(([k, x]) => [k, soma(x), x]).filter(g => g[1] > 0).sort((a, b) => b[1] - a[1]);

// Título e linha de contexto de um grupo, conforme a aba.
function rotulo(k, x) {
  const l = x[0];
  if (estado.grupo === 'quem') return [esc(l.origem === 'pc' ? pasta(l.quem) : l.quem), `<span class="origem">${l.origem === 'pc' ? 'PC' : 'agentes.chat'}</span><span class="quem">${ICONES[l.origem]}${l.origem === 'pc' ? 'pasta' : 'agente'}</span>`];
  if (estado.grupo === 'tarefa') return [esc(l.tarefa), onde(l) + (l.rotina ? '<span>rotina</span>' : '') + ramo(l)];
  return [esc(k), ''];
}

function detalhe(x, total) {
  if (estado.grupo === 'tarefa') {
    const execs = [...agrupa(x, l => l.id + l.dia).values()].sort((a, b) => a[0].at < b[0].at ? 1 : -1);
    return `<h4>Execuções</h4>` + execs.slice(0, 10).map(e => `<div class="sub">${item(e[0].origem === 'pc' ? diaBR(e[0].dia) : quando(e[0].at), esc([...new Set(e.map(l => l.modelo))].join(', ')), soma(e), total)}</div>`).join('')
      + (execs.length > 10 ? `<p class="fraco">Mostrando as 10 mais recentes de ${execs.length}.</p>` : '');
  }
  const porOrigem = estado.grupo === 'quem' ? '' : `<p class="fraco">De onde vem: ${maiores(x, l => l.origem).map(([o, v]) => `${o === 'pc' ? 'PC' : 'agentes.chat'} ${Math.round(v / total * 100)}%`).join(', ')}</p>`;
  const tarefas = maiores(x, chaveTarefa);
  return porOrigem + `<h4>Maiores gastos</h4>` + tarefas.slice(0, 8).map(([, v, t]) => `<div class="sub">${item(esc(t[0].tarefa), onde(t[0]) + ramo(t[0]), v, total)}</div>`).join('')
    + (tarefas.length > 8 ? `<p class="fraco">Mais ${tarefas.length - 8} tarefas menores.</p>` : '');
}

function ranking(ls) {
  const chave = {quem: chaveQuem, tarefa: chaveTarefa, plano: l => l.plano, modelo: l => l.modelo}[estado.grupo];
  const grupos = maiores(ls, chave), total = soma(ls), max = grupos[0]?.[1] || 1;
  const abertos = new Set([...document.querySelectorAll('#ranking details[open]')].map(d => d.dataset.k));
  $('#ranking').innerHTML = grupos.slice(0, 20).map(([k, v, x]) => {
    const barra = PLANOS.map(p => `<i style="width:${soma(x.filter(l => l.plano === p)) / max * 100}%;background:${cor(p)}"></i>`).join('');
    const [titulo, meta] = rotulo(k, x), id = esc(estado.grupo + '|' + k);
    return `<details data-k="${id}"${abertos.has(estado.grupo + '|' + k) ? ' open' : ''}><summary>${item(titulo, meta, v, total)}<div class="barra">${barra}</div></summary><div class="dentro">${detalhe(x, v)}</div></details>`;
  }).join('') + (grupos.length > 20 ? `<p class="fraco">Mais ${grupos.length - 20} itens menores não aparecem.</p>` : '') || '<p class="fraco">Sem uso nesse período.</p>';
}

// Linha do contexto ao longo do chat; cada traço vertical é um resumo feito pelo programa.
function curva(c) {
  const L = 600, A = 90, pts = c.serie.map(([t, n]) => [new Date(t).getTime(), n]);
  const t0 = pts[0][0], dt = Math.max(1, pts.at(-1)[0] - t0), max = Math.max(c.pico, 1);
  const x = t => (t - t0) / dt * L, y = n => A - n / max * (A - 4);
  const linha = pts.map(([t, n], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(n).toFixed(1)}`).join('');
  const cortes = c.resumos.map(t => new Date(t).getTime()).filter(t => t >= t0)
    .map(t => `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="${A}" stroke="var(--fraco)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`).join('');
  return `<svg class="curva" viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img" aria-label="Contexto de ${fmt(pts[0][1])} a ${fmt(c.agora)}, com pico de ${fmt(c.pico)}">
    <path d="${linha}L${x(pts.at(-1)[0])} ${A}L0 ${A}Z" fill="var(--s1)" opacity=".15"/><path d="${linha}" fill="none" stroke="var(--s1)" stroke-width="2" vector-effect="non-scaling-stroke"/>${cortes}</svg>
    <div class="eixo fraco"><span>${quando(t0)}</span><span>${quando(c.ultimo)}</span></div>`;
}

// Barras do que ocupa o contexto (estimativa feita pelos coletores).
function ocupantes(partes, total) {
  const max = partes[0]?.[1] || 1, resto = partes.slice(8).reduce((s, p) => s + p[1], 0);
  return [...partes.slice(0, 8), ...(resto ? [['Demais', resto]] : [])]
    .map(([nome, v]) => `<div class="sub">${item(esc(nome), '', v, total)}<div class="barra"><i style="width:${Math.min(100, v / max * 100)}%;background:var(--s1)"></i></div></div>`).join('');
}

function maioresOcupantes(lista) {
  const soma = new Map();
  for (const c of lista) for (const [nome, v] of c.partes || []) soma.set(nome, (soma.get(nome) || 0) + v);
  const partes = [...soma].sort((a, b) => b[1] - a[1]);
  $('#ocupantes').innerHTML = partes.length ? `<h3>O que mais ocupa, somando ${lista.length > 1 ? `os ${lista.length} chats` : 'o único chat'}</h3>${ocupantes(partes, partes.reduce((s, p) => s + p[1], 0))}` : '';
}

// Preenche o seletor com as pastas e agentes do período e devolve o escolhido ('' = todos).
function seletorProjeto(lista) {
  const nomes = new Map(lista.map(c => [chaveQuem(c), c.origem === 'pc' ? `${pasta(c.quem)} (PC)` : `${c.quem} (agentes.chat)`]));
  const s = $('#projeto'), antes = s.value;
  s.innerHTML = '<option value="">Todos</option>' + [...nomes].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
    .map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
  s.value = nomes.has(antes) ? antes : '';
  return s.value;
}

function listaContexto() {
  const dias = new Set(diasDoPeriodo());
  const noPeriodo = contextos.filter(c => daOrigem(c) && dias.has(diaDe(c.ultimo))).sort((a, b) => b.agora - a.agora);
  const escolhido = seletorProjeto(noPeriodo);
  const lista = escolhido ? noPeriodo.filter(c => chaveQuem(c) === escolhido) : noPeriodo;
  maioresOcupantes(lista);
  const max = lista[0]?.agora || 1, vistos = todosContextos ? lista : lista.slice(0, 10);
  const abertos = new Set([...document.querySelectorAll('#contexto details[open]')].map(d => d.dataset.k));
  $('#contexto').innerHTML = vistos.map(c => {
    const resumido = c.resumos.length ? `Resumido ${c.resumos.length} ${c.resumos.length > 1 ? 'vezes' : 'vez'}${c.herdados ? `, ${c.herdados} no chat de origem` : ''}.` : 'Nunca foi resumido.';
    const janela = c.janela ? ` Ocupa ${Math.round(c.agora / c.janela * 100)}% da janela do modelo.` : '';
    return `<details data-k="${esc(c.id)}"${abertos.has(c.id) ? ' open' : ''}><summary>
      <div class="item"><span class="nome">${esc(c.tarefa)}</span><span><strong>${fmt(c.agora)}</strong></span></div>
      <div class="meta">${onde(c)}<span>última atividade ${quando(c.ultimo)}</span>${ramo(c)}${c.agora >= GRANDE ? '<span class="aviso">Grande: vale começar um chat novo</span>' : ''}</div>
      <div class="barra"><i style="width:${c.agora / max * 100}%;background:${c.agora >= GRANDE ? 'var(--alerta)' : 'var(--s1)'}"></i></div></summary>
      <div class="dentro"><p class="fraco">Pico de ${fmt(c.pico)}. ${resumido}${janela}</p>${curva(c)}${c.partes ? `<h4>O que ocupa o contexto agora</h4>${ocupantes(c.partes, c.agora)}` : ''}</div></details>`;
  }).join('') + (lista.length > vistos.length ? `<button class="mais">Ver os outros ${lista.length - vistos.length} chats</button>` : '')
    || '<p class="fraco">Nenhum chat com atividade nesse período.</p>';
}

function desenha() { grafico(); cabecalho(); ranking(filtradas()); listaContexto(); }

async function carrega() {
  const le = async n => { try { const r = await fetch('data/' + n); if (r.status === 401) location.href = '/login'; return r.ok ? await r.json() : null; } catch { return null; } };
  const [ag, pc, hist] = await Promise.all([le('agentes.json'), le('pc.json'), le('historico.json')]);
  historico = hist || [];
  atividade = [...(ag?.atividade || []), ...(pc?.atividade || [])];
  pcAte = pc ? new Date(pc.geradoEm).getTime() : 0;
  linhas = [];
  raiz = pc?.raiz || '';
  const nomes = new Set([...(ag?.planos || []), ...(ag?.contas || []).map(c => semOrigem(c.conta))]);
  PLANOS = [...[...nomes].slice(0, 7), 'Outros'];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const l of d?.linhas || []) {
    linhas.push({...l, origem, rotina: origem === 'agentes' && !!l.tarefa, dia: diaDe(l.at), plano: planoDe(l.conta),
      quem: l.quem || 'sem agente', tarefa: l.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[l.gatilho] || 'Outros')});
  }
  contas = ag?.contas || [];
  contextos = [];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const c of d?.contextos || [])
    contextos.push({...c, origem, quem: c.quem || 'sem agente', tarefa: c.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[c.gatilho] || 'Outros')});
  $('#atualizado').textContent = `agentes.chat: ${ag ? quando(ag.geradoEm) : 'sem dados'}. Meu PC: ${pc ? quando(pc.geradoEm) : 'sem dados'}.`;
  planos(); anormal(); desenha();
}

document.addEventListener('click', e => {
  if (e.target.closest('.mais')) { todosContextos = true; return listaContexto(); }
  const b = e.target.closest('.seg button');
  if (b) {
    const f = b.parentElement.dataset.f, v = b.dataset.v;
    if (v === 'livre' && !estado.de) { const d = diasDoPeriodo(); $('#de').value = estado.de = d[0]; $('#ate').value = estado.ate = d.at(-1); }
    estado[f] = v;
    for (const o of b.parentElement.children) o.setAttribute('aria-pressed', o === b);
    $('#datas').hidden = estado.periodo !== 'livre';
    desenha();
    return;
  }
  const c = e.target.closest('.col');
  if (c) mostraDia(c); else escondeDia();
});
$('#grafico').addEventListener('pointerover', e => { const c = e.target.closest('.col'); if (c) mostraDia(c); });
$('#grafico').addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') escondeDia(); });
$('#grafico').addEventListener('focusin', e => { const c = e.target.closest('.col'); if (c) mostraDia(c); });
for (const id of ['de', 'ate']) {
  $('#' + id).min = diaDe(Date.now() - 89 * 864e5);
  $('#' + id).max = diaDe(Date.now());
  $('#' + id).addEventListener('change', e => { estado[id] = e.target.value; desenha(); });
}
$('#projeto').addEventListener('change', () => { todosContextos = false; listaContexto(); });
$('#cache').addEventListener('change', e => { estado.cache = e.target.checked; desenha(); });
let largura = innerWidth;
addEventListener('resize', () => { if (innerWidth !== largura) { largura = innerWidth; desenha(); } });
carrega();
setInterval(carrega, 5 * 60e3);
