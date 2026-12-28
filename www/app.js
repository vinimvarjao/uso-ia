'use strict';
// Ordem dos planos: a do config.json da VPS; o que faltar entra na ordem das contas.
let PLANOS = ['Outros'];
const semOrigem = conta => (conta || '').replace(/ \((VPS|PC)\)$/, '');
const planoDe = conta => { const p = semOrigem(conta); return PLANOS.includes(p) ? p : 'Outros'; };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt = n => n >= 1e6 ? (n / 1e6).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' mi' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString('pt-BR') + ' mil' : String(Math.round(n));
const diaDe = d => new Date(d).toLocaleDateString('sv-SE', {timeZone: 'America/Fortaleza'});
const quando = d => new Date(d).toLocaleString('pt-BR', {timeZone: 'America/Fortaleza', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}).replace('.,', ',');
const diaBR = s => s.slice(8) + '/' + s.slice(5, 7);
const mediana = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const GATILHO = {dm: 'Conversa direta', mention: 'Menção em grupo', router: 'Roteamento de mensagem'};
const estado = {periodo: '7', de: '', ate: '', origem: 'tudo', grupo: 'quem', cache: false, recentes: 7};
let linhas = [], contas = [], historico = [], atividade = [], pcAte = 0, contextos = [], todosContextos = false, todoRanking = false, todosAchados = false;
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
const chaveQuem = l => l.origem + '|' + l.quem;
const chaveTarefa = l => chaveQuem(l) + '|' + l.tarefa;
const onde = l => `<span>${l.origem === 'pc' ? 'PC, pasta' : 'agentes.chat, agente'} ${esc(l.quem)}</span>`;
const vezes = n => n.toLocaleString('pt-BR', {maximumFractionDigits: 1}) + '×';
const hora = d => new Date(d).toLocaleTimeString('pt-BR', {timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit'});
const momento = d => diaDe(d) === diaDe(Date.now()) ? 'hoje ' + hora(d) : quando(d);

// Cada limite de cada plano, com o que merece atenção.
function limites() {
  const porPlano = new Map();
  for (const c of contas) {
    if (!c.uso || !c.uso.windows) continue;
    const p = planoDe(c.conta), atual = porPlano.get(p);
    if (!atual || c.uso.at > atual.at) porPlano.set(p, c.uso);
  }
  return PLANOS.filter(p => porPlano.has(p)).map(plano => {
    const uso = porPlano.get(plano), janelas = {};
    for (const w of uso.windows) {
      if (w.kind !== 'five_hour' && w.kind !== 'seven_day') continue;
      const total = w.kind === 'five_hour' ? 5 * 36e5 : 7 * 864e5, fim = new Date(w.resetsAt).getTime(), agora = Date.now();
      const parada = !w.resetsAt, venceu = fim <= agora, usado = venceu ? 0 : w.usedPercent, passou = venceu || parada ? 0 : Math.min(1, Math.max(0, 1 - (fim - agora) / total));
      const acaba = passou > .1 && usado > 20 && usado < 100 && usado / 100 > passou ? fim - total + passou * total * 100 / usado : 0;
      const nivel = usado >= 100 ? 'alerta' : acaba || usado >= 90 ? 'atencao' : '';
      janelas[w.kind] = {plano, kind: w.kind, fim, parada, venceu, usado, passou, acaba, nivel};
    }
    return {plano, lido: uso.at, janelas};
  });
}

const doPlano = j => `${j.kind === 'five_hour' ? 'a janela de 5 horas' : 'a semana'} do <span class="${j.nivel}">${esc(j.plano)}</span>`;
const maiuscula = s => s[0].toUpperCase() + s.slice(1);
function resumo(lista) {
  const ruins = lista.flatMap(p => Object.values(p.janelas)).filter(j => j.nivel)
    .sort((a, b) => (b.nivel === 'alerta') - (a.nivel === 'alerta') || b.usado - a.usado);
  if (!lista.length) return ['Sem leitura de limites ainda.', ''];
  if (!ruins.length) return ['Pode trabalhar. Nenhum limite preocupa.', ''];
  const porque = j => j.usado >= 100 ? `${maiuscula(doPlano(j))} esgotou e renova ${quando(j.fim)}.`
    : j.acaba ? `No ritmo atual, ${doPlano(j)} acaba ${quando(j.acaba)} e só renova ${quando(j.fim)}.`
    : `Restam ${100 - j.usado}% para ${doPlano(j)}, que renova ${quando(j.fim)}.`;
  const planoRuim = new Set(ruins.map(j => j.plano));
  const folga = lista.filter(p => !planoRuim.has(p.plano)).map(p => p.plano);
  let frase;
  if (ruins[0].usado >= 100) frase = `${maiuscula(doPlano(ruins[0]))} esgotou.`;
  else if (ruins.length === 1) frase = `Pode trabalhar. Só ${doPlano(ruins[0])} preocupa.`;
  else frase = `Atenção: ${ruins.length} limites preocupam.`;
  const extra = ruins[0].usado >= 100 && folga.length ? ` Há folga em ${esc(folga.join(', '))}.` : '';
  return [frase, ruins.slice(0, 3).map(porque).join(' ') + extra];
}

function janela(j, nome) {
  if (!j) return `<div class="janela"><div class="valor"><span>${nome}</span><strong class="fraco">sem limite</strong></div><div class="trilho" aria-hidden="true"></div></div>`;
  const falta = j.fim - Date.now();
  const renova = j.parada ? 'começa no próximo uso' : j.venceu ? 'já renovou' : falta < 36e5 ? `renova em ${Math.max(1, Math.round(falta / 6e4))} min` : `renova ${momento(j.fim)}`;
  const aviso = j.usado >= 100 ? 'Limite atingido' : j.acaba ? `Acaba ${momento(j.acaba)} neste ritmo` : '';
  return `<div class="janela"><div class="valor"><span>${nome}</span><strong class="${j.nivel}">${Math.max(0, 100 - j.usado)}% livre</strong></div>
    <div class="trilho" role="img" aria-label="${j.usado}% usado, ${Math.round(j.passou * 100)}% do período passou"><i class="${j.nivel}" style="width:${Math.min(100, j.usado)}%"></i>${j.venceu || j.parada ? '' : `<b style="left:${j.passou * 100}%"></b>`}</div>
    <div>${renova}</div>${aviso ? `<div class="aviso-ritmo ${j.nivel}">${aviso}</div>` : ''}</div>`;
}

function planos() {
  const lista = limites(), [frase, explica] = resumo(lista);
  $('#frase').innerHTML = frase;
  $('#explica').innerHTML = explica;
  $('#planos').innerHTML = lista.map(p => `<div class="plano"><div><h3>${esc(p.plano)}</h3>${Date.now() - new Date(p.lido) > 3 * 36e5 ? `<div class="fraco atencao">lido ${momento(p.lido)}</div>` : ''}</div>${janela(p.janelas.five_hour, '5 horas')}${janela(p.janelas.seven_day, 'Semana')}</div>`).join('');
  const origem = lista.flatMap(p => Object.values(p.janelas).filter(j => !j.venceu && j.usado).map(j => {
    const d = divide(j.plano, j.kind, j.fim, j.usado);
    return `<p><strong>${esc(j.plano)}, ${j.kind === 'five_hour' ? '5 horas' : 'semana'}</strong> (${j.usado}% usado): ${d.visto}% agentes.chat ou PC, ${d.fora}% outras fontes, ${d.antes + d.resto}% sem separar.</p>`;
  })).join('');
  $('#origem').innerHTML = (origem || '<p>Nada usado nas janelas atuais.</p>') + '<p>Outras fontes (claude.ai, ChatGPT, celular, outro computador) é um mínimo: só conta o que subiu sem nada rodando no agentes.chat nem no PC. Sem separar inclui o gasto de antes de as leituras começarem.</p>';
}

function anormal() {
  const achados = [], recentes = new Set(diasAtras(2));
  // Rotinas: a última execução contra o costume das anteriores.
  for (const [nome, ls] of agrupa(linhas.filter(l => l.rotina), l => l.tarefa)) {
    const execs = [...agrupa(ls, l => l.id).values()].map(x => ({at: x[0].at, v: x.reduce((a, l) => a + l.novo, 0), alterada: x[0].alterada})).sort((a, b) => a.at < b.at ? -1 : 1);
    if (execs.length < 4) continue;
    const ult = execs.at(-1), costume = mediana(execs.slice(0, -1).map(e => e.v));
    if (ult.v > 2 * costume && Date.now() - new Date(ult.at) < 7 * 864e5)
      achados.push({p: ult.v / costume, grupo: 'tarefa', chave: chaveTarefa(ls[0]), t: `${esc(nome)} gastou ${vezes(ult.v / costume)} o normal`,
        s: `${esc(ls[0].quem)} · ${fmt(ult.v)} ${momento(ult.at)}, o costume é ${fmt(costume)}${ult.alterada ? ` · rotina alterada em ${diaBR(diaDe(ult.alterada))}` : ''}`});
  }
  // Agentes e projetos: um dia recente contra os dias ativos das duas semanas anteriores.
  for (const [chave, ls] of agrupa(linhas, chaveQuem)) {
    const porDia = agrupa(ls, l => l.dia);
    for (const d of recentes) {
      if (!porDia.has(d)) continue;
      const v = porDia.get(d).reduce((a, l) => a + l.novo, 0), limite = diaDe(new Date(d + 'T12:00:00-03:00') - 14 * 864e5);
      const antes = [...porDia].filter(([k]) => k < d && k >= limite).map(([, x]) => x.reduce((a, l) => a + l.novo, 0));
      if (antes.length < 3) continue;
      const costume = mediana(antes);
      if (v > 2 * costume && v > 1e5) achados.push({p: v / costume, grupo: 'quem', chave, t: `${esc(ls[0].quem)} gastou ${vezes(v / costume)} o normal`,
        s: `${ls[0].origem === 'pc' ? 'Pasta no PC' : 'Agente'} · ${fmt(v)} em ${diaBR(d)}, um dia comum é ${fmt(costume)}`});
    }
  }
  achados.sort((a, b) => b.p - a.p);
  const botao = (dados, t, s, ir) => `<button type="button" class="achado" ${dados}><span><span>${t}</span><span class="fraco">${s}</span></span><span class="fraco ir">${ir} ›</span></button>`;
  let html = achados.slice(0, todosAchados ? 8 : 2).map(a => botao(`data-grupo="${a.grupo}" data-chave="${esc(a.chave)}"`, a.t, a.s, 'Ver gasto')).join('');
  if (!todosAchados && achados.length > 2) html += `<button type="button" class="mais" data-mais="achados">Ver mais ${Math.min(8, achados.length) - 2} fora do normal</button>`;
  const grandes = contextosRecentes(7).filter(c => c.agora >= GRANDE);
  if (grandes.length) html += botao('data-chats', `${grandes.length > 1 ? `${grandes.length} chats muito grandes` : 'Um chat muito grande'} nos últimos 7 dias`, `O maior está com ${fmt(grandes[0].agora)} tokens. Começar um chat novo economiza.`, 'Ver chats');
  $('#anormal').innerHTML = html || '<p class="fraco">Nada passou do dobro do costume. Só entra aqui o que já tem pelo menos três medições para comparar.</p>';
}

const daOrigem = l => estado.origem === 'tudo' || l.origem === estado.origem;
function filtradas() { const dias = new Set(diasDoPeriodo()); return linhas.filter(l => dias.has(l.dia) && daOrigem(l)); }

let colunas = new Map();
function cabecalho() {
  const ls = filtradas(), dias = diasDoPeriodo(), p = estado.periodo;
  const nome = p === 'hoje' ? 'hoje' : p === 'ontem' ? 'ontem' : /^\d+$/.test(p) ? `nos últimos ${p} dias` : dias.length === 1 ? 'em ' + diaBR(dias[0]) : `de ${diaBR(dias[0])} a ${diaBR(dias.at(-1))}`;
  $('#total').innerHTML = `${fmt(soma(ls))} <span>tokens ${estado.cache ? 'com releitura de cache' : 'novos'} ${nome}</span>`;
  const total = soma(ls), parte = o => Math.round(soma(ls.filter(l => l.origem === o)) / (total || 1) * 100);
  const partes = estado.origem === 'tudo' ? `${parte('pc')}% no seu PC, ${parte('agentes')}% no agentes.chat` : `Só ${estado.origem === 'pc' ? 'o seu PC' : 'o agentes.chat'}`;
  $('#detalhe-total').textContent = total ? partes : '';
}

function grafico() {
  const escolhidos = diasDoPeriodo(), marcados = new Set(escolhidos);
  // Com um dia só, os seis anteriores aparecem apagados, para comparar.
  const dias = escolhidos.length >= 7 ? escolhidos : intervalo(diaDe(soDia(escolhidos.at(-1)) - 6 * 864e5), escolhidos.at(-1));
  const visiveis = new Set(dias);
  colunas = agrupa(linhas.filter(l => visiveis.has(l.dia) && daOrigem(l)), l => l.dia);
  const max = Math.max(1, ...dias.map(d => soma(colunas.get(d) || [])));
  const largura = $('#grafico').clientWidth || 600, poucas = dias.length <= 10, cada = Math.ceil(dias.length / (largura / 52));
  $('#grafico').innerHTML = `<div class="colunas${poucas ? '' : ' muitas'}">${dias.map((d, i) => {
    const v = soma(colunas.get(d) || []), rotulo = poucas || (dias.length - 1 - i) % cada === 0 ? (d === diaDe(Date.now()) && poucas ? 'hoje' : diaBR(d)) : '';
    return `<button type="button" class="col${marcados.has(d) ? '' : ' apagada'}" data-d="${d}" aria-label="${diaBR(d)}: ${fmt(v)}">${poucas ? `<b>${v ? fmt(v) : '0'}</b>` : ''}<i style="height:${v ? Math.max(2, v / max * 140) : 0}px"></i><small>${rotulo}</small></button>`;
  }).join('')}</div><div id="balao" hidden></div>`;
}

// Ao apontar ou tocar um dia: o total e a divisão por plano.
function mostraDia(col) {
  const d = col.dataset.d, ls = colunas.get(d) || [], balao = $('#balao');
  const partes = PLANOS.map(p => [p, soma(ls.filter(l => l.plano === p))]).filter(x => x[1] > 0);
  balao.innerHTML = `<div><strong>${diaBR(d)}</strong><strong>${fmt(soma(ls))}</strong></div>` + partes.map(([p, v]) => `<div><span>${esc(p)}</span><span>${fmt(v)}</span></div>`).join('');
  balao.hidden = false;
  const caixa = $('#grafico').clientWidth, x = col.offsetLeft + col.offsetWidth / 2;
  balao.style.left = (x + 16 + balao.offsetWidth <= caixa ? x + 16 : Math.max(0, x - 16 - balao.offsetWidth)) + 'px';
}
function escondeDia() { if ($('#balao')) $('#balao').hidden = true; }

const item = (titulo, meta, v, base) => `<div class="item"><span class="nome">${titulo}</span><span><strong>${fmt(v)}</strong> <span class="fraco">${Math.round(v / base * 100)}%</span></span></div>${meta ? `<div class="meta">${meta}</div>` : ''}`;
const ramo = l => l.ramoDe ? `<span>ramificação de “${esc(l.ramoDe)}”</span>` : '';
const maiores = (ls, chave) => [...agrupa(ls, chave)].map(([k, x]) => [k, soma(x), x]).filter(g => g[1] > 0).sort((a, b) => b[1] - a[1]);

// Nome e linha de contexto de um grupo, conforme a aba.
function rotulo(k, x) {
  const l = x[0];
  if (estado.grupo === 'quem') return [esc(l.quem), ''];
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
  const vem = estado.grupo === 'quem' ? `<p class="fraco">${x[0].origem === 'pc' ? 'Pasta no PC' : 'Agente no agentes.chat'}</p>` : porOrigem;
  return vem + `<h4>Maiores gastos</h4>` + tarefas.slice(0, 8).map(([, v, t]) => `<div class="sub">${item(esc(t[0].tarefa), onde(t[0]) + ramo(t[0]), v, total)}</div>`).join('')
    + (tarefas.length > 8 ? `<p class="fraco">Mais ${tarefas.length - 8} tarefas menores.</p>` : '');
}

const abertos = raizDom => new Set([...document.querySelectorAll(raizDom + ' details[open]')].map(d => d.dataset.k));
function ranking(ls) {
  const chave = {quem: chaveQuem, tarefa: chaveTarefa, plano: l => l.plano, modelo: l => l.modelo}[estado.grupo];
  const grupos = maiores(ls, chave), total = soma(ls), max = grupos[0]?.[1] || 1;
  const aberto = abertos('#ranking'), vistos = todoRanking ? grupos : grupos.slice(0, 6);
  $('#ranking').innerHTML = vistos.map(([k, v, x]) => {
    const [titulo, meta] = rotulo(k, x), id = estado.grupo + '|' + k;
    return `<details class="linha" data-k="${esc(id)}"${aberto.has(id) ? ' open' : ''}><summary><div class="colunado"><span class="nome">${titulo}${meta ? `<span class="meta">${meta}</span>` : ''}</span><span class="medidor"><i style="width:${v / max * 100}%"></i></span><span class="num">${fmt(v)}</span><span class="pct">${Math.round(v / total * 100)}%</span></div></summary><div class="dentro">${detalhe(x, v)}</div></details>`;
  }).join('') + (grupos.length > vistos.length ? `<button type="button" class="mais" data-mais="ranking">Ver os outros ${grupos.length - vistos.length}</button>` : '')
    || '<p class="fraco">Sem uso nesse período.</p>';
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
    <path d="${linha}L${x(pts.at(-1)[0])} ${A}L0 ${A}Z" fill="var(--acento)" opacity=".15"/><path d="${linha}" fill="none" stroke="var(--acento)" stroke-width="2" vector-effect="non-scaling-stroke"/>${cortes}</svg>
    <div class="eixo fraco"><span>${quando(t0)}</span><span>${quando(c.ultimo)}</span></div>`;
}

// Barras do que ocupa o contexto (estimativa feita pelos coletores).
function ocupantes(partes, total) {
  const max = partes[0]?.[1] || 1, resto = partes.slice(8).reduce((s, p) => s + p[1], 0);
  return [...partes.slice(0, 8), ...(resto ? [['Demais', resto]] : [])]
    .map(([nome, v]) => `<div class="sub">${item(esc(nome), '', v, total)}<div class="barra"><i style="width:${Math.min(100, v / max * 100)}%"></i></div></div>`).join('');
}

function maioresOcupantes(lista) {
  const soma = new Map();
  for (const c of lista) for (const [nome, v] of c.partes || []) soma.set(nome, (soma.get(nome) || 0) + v);
  const partes = [...soma].sort((a, b) => b[1] - a[1]);
  $('.ocupam').hidden = !partes.length;
  $('#ocupantes').innerHTML = partes.length ? ocupantes(partes, partes.reduce((s, p) => s + p[1], 0)) : '';
}

// Preenche o seletor com as pastas e agentes do período e devolve o escolhido ('' = todos).
function seletorProjeto(lista) {
  const nomes = new Map(lista.map(c => [chaveQuem(c), c.origem === 'pc' ? `${c.quem} (PC)` : `${c.quem} (agentes.chat)`]));
  const s = $('#projeto'), antes = s.value;
  s.innerHTML = '<option value="">Todos</option>' + [...nomes].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
    .map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
  s.value = nomes.has(antes) ? antes : '';
  return s.value;
}

function contextosRecentes(n) {
  const dias = new Set(diasAtras(n));
  return contextos.filter(c => dias.has(diaDe(c.ultimo))).sort((a, b) => b.agora - a.agora);
}

function listaContexto() {
  const noPeriodo = contextosRecentes(estado.recentes);
  const escolhido = seletorProjeto(noPeriodo);
  const lista = escolhido ? noPeriodo.filter(c => chaveQuem(c) === escolhido) : noPeriodo;
  maioresOcupantes(lista);
  const max = lista[0]?.agora || 1, vistos = todosContextos ? lista : lista.slice(0, 6);
  const aberto = abertos('#contexto');
  $('#contexto').innerHTML = vistos.map(c => {
    const resumido = c.resumos.length ? `Resumido ${c.resumos.length} ${c.resumos.length > 1 ? 'vezes' : 'vez'}${c.herdados ? `, ${c.herdados} no chat de origem` : ''}.` : 'Nunca foi resumido.';
    const janela = c.janela ? ` Ocupa ${Math.round(c.agora / c.janela * 100)}% da janela do modelo.` : '';
    return `<details class="linha" data-k="${esc(c.id)}"${aberto.has(c.id) ? ' open' : ''}><summary><div class="chat">
      <span><span class="titulo">${esc(c.tarefa)}</span><span class="meta"><span>${esc(c.quem)} · ${momento(c.ultimo)}</span></span></span>
      <span class="medidor"><i class="${c.agora >= GRANDE ? 'atencao' : ''}" style="width:${c.agora / max * 100}%"></i></span><span class="num${c.agora >= GRANDE ? ' atencao' : ''}">${fmt(c.agora)}</span></div></summary>
      <div class="dentro"><p class="meta">${onde(c)}${ramo(c)}</p><p class="fraco">Pico de ${fmt(c.pico)}. ${resumido}${janela}</p>${curva(c)}${c.partes?.length ? `<h4>O que ocupa o contexto agora (estimativa do que entrou desde o último resumo)</h4>${ocupantes(c.partes, c.agora)}` : ''}</div></details>`;
  }).join('') + (lista.length > vistos.length ? `<button type="button" class="mais" data-mais="chats">Ver os outros ${lista.length - vistos.length} chats</button>` : '')
    || '<p class="fraco">Nenhum chat com atividade nesse período.</p>';
}

const ABAS = ['agora', 'gastos', 'chats'];
const aba = () => ABAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'agora';
function menu(aberto) { $('#menu').classList.toggle('aberto', aberto); $('#abre-menu').setAttribute('aria-expanded', aberto); }
function mostraAba() {
  for (const a of ABAS) $('#' + a).hidden = a !== aba();
  for (const a of document.querySelectorAll('#menu a')) a.toggleAttribute('aria-current', false);
  $(`#menu a[href="#${aba()}"]`).setAttribute('aria-current', 'page');
  menu(false);
  if (aba() === 'gastos') grafico(); // a largura só existe com a aba à vista
}

function marca(f, v) {
  estado[f] = v;
  for (const o of document.querySelectorAll(`.seg[data-f="${f}"] button`)) o.setAttribute('aria-pressed', o.dataset.v === String(v));
}

function desenha() {
  cabecalho(); grafico(); ranking(filtradas()); listaContexto();
  $('#datas').hidden = estado.periodo !== 'livre';
}

// De um aviso em "Vale olhar" até a linha do gasto, já aberta.
function verGasto(grupo, chave) {
  marca('periodo', '7'); marca('origem', 'tudo'); marca('grupo', grupo);
  todoRanking = true;
  location.hash = 'gastos';
  mostraAba(); desenha();
  const linha = [...document.querySelectorAll('#ranking details')].find(d => d.dataset.k === grupo + '|' + chave);
  if (linha) { linha.open = true; linha.scrollIntoView({block: 'center'}); }
}

async function carrega() {
  const le = async n => { try { const r = await fetch('data/' + n); if (r.status === 401) location.href = '/login'; return r.ok ? await r.json() : null; } catch { return null; } };
  const [ag, pc, hist] = await Promise.all([le('agentes.json'), le('pc.json'), le('historico.json')]);
  historico = hist || [];
  atividade = [...(ag?.atividade || []), ...(pc?.atividade || [])];
  pcAte = pc ? new Date(pc.geradoEm).getTime() : 0;
  contas = [...(ag?.contas || []), ...(pc?.contas || [])];
  linhas = [];
  const nomes = new Set([...(ag?.planos || []), ...(ag?.contas || []).map(c => semOrigem(c.conta))]);
  PLANOS = [...[...nomes].slice(0, 7), 'Outros'];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const l of d?.linhas || []) {
    linhas.push({...l, origem, rotina: origem === 'agentes' && !!l.tarefa, dia: diaDe(l.at), plano: planoDe(l.conta),
      quem: l.quem || 'sem agente', tarefa: l.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[l.gatilho] || 'Outros')});
  }
  contextos = [];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const c of d?.contextos || [])
    contextos.push({...c, origem, quem: c.quem || 'sem agente', tarefa: c.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[c.gatilho] || 'Outros')});
  $('#atualizado').innerHTML = [['agentes.chat', ag], ['Meu PC', pc]].map(([nome, d]) => !d ? `<span class="atencao">${nome}: sem dados</span>`
    : `<span class="${Date.now() - new Date(d.geradoEm) > 2 * 36e5 ? 'atencao' : ''}">${nome}: ${momento(d.geradoEm)}</span>`).join(' · ');
  planos(); anormal(); desenha();
}

