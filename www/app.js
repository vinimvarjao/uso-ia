'use strict';
// Idioma: o que a pessoa escolheu; senão, o do aparelho. Datas e horas saem no fuso dele.
const guardado = (() => { try { return localStorage.getItem('idioma'); } catch { return null; } })();
const EN = (guardado || navigator.language || 'pt').slice(0, 2) !== 'pt';
const tr = (pt, en) => EN ? en : pt;
const LOCAL = EN ? (/^en/i.test(navigator.language) ? navigator.language : 'en-GB') : 'pt-BR';
document.documentElement.lang = EN ? 'en' : 'pt-BR';
if (EN) for (const e of document.querySelectorAll('[data-en]')) e.textContent = e.dataset.en;
if (EN) for (const e of document.querySelectorAll('[data-en-label]')) e.setAttribute('aria-label', e.dataset.enLabel);
if (EN) document.title = 'AI usage';
document.querySelector('#idioma').addEventListener('click', () => { try { localStorage.setItem('idioma', EN ? 'pt' : 'en'); } catch {} location.reload(); });
// Ordem dos planos: a do config.json da VPS; o que faltar entra na ordem das contas.
let PLANOS = ['Outros'];
const nomePlano = p => p === 'Outros' ? tr('Outros', 'Other') : p;
const semOrigem = conta => (conta || '').replace(/ \((VPS|PC)\)$/, '');
const planoDe = conta => { const p = semOrigem(conta); return PLANOS.includes(p) ? p : 'Outros'; };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt = n => n >= 1e6 ? (n / 1e6).toLocaleString(LOCAL, {maximumFractionDigits: 1}) + tr(' mi', 'M') : n >= 1e3 ? Math.round(n / 1e3).toLocaleString(LOCAL) + tr(' mil', 'K') : String(Math.round(n));
const diaDe = d => new Date(d).toLocaleDateString('sv-SE');
const quando = d => new Date(d).toLocaleString(LOCAL, {weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}).replace('.,', ',');
const diaBR = s => EN ? s.slice(5, 7) + '/' + s.slice(8) : s.slice(8) + '/' + s.slice(5, 7);
const mediana = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const GATILHO = {dm: tr('Conversa direta', 'Direct chat'), mention: tr('Menção em grupo', 'Group mention'), router: tr('Roteamento de mensagem', 'Message routing')};
const estado = {periodo: '7', de: '', ate: '', origem: 'tudo', grupo: 'quem', cache: false, recentes: 7};
let linhas = [], blocos = [], contas = [], historico = [], atividade = [], gerado = {}, contextos = [], todosContextos = false, todoRanking = false, todosAchados = false;
let soPC = false;
// O que está escolhido na aba Agora: o limite aberto ("plano|janela"), a janela mostrada e o filtro da visão geral.
const visao = {aberto: null, qual: 'atual', tipo: 'seven_day'};
const largo = matchMedia('(min-width:70rem)');
const DURA = {five_hour: 5 * 36e5, seven_day: 7 * 864e5}, NOME_JANELA = {five_hour: tr('5 horas', '5 hours'), seven_day: tr('semana', 'week')};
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
// Conta por calendário, não por 24 horas: onde há horário de verão um dia pode ter 23 ou 25.
const maisDias = (dia, n) => { const d = new Date(dia + 'T12:00:00'); d.setDate(d.getDate() + n); return diaDe(d); };
function diasAtras(n) { const r = [], hoje = diaDe(Date.now()); for (let i = n - 1; i >= 0; i--) r.push(maisDias(hoje, -i)); return r; }
function intervalo(de, ate) { const r = []; for (let d = de; d <= ate; d = maisDias(d, 1)) r.push(d); return r; }
function diasDoPeriodo() {
  const p = estado.periodo, hoje = diaDe(Date.now()), ontem = maisDias(hoje, -1);
  if (p === 'hoje') return [hoje];
  if (p === 'ontem') return [ontem];
  if (p === 'mes') return intervalo(hoje.slice(0, 8) + '01', hoje);
  if (p === 'mespassado') { const fim = maisDias(hoje.slice(0, 8) + '01', -1); return intervalo(fim.slice(0, 8) + '01', fim); }
  if (p === 'livre') { const a = estado.de || hoje, b = estado.ate || hoje; return intervalo(a < b ? a : b, a < b ? b : a).slice(-366); }
  return diasAtras(Number(p));
}

// De onde vem cada linha: no agentes.chat é um agente, no PC é uma pasta.
const chaveQuem = l => l.origem + '|' + l.quem;
const chaveTarefa = l => chaveQuem(l) + '|' + l.tarefa;
const onde = l => `<span>${l.origem === 'pc' ? tr('PC, pasta', 'PC, folder') : tr('agentes.chat, agente', 'agentes.chat, agent')} ${esc(l.quem)}</span>`;
const vezes = n => n.toLocaleString(LOCAL, {maximumFractionDigits: 1}) + '×';
const hora = d => new Date(d).toLocaleTimeString(LOCAL, {hour: '2-digit', minute: '2-digit'});
const momento = d => diaDe(d) === diaDe(Date.now()) ? tr('hoje ', 'today ') + hora(d) : quando(d);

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

