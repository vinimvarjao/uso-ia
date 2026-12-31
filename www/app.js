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
let linhas = [], blocos = [], contas = [], historico = [], atividade = [], gerado = {}, contextos = [], todosContextos = false, todoRanking = false, todosAchados = false;
let soPC = false;
// O que está escolhido na aba Agora: o limite aberto ("plano|janela"), a janela mostrada e o filtro da visão geral.
const visao = {aberto: null, qual: 'atual', tipo: 'seven_day'};
const largo = matchMedia('(min-width:70rem)');
const DURA = {five_hour: 5 * 36e5, seven_day: 7 * 864e5}, NOME_JANELA = {five_hour: '5 horas', seven_day: 'semana'};
const SEM_REGISTRO = /antigravity|gemini|opencode/i; // ferramentas que não gravam a que horas rodaram
const PRAZO = {agentes: 20 * 6e4, pc: 45 * 6e4}; // o dobro e meia do intervalo de coleta de cada lado
const GRANDE = 2e5;

const leiturasDe = (plano, janela) => historico.filter(h => planoDe(h.conta) === plano && h.janela === janela);
const daJanela = (plano, janela, fim) => leiturasDe(plano, janela).filter(h => Math.abs(new Date(h.renova) - fim) < 36e5).sort((a, b) => new Date(a.at) - new Date(b.at));
// Até quando os dois lados já contaram o que fizeram.
const dadosAte = () => Math.min(...Object.values(gerado), Infinity);