document.addEventListener('click', e => {
  const t = s => e.target.closest(s);
  if (t('#abre-menu')) return menu(!$('#menu').classList.contains('aberto'));
  if (t('#menu a')) return menu(false);
  if (t('#mais-filtros')) {
    const abrir = $('#filtros').hidden;
    $('#filtros').hidden = !abrir;
    return $('#mais-filtros').setAttribute('aria-expanded', abrir);
  }
  const mais = t('.mais')?.dataset.mais;
  if (mais === 'chats') { todosContextos = true; return listaContexto(); }
  if (mais === 'ranking') { todoRanking = true; return ranking(filtradas()); }
  if (mais === 'achados') { todosAchados = true; return anormal(); }
  const achado = t('.achado');
  if (achado) {
    if ('chats' in achado.dataset) { estado.recentes = 7; $('#recentes').value = '7'; $('#projeto').value = ''; listaContexto(); location.hash = 'chats'; return; }
    return verGasto(achado.dataset.grupo, achado.dataset.chave);
  }
  const b = t('.seg button');
  if (b) {
    const f = b.parentElement.dataset.f, v = b.dataset.v;
    if (v === 'livre' && !estado.de) { const d = diasDoPeriodo(); $('#de').value = estado.de = d[0]; $('#ate').value = estado.ate = d.at(-1); }
    if (f === 'grupo') todoRanking = false;
    marca(f, v);
    return desenha();
  }
  const c = t('.col');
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
$('#recentes').addEventListener('change', e => { estado.recentes = Number(e.target.value); todosContextos = false; listaContexto(); });
addEventListener('hashchange', () => { mostraAba(); scrollTo(0, 0); });
$('#cache').addEventListener('change', e => { estado.cache = e.target.checked; desenha(); });
let largura = innerWidth;
addEventListener('resize', () => { if (innerWidth !== largura) { largura = innerWidth; desenha(); } });
mostraAba();
carrega();
setInterval(carrega, 5 * 60e3);