const dur = ms => ms >= 864e5 ? `${Math.round(ms / 864e5)} ${ms >= 1.5 * 864e5 ? tr('dias', 'days') : tr('dia', 'day')}` : ms >= 36e5 ? `${Math.floor(ms / 36e5)}h${String(Math.floor(ms % 36e5 / 6e4)).padStart(2, '0')}` : `${Math.max(1, Math.round(ms / 6e4))} min`;
const marcado = j => `<span class="${j.nivel}">${esc(j.plano)}</span>`;
const daSemana = j => j.kind === 'seven_day';

// O topo: primeiro o que deixa parado por mais tempo, com o limite semanal na frente.
function resumo(lista) {
  if (!lista.length) return [tr('Sem leitura de limites ainda.', 'No limit readings yet.'), ''];
  const riscos = lista.flatMap(p => Object.values(p.janelas).filter(j => j.usado >= 100 || j.acaba)
      .filter(j => daSemana(j) || !(p.janelas.seven_day?.usado >= 100))) // com a semana esgotada, o de 5 horas não importa
    .map(j => ({...j, parado: j.fim - (j.usado >= 100 ? Date.now() : j.acaba)}))
    .sort((a, b) => daSemana(b) - daSemana(a) || b.parado - a.parado);
  if (!riscos.length) {
    const perto = lista.flatMap(p => Object.values(p.janelas)).filter(j => j.usado >= 90).sort((a, b) => daSemana(b) - daSemana(a) || b.usado - a.usado)[0];
    return perto ? [tr(`${marcado(perto)} está perto do limite.`, `${marcado(perto)} is close to its limit.`), tr(`Restam ${100 - perto.usado}% ${daSemana(perto) ? 'da semana' : 'das 5 horas'}, que renova ${momento(perto.fim)}.`, `${100 - perto.usado}% of the ${daSemana(perto) ? 'week' : '5 hours'} left, resets ${momento(perto.fim)}.`)]
      : [tr('Pode trabalhar. Nenhum limite preocupa.', 'Go ahead. No limit to worry about.'), ''];
  }
  const [a, ...resto] = riscos;
  const frase = a.usado >= 100 ? tr(`${marcado(a)} está parado até ${momento(a.fim)}.`, `${marcado(a)} is stopped until ${momento(a.fim)}.`) : tr(`${marcado(a)} pode ficar ${dur(a.parado)} parado.`, `${marcado(a)} may be stopped for ${dur(a.parado)}.`);
  const explica = a.usado >= 100 ? tr(`${daSemana(a) ? 'O limite da semana' : 'A janela de 5 horas'} esgotou.`, `The ${daSemana(a) ? 'weekly limit' : '5-hour window'} is used up.`)
    : tr(`${daSemana(a) ? 'A semana' : 'A janela de 5 horas'} acaba ${momento(a.acaba)} e só renova ${momento(a.fim)}.`, `The ${daSemana(a) ? 'week' : '5-hour window'} runs out ${momento(a.acaba)} and only resets ${momento(a.fim)}.`);
  const menor = j => j.usado >= 100 ? tr(`${marcado(j)} está parado até ${momento(j.fim)}.`, `${marcado(j)} is stopped until ${momento(j.fim)}.`)
    : !daSemana(j) && diaDe(j.acaba) === diaDe(Date.now()) ? tr(`Hoje: ${marcado(j)} pausa das ${hora(j.acaba)} às ${hora(j.fim)}.`, `Today: ${marcado(j)} pauses from ${hora(j.acaba)} to ${hora(j.fim)}.`)
    : tr(`${marcado(j)} pode ficar ${dur(j.parado)} parado.`, `${marcado(j)} may be stopped for ${dur(j.parado)}.`);
  return [frase, explica + resto.slice(0, 3).map(j => `<span class="menor">${menor(j)}</span>`).join('')];
}