// Divide o uso de uma janela: o que subiu sem nada rodar no agentes.chat nem no PC é uso externo (no mínimo).
function divide(plano, janela, fim, usado) {
  const leituras = daJanela(plano, janela, fim), ate = dadosAte();
  let maior = leituras[0]?.usado ?? usado, visto = 0, fora = 0, ultima = new Date(leituras[0]?.at || 0).getTime();
  for (const h of leituras.slice(1)) {
    const t = new Date(h.at).getTime();
    if (t > ate) break; // um dos lados ainda não enviou o que fez depois disso
    const subiu = h.usado - maior;
    if (subiu > 0) {
      const rodou = atividade.some(a => (!a.conta || planoDe(a.conta) === plano) &&
        new Date(a.de).getTime() <= t + 12e4 && (a.ate ? new Date(a.ate).getTime() : Infinity) >= ultima - 12e4);
      if (rodou) visto += subiu; else fora += subiu;
      maior = h.usado;
    }
    ultima = t;
  }
  visto = Math.min(visto, usado); fora = Math.min(fora, usado - visto);
  return {visto, fora, semOrigem: usado - visto - fora};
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

const dur = ms => ms >= 864e5 ? `${Math.round(ms / 864e5)} ${ms >= 1.5 * 864e5 ? 'dias' : 'dia'}` : ms >= 36e5 ? `${Math.floor(ms / 36e5)}h${String(Math.floor(ms % 36e5 / 6e4)).padStart(2, '0')}` : `${Math.max(1, Math.round(ms / 6e4))} min`;
const marcado = j => `<span class="${j.nivel}">${esc(j.plano)}</span>`;
const daSemana = j => j.kind === 'seven_day';

// O topo: primeiro o que deixa parado por mais tempo, com o limite semanal na frente.
function resumo(lista) {
  if (!lista.length) return ['Sem leitura de limites ainda.', ''];
  const riscos = lista.flatMap(p => Object.values(p.janelas).filter(j => j.usado >= 100 || j.acaba)
      .filter(j => daSemana(j) || !(p.janelas.seven_day?.usado >= 100))) // com a semana esgotada, o de 5 horas não importa
    .map(j => ({...j, parado: j.fim - (j.usado >= 100 ? Date.now() : j.acaba)}))
    .sort((a, b) => daSemana(b) - daSemana(a) || b.parado - a.parado);
  if (!riscos.length) {
    const perto = lista.flatMap(p => Object.values(p.janelas)).filter(j => j.usado >= 90).sort((a, b) => daSemana(b) - daSemana(a) || b.usado - a.usado)[0];
    return perto ? [`${marcado(perto)} está perto do limite.`, `Restam ${100 - perto.usado}% ${daSemana(perto) ? 'da semana' : 'das 5 horas'}, que renova ${momento(perto.fim)}.`]
      : ['Pode trabalhar. Nenhum limite preocupa.', ''];
  }
  const [a, ...resto] = riscos;
  const frase = a.usado >= 100 ? `${marcado(a)} está parado até ${momento(a.fim)}.` : `${marcado(a)} pode ficar ${dur(a.parado)} parado.`;
  const explica = a.usado >= 100 ? `${daSemana(a) ? 'O limite da semana' : 'A janela de 5 horas'} esgotou.`
    : `${daSemana(a) ? 'A semana' : 'A janela de 5 horas'} acaba ${momento(a.acaba)} e só renova ${momento(a.fim)}.`;
  const menor = j => j.usado >= 100 ? `${marcado(j)} está parado até ${momento(j.fim)}.`
    : !daSemana(j) && diaDe(j.acaba) === diaDe(Date.now()) ? `Hoje: ${marcado(j)} pausa das ${hora(j.acaba)} às ${hora(j.fim)}.`
    : `${marcado(j)} pode ficar ${dur(j.parado)} parado.`;
  return [frase, explica + resto.slice(0, 3).map(j => `<span class="menor">${menor(j)}</span>`).join('')];
}

// Para decidir: quanto frear, onde frear e para onde passar.
function decide(j, tarefas, total) {
  let ritmo = 'dá para chegar até a renovação.';
  if (j.usado >= 100) ritmo = `esgotado até ${momento(j.fim)}.`;
  else if (j.acaba) {
    const f = ((100 - j.usado) / (1 - j.passou)) / (j.usado / j.passou);
    const quanto = f > .85 ? 'um pouco menos do que' : f > .65 ? 'cerca de três quartos do que' : f > .4 ? 'cerca de metade do que' : f > .2 ? 'cerca de um terço do que' : 'quase nada perto do que';
    ritmo = `para chegar até ${momento(j.fim)}, gaste ${quanto} vem gastando.`;
  }
  const folga = limites().filter(p => p.plano !== j.plano && Date.now() - new Date(p.lido) < 3 * 36e5 && p.janelas.seven_day
      && p.janelas.seven_day.usado < 90 && !p.janelas.seven_day.acaba && !p.janelas.five_hour?.acaba && !(p.janelas.five_hour?.usado >= 90))
    .sort((a, b) => a.janelas.seven_day.usado - b.janelas.seven_day.usado)[0];
  const maior = tarefas[0];
  return `<dl class="decide"><dt>Ritmo</dt><dd>${ritmo}</dd>${maior ? `<dt>Maior gasto</dt><dd>${esc(maior.titulo)}, ${Math.round(maior.v / total * 100)}% do registrado</dd>` : ''}${folga ? `<dt>Com folga</dt><dd>${esc(folga.plano)}, ${100 - folga.janelas.seven_day.usado}% livre na semana</dd>` : ''}</dl>`;
}

// A janela que já renovou, pela última leitura guardada dela.
function anterior(plano, kind, atual) {
  const aberta = atual && !atual.parada && !atual.venceu;
  const vencidas = leiturasDe(plano, kind).filter(h => new Date(h.renova) <= Date.now() && !(aberta && Math.abs(new Date(h.renova) - atual.fim) < 36e5));
  if (!vencidas.length) return null;
  const fim = Math.max(...vencidas.map(h => new Date(h.renova).getTime()));
  return {plano, kind, fim, usado: Math.max(...daJanela(plano, kind, fim).map(h => h.usado)), encerrada: true};
}

// O que o agentes.chat e o PC registraram entre o começo e o fim de uma janela, por tarefa.
function tarefasDe(plano, inicio, fim) {
  const ls = blocos.filter(b => b.plano === plano && b.meio >= inicio && b.meio < fim);
  return [...agrupa(ls, chaveTarefa)].map(([chave, x]) => ({chave, titulo: x[0].tarefa, l: x[0], v: x.reduce((s, l) => s + l.novo, 0),
    execs: [...agrupa(x, l => l.id).values()].map(e => ({at: Math.min(...e.map(l => l.meio)) - 45e4, modelos: [...new Set(e.map(l => l.modelo))].join(', '), v: e.reduce((s, l) => s + l.novo, 0)})).sort((a, b) => b.at - a.at)}))
    .filter(t => t.v > 0).sort((a, b) => b.v - a.v);
}

const dica = texto => `<span class="dica-i" tabindex="0" aria-label="${texto}">ⓘ<span role="tooltip">${texto}</span></span>`;

function listaTarefas(tarefas, total, abertas) {
  if (!tarefas.length) return '<p class="vazio fraco">Nada registrado no PC nem no agentes.chat nesta janela.</p>';
  const maior = tarefas[0].v;
  const linha = t => `<details class="fonte" data-k="${esc(t.chave)}"${abertas.has(t.chave) ? ' open' : ''}><summary><span class="nome">${esc(t.titulo)}<span class="meta">${onde(t.l)}${ramo(t.l)}</span></span><span class="fraco">${fmt(t.v)}</span><b>${Math.round(t.v / total * 100)}%</b><span class="medida"><i style="width:${t.v / maior * 100}%"></i></span></summary>
    <div class="dentro">${t.execs.slice(0, 10).map(e => `<div class="sub">${item(`${quando(e.at)} <span class="fraco">${esc(e.modelos)}</span>`, '', e.v, t.v)}</div>`).join('')}${t.execs.length > 10 ? `<p class="fraco">Mostrando as 10 mais recentes de ${t.execs.length}.</p>` : ''}</div></details>`;
  const resto = tarefas.slice(6);
  return `<div class="cab-lista fraco"><span>Registrado nesta janela</span><span>tokens novos</span><span>parte</span></div>${tarefas.slice(0, 6).map(linha).join('')}` +
    (resto.length ? `<details class="resto" data-k="resto"${abertas.has('resto') ? ' open' : ''}><summary class="fraco">Outras ${resto.length} tarefas</summary>${resto.map(linha).join('')}</details>` : '');
}

function avisos() {
  const atrasados = [['pc', 'O PC', 'nele'], ['agentes', 'O agentes.chat', 'nele']].filter(([k]) => !(soPC && k === 'agentes')).filter(([k]) => !gerado[k] || Date.now() - gerado[k] > PRAZO[k]);
  if (!atrasados.length) return `<p class="fraco envio">PC enviou até ${momento(gerado.pc)} ${soPC ? '' : `· agentes.chat até ${momento(gerado.agentes)}`}</p>`;
  return atrasados.map(([k, nome, ele]) => `<p class="alerta-envio">${gerado[k] ? `${nome} não envia desde ${momento(gerado[k])}. O que rodou ${ele} depois disso ainda não aparece aqui.` : `${nome} não enviou dados.`}</p>`).join('');
}

function corpo(p, kind, abertas) {
  const atual = p.janelas[kind], aberta = atual && !atual.parada && !atual.venceu;
  const qual = visao.qual;
  const seg = `<div class="seg qual" role="group" aria-label="Janela">${[['atual', 'Atual'], ['anterior', 'Anterior']].map(([v, n]) => `<button type="button" data-qual="${v}" aria-pressed="${v === qual}">${n}</button>`).join('')}</div>`;
  const j = qual === 'atual' ? (aberta ? atual : null) : anterior(p.plano, kind, atual);
  if (!j) return seg + `<p class="vazio fraco">${qual === 'atual' ? 'A janela atual ainda não começou.' : 'Ainda não há leitura guardada de uma janela anterior.'}</p>`;
  const inicio = j.fim - DURA[kind], registro = !SEM_REGISTRO.test(p.plano);
  const tarefas = registro ? tarefasDe(p.plano, inicio, j.fim) : [], total = tarefas.reduce((s, t) => s + t.v, 0);
  const d = registro && j.usado ? divide(p.plano, kind, j.fim, j.usado) : null;
  const estadoJanela = j.encerrada ? 'encerrada' : j.acaba ? `<span class="atencao">acaba ${momento(j.acaba)}</span>` : `renova ${momento(j.fim)}`;
  const periodo = kind === 'five_hour' ? `${momento(inicio)} às ${hora(j.fim)}` : `${quando(inicio)} a ${quando(j.fim)}`;
  return `${seg}<div class="total-limite"><strong class="${j.nivel || ''}">${j.usado}%</strong><span class="fraco">do limite usado · ${estadoJanela}<br>${periodo}</span></div>
    ${j.encerrada ? '' : decide(j, tarefas, total) + avisos()}
    ${d && d.fora ? `<p class="aviso-fora"><b>Uso externo:</b> pelo menos ${d.fora}% ${dica('Subiu sem nada rodando no agentes.chat nem no PC: claude.ai, ChatGPT, celular ou outro computador.')}</p>` : ''}
    ${d && d.semOrigem ? `<p class="fraco sem-origem">Sem origem: ${d.semOrigem}% ${dica('Já estava usado na primeira leitura da janela, ou subiu depois do último envio. Não dá para saber de onde veio.')}</p>` : ''}
    ${registro ? listaTarefas(tarefas, total, abertas) + '<p class="fraco rodape">A parte considera só o que foi registrado.</p>' : '<p class="vazio fraco">Sem detalhe: esta ferramenta não registra a que horas rodou.</p>'}`;
}

// Visão geral: cada limite aberto, pelo tempo de janela que passou e o quanto foi usado.
function geral(lista) {
  const series = [];
  for (const p of lista) for (const [kind, j] of Object.entries(p.janelas)) {
    if (j.parada || j.venceu || (visao.tipo !== 'todos' && visao.tipo !== kind)) continue;
    const inicio = j.fim - DURA[kind];
    let maior = 0;
    const pts = daJanela(p.plano, kind, j.fim).map(h => [Math.min(1, Math.max(0, (new Date(h.at) - inicio) / DURA[kind])), maior = Math.max(maior, h.usado)]);
    pts.push([Math.max(j.passou, pts.at(-1)?.[0] || 0), Math.max(j.usado, maior)]);
    series.push({chave: p.plano + '|' + kind, plano: p.plano, kind, j, pts, risco: !!j.acaba || j.usado >= 90});
  }
  const L = 100, caminho = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * L).toFixed(2)} ${(100 - y).toFixed(2)}`).join('');
  // Os rótulos não se sobrepõem: quem está perto de outro sobe.
  const rotulos = series.map(s => { const [x, y] = s.pts.at(-1); return {s, x, y, topo: 100 - y}; }).sort((a, b) => b.topo - a.topo);
  rotulos.forEach((r, i) => { for (const o of rotulos.slice(0, i)) if (Math.abs(o.x - r.x) < .3 && Math.abs(o.topo - r.topo) < 5) r.topo = o.topo - 5; });
  const tipos = [['todos', 'Todos'], ['five_hour', '5 horas'], ['seven_day', 'Semana']];
  return `<div class="cartao geral"><div class="geral-topo"><div><h2>Ritmo de cada limite</h2><p class="fraco">Tracejado: se o ritmo médio da janela continuar. Clique em um limite.</p></div>
    <div class="seg" role="group" aria-label="Tipo de limite">${tipos.map(([v, n]) => `<button type="button" data-tipo="${v}" aria-pressed="${v === visao.tipo}">${n}</button>`).join('')}</div></div>
    ${series.length ? `<div class="plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${[0, 25, 50, 75, 100].map(v => `<line x1="0" x2="100" y1="${v}" y2="${v}" class="grade"/>`).join('')}<line x1="0" y1="100" x2="100" y2="0" class="diagonal"/>
      ${series.map(s => { const [x, y] = s.pts.at(-1), xf = s.j.acaba ? (s.j.acaba - (s.j.fim - DURA[s.kind])) / DURA[s.kind] : 0;
        return `<path class="${s.risco ? 'risco' : ''}" data-chave="${esc(s.chave)}" d="${caminho(s.pts)}"/>` + (xf ? `<path class="risco projecao" data-chave="${esc(s.chave)}" d="${caminho([[x, y], [xf, 100]])}"/>` : ''); }).join('')}</svg>
      ${[0, 50, 100].map(v => `<span class="marca-y" style="top:${100 - v}%">${v}%</span>`).join('')}
      ${rotulos.map(({s, x, topo}) => `<button type="button" class="ponto${s.risco ? ' risco' : ''}${x > .6 ? ' esquerda' : ''}" data-limite="${esc(s.chave)}" data-chave="${esc(s.chave)}" style="left:${x * 100}%;top:${topo}%"><i></i>${esc(s.plano)} · ${s.kind === 'five_hour' ? '5 h' : 'semana'} <span class="fraco">${s.j.usado}%</span></button>`).join('')}
    </div><div class="eixo-x fraco"><span>janela começa</span><span>metade do tempo</span><span>renova</span></div>` : '<p class="vazio fraco">Nenhuma janela em andamento.</p>'}</div>`;
}

function janela(j, nome) {
  if (!j) return `<div class="janela"><span class="valor"><span>${nome}</span><strong class="fraco">sem limite</strong></span><span class="trilho" aria-hidden="true"></span></div>`;
  const falta = j.fim - Date.now(), chave = j.plano + '|' + j.kind;
  const renova = j.parada ? 'começa no próximo uso' : j.venceu ? 'já renovou' : falta < 36e5 ? `renova em ${Math.max(1, Math.round(falta / 6e4))} min` : `renova ${momento(j.fim)}`;
  const aviso = j.usado >= 100 ? 'Limite atingido' : j.acaba ? `Acaba ${momento(j.acaba)}` : '';
  return `<button type="button" class="janela abre" data-limite="${esc(chave)}" aria-expanded="${visao.aberto === chave}"><span class="valor"><span>${nome}</span><strong class="${j.nivel}">${Math.max(0, 100 - j.usado)}% livre</strong></span>
    <span class="trilho" role="img" aria-label="${j.usado}% usado, ${Math.round(j.passou * 100)}% do período passou"><i class="${j.nivel}" style="width:${Math.min(100, j.usado)}%"></i>${j.venceu || j.parada ? '' : `<b style="left:${j.passou * 100}%"></b>`}</span>
    <span class="linha-renova">${renova}</span>${aviso ? `<span class="aviso-ritmo ${j.nivel}">${aviso}</span>` : ''}</button>`;
}

// O detalhe vai ao lado no computador e embaixo do plano em tela estreita.
function painel(lista) {
  const abertas = new Set([...document.querySelectorAll('#lado details[open], .embaixo details[open]')].map(d => d.dataset.k));
  const [plano, kind] = (visao.aberto || '|').split('|'), p = lista.find(x => x.plano === plano);
  if (!p) visao.aberto = null;
  for (const b of document.querySelectorAll('button.abre')) b.setAttribute('aria-expanded', b.dataset.limite === visao.aberto);
  document.querySelectorAll('.embaixo').forEach(e => e.remove());
  const topo = p && `<div class="topo-cartao"><h2>${esc(p.plano)} <span class="fraco">· ${NOME_JANELA[kind]}</span></h2><button type="button" class="fechar" data-fechar aria-label="Fechar">×</button></div>`;
  const html = p ? `<div class="cartao detalhe">${topo}${corpo(p, kind, abertas)}</div>` : '';
  $('#lado').innerHTML = largo.matches ? html || geral(lista) : '';
  if (!largo.matches && p) document.querySelector(`.plano[data-plano="${CSS.escape(p.plano)}"]`).insertAdjacentHTML('beforeend', `<div class="embaixo">${html}</div>`);
}

function abre(chave) {
  if (visao.aberto === chave) visao.aberto = null;
  else {
    visao.aberto = chave;
    const [plano, kind] = chave.split('|'), j = limites().find(p => p.plano === plano)?.janelas[kind];
    visao.qual = j && !j.parada && !j.venceu ? 'atual' : 'anterior';
  }
  painel(limites());
}

function planos() {
  const lista = limites(), [frase, explica] = resumo(lista);
  $('#frase').innerHTML = frase;
  $('#explica').innerHTML = explica;
  $('#planos').innerHTML = lista.map(p => `<div class="plano" data-plano="${esc(p.plano)}"><div><h3>${esc(p.plano)}</h3>${Date.now() - new Date(p.lido) > 3 * 36e5 ? `<div class="fraco atencao">lido ${momento(p.lido)}</div>` : ''}</div>${janela(p.janelas.five_hour, '5 horas')}${janela(p.janelas.seven_day, 'Semana')}</div>`).join('');
  painel(lista);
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
  const partes = soPC ? 'Neste computador' : estado.origem === 'tudo' ? `${parte('pc')}% no seu PC, ${parte('agentes')}% no agentes.chat` : `Só ${estado.origem === 'pc' ? 'o seu PC' : 'o agentes.chat'}`;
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
  const [ag, pc, hist, frescas] = await Promise.all([le('agentes.json'), le('pc.json'), le('historico.json'), le('leituras_pc.json')]);
  historico = hist || [];
  atividade = [...(ag?.atividade || []), ...(pc?.atividade || [])];
  gerado = Object.fromEntries([['agentes', ag], ['pc', pc]].filter(([, d]) => d?.geradoEm).map(([k, d]) => [k, new Date(d.geradoEm).getTime()]));
  contas = [...(ag?.contas || []), ...(pc?.contas || []), ...(frescas?.contas || [])];
  linhas = [];
  soPC = !ag && !!pc?.planos; // painel local: só este computador
  const nomes = new Set([...(ag?.planos || []), ...(pc?.planos || []), ...(ag?.contas || []).map(c => semOrigem(c.conta))]);
  PLANOS = [...[...nomes].slice(0, 7), 'Outros'];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const l of d?.linhas || []) {
    linhas.push({...l, origem, rotina: origem === 'agentes' && !!l.tarefa, dia: diaDe(l.at), plano: planoDe(l.conta),
      quem: l.quem || 'sem agente', tarefa: l.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[l.gatilho] || 'Outros')});
  }
  blocos = [];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const b of d?.blocos || [])
    blocos.push({...b, origem, meio: new Date(b.at).getTime() + 45e4, plano: planoDe(b.conta),
      quem: b.quem || 'sem agente', tarefa: b.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[b.gatilho] || 'Outros')});
  contextos = [];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const c of d?.contextos || [])
    contextos.push({...c, origem, quem: c.quem || 'sem agente', tarefa: c.tarefa || (origem === 'pc' ? 'Sessão sem título' : GATILHO[c.gatilho] || 'Outros')});
  $('[data-f="origem"]').style.display = soPC ? 'none' : '';
  $('#atualizado').innerHTML = [['agentes.chat', ag], ['Meu PC', pc]].filter(([nome]) => !(soPC && nome === 'agentes.chat')).map(([nome, d]) => !d ? `<span class="atencao">${nome}: sem dados</span>`
    : `<span class="${Date.now() - new Date(d.geradoEm) > 2 * 36e5 ? 'atencao' : ''}">${nome}: ${momento(d.geradoEm)}</span>`).join(' · ');
  planos(); anormal(); desenha();
}

document.addEventListener('click', e => {
  const t = s => e.target.closest(s);
  if (t('#abre-menu')) return menu(!$('#menu').classList.contains('aberto'));
  if (t('#menu a')) return menu(false);
  if (t('.dica-i')) return;
  if (t('[data-fechar]')) { visao.aberto = null; return painel(limites()); }
  const limite = t('[data-limite]');
  if (limite) return abre(limite.dataset.limite);
  if (t('[data-qual]')) { visao.qual = t('[data-qual]').dataset.qual; return painel(limites()); }
  if (t('[data-tipo]')) { visao.tipo = t('[data-tipo]').dataset.tipo; return painel(limites()); }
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
// Apontar um limite na visão geral destaca a linha dele.
function destaca(chave) {
  const plot = document.querySelector('.plot');
  if (!plot) return;
  plot.classList.toggle('foco', !!chave);
  plot.querySelectorAll('[data-chave]').forEach(e => e.classList.toggle('on', e.dataset.chave === chave));
}
for (const [ev, sai] of [['pointerover', false], ['focusin', false], ['pointerout', true], ['focusout', true]])
  document.addEventListener(ev, e => { const p = e.target.closest?.('.ponto'); if (p) destaca(sai ? null : p.dataset.chave); });
largo.addEventListener('change', planos);
mostraAba();
carrega();
setInterval(carrega, 5 * 60e3);