// Para decidir: quanto frear, onde frear e para onde passar.
function decide(j, tarefas, total) {
  let ritmo = tr('dá para chegar até a renovação.', 'you can make it to the reset.');
  if (j.usado >= 100) ritmo = tr(`esgotado até ${momento(j.fim)}.`, `used up until ${momento(j.fim)}.`);
  else if (j.acaba) {
    const f = ((100 - j.usado) / (1 - j.passou)) / (j.usado / j.passou);
    const quanto = f > .85 ? tr('um pouco menos do que', 'a bit less than') : f > .65 ? tr('cerca de três quartos do que', 'about three quarters of what') : f > .4 ? tr('cerca de metade do que', 'about half of what') : f > .2 ? tr('cerca de um terço do que', 'about a third of what') : tr('quase nada perto do que', 'next to nothing compared with what');
    ritmo = tr(`para chegar até ${momento(j.fim)}, gaste ${quanto} vem gastando.`, `to last until ${momento(j.fim)}, spend ${quanto} you have been spending.`);
  }
  const folga = limites().filter(p => p.plano !== j.plano && Date.now() - new Date(p.lido) < 3 * 36e5 && p.janelas.seven_day
      && p.janelas.seven_day.usado < 90 && !p.janelas.seven_day.acaba && !p.janelas.five_hour?.acaba && !(p.janelas.five_hour?.usado >= 90))
    .sort((a, b) => a.janelas.seven_day.usado - b.janelas.seven_day.usado)[0];
  const maior = tarefas[0];
  return `<dl class="decide"><dt>${tr('Ritmo', 'Pace')}</dt><dd>${ritmo}</dd>${maior ? `<dt>${tr('Maior gasto', 'Biggest spend')}</dt><dd>${esc(maior.titulo)}, ${Math.round(maior.v / total * 100)}% ${tr('do registrado', 'of what was recorded')}</dd>` : ''}${folga ? `<dt>${tr('Com folga', 'Has room')}</dt><dd>${esc(folga.plano)}, ${100 - folga.janelas.seven_day.usado}% ${tr('livre na semana', 'free this week')}</dd>` : ''}</dl>`;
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
  if (!tarefas.length) return `<p class="vazio fraco">${tr('Nada registrado no PC nem no agentes.chat nesta janela.', 'Nothing recorded on the PC or agentes.chat in this window.')}</p>`;
  const maior = tarefas[0].v;
  const linha = t => `<details class="fonte" data-k="${esc(t.chave)}"${abertas.has(t.chave) ? ' open' : ''}><summary><span class="nome">${esc(t.titulo)}<span class="meta">${onde(t.l)}${ramo(t.l)}</span></span><span class="fraco">${fmt(t.v)}</span><b>${Math.round(t.v / total * 100)}%</b><span class="medida"><i style="width:${t.v / maior * 100}%"></i></span></summary>
    <div class="dentro">${t.execs.slice(0, 10).map(e => `<div class="sub">${item(`${quando(e.at)} <span class="fraco">${esc(e.modelos)}</span>`, '', e.v, t.v)}</div>`).join('')}${t.execs.length > 10 ? `<p class="fraco">${tr('Mostrando as 10 mais recentes de', 'Showing the 10 latest of')} ${t.execs.length}.</p>` : ''}</div></details>`;
  const resto = tarefas.slice(6);
  return `<div class="cab-lista fraco"><span>${tr('Registrado nesta janela', 'Recorded in this window')}</span><span>${tr('tokens novos', 'new tokens')}</span><span>${tr('parte', 'share')}</span></div>${tarefas.slice(0, 6).map(linha).join('')}` +
    (resto.length ? `<details class="resto" data-k="resto"${abertas.has('resto') ? ' open' : ''}><summary class="fraco">${tr(`Outras ${resto.length} tarefas`, `${resto.length} more tasks`)}</summary>${resto.map(linha).join('')}</details>` : '');
}

function avisos() {
  const atrasados = [['pc', tr('O PC', 'The PC'), tr('nele', 'there')], ['agentes', tr('O agentes.chat', 'agentes.chat'), tr('nele', 'there')]].filter(([k]) => !(soPC && k === 'agentes')).filter(([k]) => !gerado[k] || Date.now() - gerado[k] > PRAZO[k]);
  if (!atrasados.length) return `<p class="fraco envio">${tr('PC enviou até', 'PC sent up to')} ${momento(gerado.pc)} ${soPC ? '' : `· agentes.chat ${tr('até', 'up to')} ${momento(gerado.agentes)}`}</p>`;
  return atrasados.map(([k, nome, ele]) => `<p class="alerta-envio">${gerado[k] ? tr(`${nome} não envia desde ${momento(gerado[k])}. O que rodou ${ele} depois disso ainda não aparece aqui.`, `${nome} has not sent since ${momento(gerado[k])}. What ran ${ele} after that is not shown yet.`) : tr(`${nome} não enviou dados.`, `${nome} has sent no data.`)}</p>`).join('');
}

function corpo(p, kind, abertas) {
  const atual = p.janelas[kind], aberta = atual && !atual.parada && !atual.venceu;
  const qual = visao.qual;
  const seg = `<div class="seg qual" role="group" aria-label="${tr('Janela', 'Window')}">${[['atual', tr('Atual', 'Current')], ['anterior', tr('Anterior', 'Previous')]].map(([v, n]) => `<button type="button" data-qual="${v}" aria-pressed="${v === qual}">${n}</button>`).join('')}</div>`;
  const j = qual === 'atual' ? (aberta ? atual : null) : anterior(p.plano, kind, atual);
  if (!j) return seg + `<p class="vazio fraco">${qual === 'atual' ? tr('A janela atual ainda não começou.', 'The current window has not started yet.') : tr('Ainda não há leitura guardada de uma janela anterior.', 'No saved reading of a previous window yet.')}</p>`;
  const inicio = j.fim - DURA[kind], registro = !SEM_REGISTRO.test(p.plano);
  const tarefas = registro ? tarefasDe(p.plano, inicio, j.fim) : [], total = tarefas.reduce((s, t) => s + t.v, 0);
  const d = registro && j.usado ? divide(p.plano, kind, j.fim, j.usado) : null;
  const estadoJanela = j.encerrada ? tr('encerrada', 'ended') : j.acaba ? `<span class="atencao">${tr('acaba', 'runs out')} ${momento(j.acaba)}</span>` : `${tr('renova', 'resets')} ${momento(j.fim)}`;
  const periodo = kind === 'five_hour' ? `${momento(inicio)} ${tr('às', 'to')} ${hora(j.fim)}` : `${quando(inicio)} ${tr('a', 'to')} ${quando(j.fim)}`;
  return `${seg}<div class="total-limite"><strong class="${j.nivel || ''}">${j.usado}%</strong><span class="fraco">${tr('do limite usado', 'of the limit used')} · ${estadoJanela}<br>${periodo}</span></div>
    ${j.encerrada ? '' : decide(j, tarefas, total) + avisos()}
    ${d && d.fora ? `<p class="aviso-fora"><b>${tr('Uso externo:', 'External use:')}</b> ${tr('pelo menos', 'at least')} ${d.fora}% ${dica(tr('Subiu sem nada rodando no agentes.chat nem no PC: claude.ai, ChatGPT, celular ou outro computador.', 'It rose with nothing running in agentes.chat or on the PC: claude.ai, ChatGPT, phone or another computer.'))}</p>` : ''}
    ${d && d.semOrigem ? `<p class="fraco sem-origem">${tr('Sem origem', 'Unknown origin')}: ${d.semOrigem}% ${dica(tr('Já estava usado na primeira leitura da janela, ou subiu depois do último envio. Não dá para saber de onde veio.', 'Already used at the first reading of the window, or rose after the last upload. There is no way to tell where it came from.'))}</p>` : ''}
    ${registro ? listaTarefas(tarefas, total, abertas) + `<p class="fraco rodape">${tr('A parte considera só o que foi registrado.', 'Shares only count what was recorded.')}</p>` : `<p class="vazio fraco">${tr('Sem detalhe: esta ferramenta não registra a que horas rodou.', 'No detail: this tool does not record when it ran.')}</p>`}`;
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
  const estreito = matchMedia('(max-width:40rem)').matches; // tela pequena: cada rótulo ocupa quase a largura toda
  rotulos.forEach((r, i) => { for (const o of rotulos.slice(0, i)) if (Math.abs(o.x - r.x) < (estreito ? .7 : .3) && Math.abs(o.topo - r.topo) < 6) r.topo = o.topo - 6; });
  const tipos = [['todos', tr('Todos', 'All')], ['five_hour', tr('5 horas', '5 hours')], ['seven_day', tr('Semana', 'Week')]];
  return `<div class="cartao geral"><div class="geral-topo"><div><h2>${tr('Ritmo de cada limite', 'Pace of each limit')}</h2><p class="fraco">${tr('Tracejado: se o ritmo médio da janela continuar. Clique em um limite.', "Dashed: if the window's average pace continues. Click a limit.")}</p></div>
    <div class="seg" role="group" aria-label="${tr('Tipo de limite', 'Limit type')}">${tipos.map(([v, n]) => `<button type="button" data-tipo="${v}" aria-pressed="${v === visao.tipo}">${n}</button>`).join('')}</div></div>
    ${series.length ? `<div class="plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${[0, 25, 50, 75, 100].map(v => `<line x1="0" x2="100" y1="${v}" y2="${v}" class="grade"/>`).join('')}<line x1="0" y1="100" x2="100" y2="0" class="diagonal"/>
      ${series.map(s => { const [x, y] = s.pts.at(-1), xf = s.j.acaba ? (s.j.acaba - (s.j.fim - DURA[s.kind])) / DURA[s.kind] : 0;
        return `<path class="${s.risco ? 'risco' : ''}" data-chave="${esc(s.chave)}" d="${caminho(s.pts)}"/>` + (xf ? `<path class="risco projecao" data-chave="${esc(s.chave)}" d="${caminho([[x, y], [xf, 100]])}"/>` : ''); }).join('')}</svg>
      ${[0, 50, 100].map(v => `<span class="marca-y" style="top:${100 - v}%">${v}%</span>`).join('')}
      ${rotulos.map(({s, x, topo}) => `<button type="button" class="ponto${s.risco ? ' risco' : ''}${x > .6 ? ' esquerda' : ''}" data-limite="${esc(s.chave)}" data-chave="${esc(s.chave)}" style="left:${x * 100}%;top:${topo}%"><i></i>${esc(s.plano)} · ${s.kind === 'five_hour' ? '5 h' : tr('semana', 'week')} <span class="fraco">${s.j.usado}%</span></button>`).join('')}
    </div><div class="eixo-x fraco"><span>${tr('janela começa', 'window starts')}</span><span>${tr('metade do tempo', 'half the time')}</span><span>${tr('renova', 'resets')}</span></div>` : `<p class="vazio fraco">${tr('Nenhuma janela em andamento.', 'No window in progress.')}</p>`}</div>`;
}

function janela(j, nome) {
  if (!j) return `<div class="janela"><span class="valor"><span>${nome}</span><strong class="fraco">${tr('sem limite', 'no limit')}</strong></span><span class="trilho" aria-hidden="true"></span></div>`;
  const falta = j.fim - Date.now(), chave = j.plano + '|' + j.kind;
  const renova = j.parada ? tr('começa no próximo uso', 'starts on next use') : j.venceu ? tr('já renovou', 'already reset') : falta < 36e5 ? `${tr('renova em', 'resets in')} ${Math.max(1, Math.round(falta / 6e4))} min` : `${tr('renova', 'resets')} ${momento(j.fim)}`;
  const aviso = j.usado >= 100 ? tr('Limite atingido', 'Limit reached') : j.acaba ? `${tr('Acaba', 'Runs out')} ${momento(j.acaba)}` : '';
  return `<button type="button" class="janela abre" data-limite="${esc(chave)}" aria-expanded="${visao.aberto === chave}"><span class="valor"><span>${nome}</span><strong class="${j.nivel}">${Math.max(0, 100 - j.usado)}% <small>${tr('livre', 'free')}</small></strong></span>
    <span class="trilho" role="img" aria-label="${Math.max(0, 100 - j.usado)}% ${tr('livre', 'free')}, ${Math.round((1 - j.passou) * 100)}% ${tr('do período falta', 'of the period left')}"><i class="${j.nivel}" style="width:${Math.max(0, 100 - j.usado)}%"></i>${j.venceu || j.parada ? '' : `<b style="left:${(1 - j.passou) * 100}%"></b>`}</span>
    <span class="linha-renova">${renova}</span>${aviso ? `<span class="aviso-ritmo ${j.nivel}">${aviso}</span>` : ''}</button>`;
}

// O detalhe vai ao lado no computador e embaixo do plano em tela estreita.
function painel(lista) {
  const abertas = new Set([...document.querySelectorAll('#lado details[open], .embaixo details[open]')].map(d => d.dataset.k));
  const [plano, kind] = (visao.aberto || '|').split('|'), p = lista.find(x => x.plano === plano);
  if (!p) visao.aberto = null;
  for (const b of document.querySelectorAll('button.abre')) b.setAttribute('aria-expanded', b.dataset.limite === visao.aberto);
  document.querySelectorAll('.embaixo').forEach(e => e.remove());
  const topo = p && `<div class="topo-cartao"><h2>${esc(p.plano)} <span class="fraco">· ${NOME_JANELA[kind]}</span></h2><button type="button" class="fechar" data-fechar aria-label="${tr('Fechar', 'Close')}">×</button></div>`;
  const html = p ? `<div class="cartao detalhe">${topo}${corpo(p, kind, abertas)}</div>` : '';
  $('#lado').innerHTML = largo.matches && html || geral(lista); // estreito: o detalhe vai embaixo do plano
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
  $('#planos').innerHTML = lista.map(p => `<div class="plano" data-plano="${esc(p.plano)}"><div><h3>${esc(p.plano)}</h3>${Date.now() - new Date(p.lido) > 3 * 36e5 ? `<div class="fraco atencao">${tr('lido', 'read')} ${momento(p.lido)}</div>` : ''}</div>${janela(p.janelas.five_hour, tr('5 horas', '5 hours'))}${janela(p.janelas.seven_day, tr('Semana', 'Week'))}</div>`).join('');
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
      achados.push({p: ult.v / costume, grupo: 'tarefa', chave: chaveTarefa(ls[0]), t: tr(`${esc(nome)} gastou ${vezes(ult.v / costume)} o normal`, `${esc(nome)} spent ${vezes(ult.v / costume)} its usual`),
        s: `${esc(ls[0].quem)} · ${fmt(ult.v)} ${momento(ult.at)}, ${tr('o costume é', 'usually')} ${fmt(costume)}${ult.alterada ? ` · ${tr('rotina alterada em', 'routine changed on')} ${diaBR(diaDe(ult.alterada))}` : ''}`});
  }
  // Agentes e projetos: um dia recente contra os dias ativos das duas semanas anteriores.
  for (const [chave, ls] of agrupa(linhas, chaveQuem)) {
    const porDia = agrupa(ls, l => l.dia);
    for (const d of recentes) {
      if (!porDia.has(d)) continue;
      const v = porDia.get(d).reduce((a, l) => a + l.novo, 0), limite = maisDias(d, -14);
      const antes = [...porDia].filter(([k]) => k < d && k >= limite).map(([, x]) => x.reduce((a, l) => a + l.novo, 0));
      if (antes.length < 3) continue;
      const costume = mediana(antes);
      if (v > 2 * costume && v > 1e5) achados.push({p: v / costume, grupo: 'quem', chave, t: tr(`${esc(ls[0].quem)} gastou ${vezes(v / costume)} o normal`, `${esc(ls[0].quem)} spent ${vezes(v / costume)} its usual`),
        s: `${ls[0].origem === 'pc' ? tr('Pasta no PC', 'PC folder') : tr('Agente', 'Agent')} · ${fmt(v)} ${tr('em', 'on')} ${diaBR(d)}, ${tr('um dia comum é', 'a normal day is')} ${fmt(costume)}`});
    }
  }
  achados.sort((a, b) => b.p - a.p);
  const botao = (dados, t, s, ir) => `<button type="button" class="achado" ${dados}><span><span>${t}</span><span class="fraco">${s}</span></span><span class="fraco ir">${ir} ›</span></button>`;
  let html = achados.slice(0, todosAchados ? 8 : 2).map(a => botao(`data-grupo="${a.grupo}" data-chave="${esc(a.chave)}"`, a.t, a.s, tr('Ver gasto', 'See spend'))).join('');
  if (!todosAchados && achados.length > 2) html += `<button type="button" class="mais" data-mais="achados">${tr('Ver mais', 'See')} ${Math.min(8, achados.length) - 2} ${tr('fora do normal', 'more unusual')}</button>`;
  const grandes = contextosRecentes(7).filter(c => c.agora >= GRANDE);
  if (grandes.length) html += botao('data-chats', tr(`${grandes.length > 1 ? `${grandes.length} chats muito grandes` : 'Um chat muito grande'} nos últimos 7 dias`, `${grandes.length > 1 ? `${grandes.length} very large chats` : 'One very large chat'} in the last 7 days`), tr(`O maior está com ${fmt(grandes[0].agora)} tokens. Começar um chat novo economiza.`, `The largest has ${fmt(grandes[0].agora)} tokens. Starting a new chat saves.`), tr('Ver chats', 'See chats'));
  $('#anormal').innerHTML = html || `<p class="fraco">${tr('Nada passou do dobro do costume. Só entra aqui o que já tem pelo menos três medições para comparar.', 'Nothing went past twice its usual. Only items with at least three measurements show up here.')}</p>`;
}

const daOrigem = l => estado.origem === 'tudo' || l.origem === estado.origem;
function filtradas() { const dias = new Set(diasDoPeriodo()); return linhas.filter(l => dias.has(l.dia) && daOrigem(l)); }

let colunas = new Map();
function cabecalho() {
  const ls = filtradas(), dias = diasDoPeriodo(), p = estado.periodo;
  const nome = p === 'hoje' ? tr('hoje', 'today') : p === 'ontem' ? tr('ontem', 'yesterday') : /^\d+$/.test(p) ? tr(`nos últimos ${p} dias`, `in the last ${p} days`) : dias.length === 1 ? tr('em ', 'on ') + diaBR(dias[0]) : tr(`de ${diaBR(dias[0])} a ${diaBR(dias.at(-1))}`, `from ${diaBR(dias[0])} to ${diaBR(dias.at(-1))}`);
  $('#total').innerHTML = `${fmt(soma(ls))} <span>${tr(estado.cache ? 'tokens com releitura de cache' : 'tokens novos', estado.cache ? 'tokens with cache rereads' : 'new tokens')} ${nome}</span>`;
  const total = soma(ls), parte = o => Math.round(soma(ls.filter(l => l.origem === o)) / (total || 1) * 100);
  const partes = soPC ? tr('Neste computador', 'On this computer') : estado.origem === 'tudo' ? tr(`${parte('pc')}% no seu PC, ${parte('agentes')}% no agentes.chat`, `${parte('pc')}% on your PC, ${parte('agentes')}% on agentes.chat`) : tr(`Só ${estado.origem === 'pc' ? 'o seu PC' : 'o agentes.chat'}`, `Only ${estado.origem === 'pc' ? 'your PC' : 'agentes.chat'}`);
  $('#detalhe-total').textContent = total ? partes : '';
}

function grafico() {
  const escolhidos = diasDoPeriodo(), marcados = new Set(escolhidos);
  // Com um dia só, os seis anteriores aparecem apagados, para comparar.
  const dias = escolhidos.length >= 7 ? escolhidos : intervalo(maisDias(escolhidos.at(-1), -6), escolhidos.at(-1));
  const visiveis = new Set(dias);
  colunas = agrupa(linhas.filter(l => visiveis.has(l.dia) && daOrigem(l)), l => l.dia);
  const max = Math.max(1, ...dias.map(d => soma(colunas.get(d) || [])));
  const largura = $('#grafico').clientWidth || 600, poucas = dias.length <= 10, cada = Math.ceil(dias.length / (largura / 52));
  $('#grafico').innerHTML = `<div class="colunas${poucas ? '' : ' muitas'}">${dias.map((d, i) => {
    const v = soma(colunas.get(d) || []), rotulo = poucas || (dias.length - 1 - i) % cada === 0 ? (d === diaDe(Date.now()) && poucas ? tr('hoje', 'today') : diaBR(d)) : '';
    return `<button type="button" class="col${marcados.has(d) ? '' : ' apagada'}" data-d="${d}" aria-label="${diaBR(d)}: ${fmt(v)}">${poucas ? `<b>${v ? fmt(v) : '0'}</b>` : ''}<i style="height:${v ? Math.max(2, v / max * 140) : 0}px"></i><small>${rotulo}</small></button>`;
  }).join('')}</div><div id="balao" hidden></div>`;
}

// Ao apontar ou tocar um dia: o total e a divisão por plano.
function mostraDia(col) {
  const d = col.dataset.d, ls = colunas.get(d) || [], balao = $('#balao');
  const partes = PLANOS.map(p => [p, soma(ls.filter(l => l.plano === p))]).filter(x => x[1] > 0);
  balao.innerHTML = `<div><strong>${diaBR(d)}</strong><strong>${fmt(soma(ls))}</strong></div>` + partes.map(([p, v]) => `<div><span>${esc(nomePlano(p))}</span><span>${fmt(v)}</span></div>`).join('');
  balao.hidden = false;
  const caixa = $('#grafico').clientWidth, x = col.offsetLeft + col.offsetWidth / 2;
  balao.style.left = (x + 16 + balao.offsetWidth <= caixa ? x + 16 : Math.max(0, x - 16 - balao.offsetWidth)) + 'px';
}
function escondeDia() { if ($('#balao')) $('#balao').hidden = true; }

const item = (titulo, meta, v, base) => `<div class="item"><span class="nome">${titulo}</span><span><strong>${fmt(v)}</strong> <span class="fraco">${Math.round(v / base * 100)}%</span></span></div>${meta ? `<div class="meta">${meta}</div>` : ''}`;
const ramo = l => l.ramoDe ? `<span>${tr('ramificação de', 'branched from')} “${esc(l.ramoDe)}”</span>` : '';
const maiores = (ls, chave) => [...agrupa(ls, chave)].map(([k, x]) => [k, soma(x), x]).filter(g => g[1] > 0).sort((a, b) => b[1] - a[1]);

// Nome e linha de contexto de um grupo, conforme a aba.
function rotulo(k, x) {
  const l = x[0];
  if (estado.grupo === 'quem') return [esc(l.quem), ''];
  if (estado.grupo === 'tarefa') return [esc(l.tarefa), onde(l) + (l.rotina ? `<span>${tr('rotina', 'routine')}</span>` : '') + ramo(l)];
  return [esc(estado.grupo === 'plano' ? nomePlano(k) : k), ''];
}

function detalhe(x, total) {
  if (estado.grupo === 'tarefa') {
    const execs = [...agrupa(x, l => l.id + l.dia).values()].sort((a, b) => a[0].at < b[0].at ? 1 : -1);
    return `<h4>${tr('Execuções', 'Runs')}</h4>` + execs.slice(0, 10).map(e => `<div class="sub">${item(e[0].origem === 'pc' ? diaBR(e[0].dia) : quando(e[0].at), esc([...new Set(e.map(l => l.modelo))].join(', ')), soma(e), total)}</div>`).join('')
      + (execs.length > 10 ? `<p class="fraco">${tr('Mostrando as 10 mais recentes de', 'Showing the 10 latest of')} ${execs.length}.</p>` : '');
  }
  const porOrigem = estado.grupo === 'quem' ? '' : `<p class="fraco">${tr('De onde vem', 'Source')}: ${maiores(x, l => l.origem).map(([o, v]) => `${o === 'pc' ? 'PC' : 'agentes.chat'} ${Math.round(v / total * 100)}%`).join(', ')}</p>`;
  const tarefas = maiores(x, chaveTarefa);
  const vem = estado.grupo === 'quem' ? `<p class="fraco">${x[0].origem === 'pc' ? tr('Pasta no PC', 'PC folder') : tr('Agente no agentes.chat', 'agentes.chat agent')}</p>` : porOrigem;
  return vem + `<h4>${tr('Maiores gastos', 'Biggest spends')}</h4>` + tarefas.slice(0, 8).map(([, v, t]) => `<div class="sub">${item(esc(t[0].tarefa), onde(t[0]) + ramo(t[0]), v, total)}</div>`).join('')
    + (tarefas.length > 8 ? `<p class="fraco">${tr(`Mais ${tarefas.length - 8} tarefas menores.`, `${tarefas.length - 8} more smaller tasks.`)}</p>` : '');
}

const abertos = raizDom => new Set([...document.querySelectorAll(raizDom + ' details[open]')].map(d => d.dataset.k));
function ranking(ls) {
  const chave = {quem: chaveQuem, tarefa: chaveTarefa, plano: l => l.plano, modelo: l => l.modelo}[estado.grupo];
  const grupos = maiores(ls, chave), total = soma(ls), max = grupos[0]?.[1] || 1;
  const aberto = abertos('#ranking'), vistos = todoRanking ? grupos : grupos.slice(0, 6);
  $('#ranking').innerHTML = vistos.map(([k, v, x]) => {
    const [titulo, meta] = rotulo(k, x), id = estado.grupo + '|' + k;
    return `<details class="linha" data-k="${esc(id)}"${aberto.has(id) ? ' open' : ''}><summary><div class="colunado"><span class="nome">${titulo}${meta ? `<span class="meta">${meta}</span>` : ''}</span><span class="medidor"><i style="width:${v / max * 100}%"></i></span><span class="num">${fmt(v)}</span><span class="pct">${Math.round(v / total * 100)}%</span></div></summary><div class="dentro">${detalhe(x, v)}</div></details>`;
  }).join('') + (grupos.length > vistos.length ? `<button type="button" class="mais" data-mais="ranking">${tr('Ver os outros', 'See the other')} ${grupos.length - vistos.length}</button>` : '')
    || `<p class="fraco">${tr('Sem uso nesse período.', 'No usage in this period.')}</p>`;
}

// Linha do contexto ao longo do chat; cada traço vertical é um resumo feito pelo programa.
function curva(c) {
  const L = 600, A = 90, pts = c.serie.map(([t, n]) => [new Date(t).getTime(), n]);
  const t0 = pts[0][0], dt = Math.max(1, pts.at(-1)[0] - t0), max = Math.max(c.pico, 1);
  const x = t => (t - t0) / dt * L, y = n => A - n / max * (A - 4);
  const linha = pts.map(([t, n], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(n).toFixed(1)}`).join('');
  const cortes = c.resumos.map(t => new Date(t).getTime()).filter(t => t >= t0)
    .map(t => `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="${A}" stroke="var(--fraco)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`).join('');
  return `<svg class="curva" viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img" aria-label="${tr(`Contexto de ${fmt(pts[0][1])} a ${fmt(c.agora)}, com pico de ${fmt(c.pico)}`, `Context from ${fmt(pts[0][1])} to ${fmt(c.agora)}, peak ${fmt(c.pico)}`)}">
    <path d="${linha}L${x(pts.at(-1)[0])} ${A}L0 ${A}Z" fill="var(--acento)" opacity=".15"/><path d="${linha}" fill="none" stroke="var(--acento)" stroke-width="2" vector-effect="non-scaling-stroke"/>${cortes}</svg>
    <div class="eixo fraco"><span>${quando(t0)}</span><span>${quando(c.ultimo)}</span></div>`;
}

// Os nomes vêm em português do coletor; em inglês, traduz na tela.
const CATEGORIAS = {"Lista de skills": "Skill list", "Skills carregadas": "Loaded skills", "Instruções dos conectores": "Connector instructions", "Lista de ferramentas e agentes": "Tool and agent list", "Arquivos de instrução e memória": "Instruction and memory files", "Arquivos anexados": "Attached files", "Suas mensagens": "Your messages", "Comandos no terminal": "Terminal commands", "Leitura de arquivos": "File reads", "Edição de arquivos": "File edits", "Subagentes": "Subagents", "Outros conectores": "Other connectors", "Conector ": "Connector ", "Ferramenta ": "Tool ", "Outras ferramentas": "Other tools", "Resumo da conversa": "Conversation summary", "Respostas da IA": "AI replies", "Instruções do sistema": "System instructions", "Avisos automáticos": "Automatic notices", "Raciocínio da IA": "AI reasoning", "Definições das ferramentas (fixo)": "Tool definitions (fixed)", "Não identificado": "Unidentified", "Demais": "Rest"};
const categoria = n => !EN ? n : n.startsWith('Conector ') || n.startsWith('Ferramenta ') ? n.replace(/^(Conector |Ferramenta )/, p => CATEGORIAS[p]) : CATEGORIAS[n] || n;

// Barras do que ocupa o contexto (estimativa feita pelos coletores).
function ocupantes(partes, total) {
  const max = partes[0]?.[1] || 1, resto = partes.slice(8).reduce((s, p) => s + p[1], 0);
  return [...partes.slice(0, 8), ...(resto ? [[tr('Demais', 'Rest'), resto]] : [])]
    .map(([nome, v]) => `<div class="sub">${item(esc(categoria(nome)), '', v, total)}<div class="barra"><i style="width:${Math.min(100, v / max * 100)}%"></i></div></div>`).join('');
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
  s.innerHTML = `<option value="">${tr('Todos', 'All')}</option>` + [...nomes].sort((a, b) => a[1].localeCompare(b[1], LOCAL))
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
    const resumido = c.resumos.length ? tr(`Resumido ${c.resumos.length} ${c.resumos.length > 1 ? 'vezes' : 'vez'}${c.herdados ? `, ${c.herdados} no chat de origem` : ''}.`, `Summarized ${c.resumos.length} ${c.resumos.length > 1 ? 'times' : 'time'}${c.herdados ? `, ${c.herdados} in the original chat` : ''}.`) : tr('Nunca foi resumido.', 'Never summarized.');
    const janela = c.janela ? tr(` Ocupa ${Math.round(c.agora / c.janela * 100)}% da janela do modelo.`, ` Uses ${Math.round(c.agora / c.janela * 100)}% of the model's window.`) : '';
    return `<details class="linha" data-k="${esc(c.id)}"${aberto.has(c.id) ? ' open' : ''}><summary><div class="chat">
      <span><span class="titulo">${esc(c.tarefa)}</span><span class="meta"><span>${esc(c.quem)} · ${momento(c.ultimo)}</span></span></span>
      <span class="medidor"><i class="${c.agora >= GRANDE ? 'atencao' : ''}" style="width:${c.agora / max * 100}%"></i></span><span class="num${c.agora >= GRANDE ? ' atencao' : ''}">${fmt(c.agora)}</span></div></summary>
      <div class="dentro"><p class="meta">${onde(c)}${ramo(c)}</p><p class="fraco">${tr('Pico de', 'Peak of')} ${fmt(c.pico)}. ${resumido}${janela}</p>${curva(c)}${c.partes?.length ? `<h4>${tr('O que ocupa o contexto agora (estimativa do que entrou desde o último resumo)', 'What fills the context now (estimate of what came in since the last summary)')}</h4>${ocupantes(c.partes, c.agora)}` : ''}</div></details>`;
  }).join('') + (lista.length > vistos.length ? `<button type="button" class="mais" data-mais="chats">${tr('Ver os outros', 'See the other')} ${lista.length - vistos.length} chats</button>` : '')
    || `<p class="fraco">${tr('Nenhum chat com atividade nesse período.', 'No chat with activity in this period.')}</p>`;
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
    linhas.push({...l, origem, rotina: origem === 'agentes' && !!l.tarefa, dia: l.at.endsWith('T12:00:00-03:00') ? l.at.slice(0, 10) : diaDe(l.at), plano: planoDe(l.conta),
      quem: l.quem || tr('sem agente', 'no agent'), tarefa: l.tarefa || (origem === 'pc' ? tr('Sessão sem título', 'Untitled session') : GATILHO[l.gatilho] || tr('Outros', 'Other'))});
  }
  blocos = [];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const b of d?.blocos || [])
    blocos.push({...b, origem, meio: new Date(b.at).getTime() + 45e4, plano: planoDe(b.conta),
      quem: b.quem || tr('sem agente', 'no agent'), tarefa: b.tarefa || (origem === 'pc' ? tr('Sessão sem título', 'Untitled session') : GATILHO[b.gatilho] || tr('Outros', 'Other'))});
  contextos = [];
  for (const [origem, d] of [['agentes', ag], ['pc', pc]]) for (const c of d?.contextos || [])
    contextos.push({...c, origem, quem: c.quem || tr('sem agente', 'no agent'), tarefa: c.tarefa || (origem === 'pc' ? tr('Sessão sem título', 'Untitled session') : GATILHO[c.gatilho] || tr('Outros', 'Other'))});
  $('[data-f="origem"]').style.display = soPC ? 'none' : '';
  $('#atualizado').innerHTML = [['agentes.chat', ag], [tr('Meu PC', 'My PC'), pc]].filter(([nome]) => !(soPC && nome === 'agentes.chat')).map(([nome, d]) => !d ? `<span class="atencao">${nome}: ${tr('sem dados', 'no data')}</span>`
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
  $('#' + id).min = maisDias(diaDe(Date.now()), -89);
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
