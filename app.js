// personagens da mesa (vida e pd maximos iniciais)
const personagens = [
  { id: 'marina', nome: 'Marina', pv: 40, pd: 86 },
  { id: 'nora', nome: 'Nora', pv: 68, pd: 58 },
  { id: 'logan', nome: 'Logan', pv: 138, pd: 66 },
  { id: 'klaus', nome: 'Klaus', pv: 30, pd: 85 },
  { id: 'stella', nome: 'Stella', pv: 116, pd: 48 },
];

const SENHA = '0413';
const BROKER = 'wss://broker.emqx.io:8084/mqtt';
const TOPICO = 'limiar-rubro-mesa-7f3k/personagem/';

// garante que todo campo existe e faz sentido (versao antiga nao tinha maximo)
function normalizar(p, d) {
  const n = (v, padrao) => (v !== '' && v != null && Number.isFinite(Number(v)) ? Math.round(Number(v)) : padrao);
  const pvMax = Math.max(1, n(d.pvMax, p.pv));
  const pdMax = Math.max(1, n(d.pdMax, p.pd));
  return {
    pv: Math.max(0, Math.min(pvMax, n(d.pv, pvMax))),
    pvMax,
    pd: Math.max(0, Math.min(pdMax, n(d.pd, pdMax))),
    pdMax,
  };
}

// estado de cada um: atual e maximo de pv e pd
// comeca cheio, ou com o que ficou salvo no navegador
const estado = {};
for (const p of personagens) {
  const salvo = JSON.parse(localStorage.getItem('lr_' + p.id) || 'null');
  estado[p.id] = normalizar(p, salvo || {});
}

let cliente = null;
let visiveis = [];
const recebidos = new Set();

// id dessa aba, pra nao aplicar de volta o que ela mesma mandou
// (o eco chega atrasado e apagava o clique seguinte)
const EU = Math.random().toString(36).slice(2);

// ---------- login ----------

const $ = (id) => document.getElementById(id);

$('form-login').addEventListener('submit', (e) => {
  e.preventDefault();
  const usuario = $('usuario').value.trim().toLowerCase();
  const senha = $('senha').value;

  const valido = usuario === 'admin' || personagens.some((p) => p.id === usuario);
  if (!valido || senha !== SENHA) {
    $('erro').textContent = 'usuario ou senha errados';
    return;
  }
  localStorage.setItem('lr_conta', usuario);
  abrir(usuario);
});

$('sair').addEventListener('click', () => {
  localStorage.removeItem('lr_conta');
  location.reload();
});

function abrir(conta) {
  $('login').classList.add('escondido');
  $('painel').classList.remove('escondido');

  if (conta === 'admin') {
    $('titulo').textContent = 'PERSONAGENS';
    visiveis = personagens;
  } else {
    const p = personagens.find((x) => x.id === conta);
    $('titulo').textContent = p.nome.toUpperCase();
    visiveis = [p];
  }

  montar();
  conectar();
}

// ---------- tela ----------

function montar() {
  $('cards').innerHTML = '';
  for (const p of visiveis) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <img src="img/${p.id}.png" alt="${p.nome}" onerror="this.onerror=null;this.src='img/vazio.svg'">
      <div class="nome">${p.nome}</div>
      ${linha(p, 'pv', 'vida')}
      ${linha(p, 'pd', 'pd')}
    `;
    $('cards').appendChild(card);
  }

  $('cards').querySelectorAll('.seta').forEach((b) => {
    b.addEventListener('click', () => mudar(b.dataset.id, b.dataset.campo, Number(b.dataset.passo)));
  });

  // digitar o valor: aplica no enter ou quando sai do campo
  $('cards').querySelectorAll('.num').forEach((inp) => {
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('change', () => digitar(inp.dataset.id, inp.dataset.chave, inp.value));
    inp.addEventListener('blur', () => desenhar(inp.dataset.id));
  });

  for (const p of visiveis) desenhar(p.id);
}

function linha(p, campo, classe) {
  return `
    <div class="linha">
      <button class="seta dupla" data-id="${p.id}" data-campo="${campo}" data-passo="-5" title="-5">&#9664;&#9664;</button>
      <button class="seta" data-id="${p.id}" data-campo="${campo}" data-passo="-1" title="-1">&#9664;</button>
      <div class="barra ${classe}" id="${p.id}-${campo}">
        <div class="preenche"></div>
        <div class="texto">
          ${campo.toUpperCase()}:
          <input class="num" type="number" inputmode="numeric" min="0" data-id="${p.id}" data-chave="${campo}">
          /
          <input class="num" type="number" inputmode="numeric" min="1" data-id="${p.id}" data-chave="${campo}Max">
        </div>
      </div>
      <button class="seta" data-id="${p.id}" data-campo="${campo}" data-passo="1" title="+1">&#9654;</button>
      <button class="seta dupla" data-id="${p.id}" data-campo="${campo}" data-passo="5" title="+5">&#9654;&#9654;</button>
    </div>`;
}

function desenhar(id) {
  for (const campo of ['pv', 'pd']) {
    const el = document.getElementById(`${id}-${campo}`);
    if (!el) continue;
    const atual = estado[id][campo];
    const max = estado[id][campo + 'Max'];
    el.querySelector('.preenche').style.width = (atual / max) * 100 + '%';

    // nao mexe no campo que a pessoa ta digitando
    el.querySelectorAll('.num').forEach((inp) => {
      if (document.activeElement === inp) return;
      inp.value = estado[id][inp.dataset.chave];
      inp.style.width = String(inp.value).length + 1 + 'ch';
    });
  }
}

function mudar(id, campo, passo) {
  const novo = Math.max(0, Math.min(estado[id][campo + 'Max'], estado[id][campo] + passo));
  if (novo === estado[id][campo]) return;
  estado[id][campo] = novo;
  salvarEnviar(id);
}

function digitar(id, chave, valor) {
  if (valor.trim() === '' || !Number.isFinite(Number(valor))) return desenhar(id);
  const p = personagens.find((x) => x.id === id);
  estado[id] = normalizar(p, { ...estado[id], [chave]: valor });
  salvarEnviar(id);
}

function salvarEnviar(id) {
  localStorage.setItem('lr_' + id, JSON.stringify(estado[id]));
  desenhar(id);
  enviar(id);
}

// ---------- tempo real ----------

function conectar() {
  cliente = mqtt.connect(BROKER, { reconnectPeriod: 2000 });

  cliente.on('connect', () => {
    $('status').textContent = 'conectado';
    cliente.subscribe(TOPICO + '+', { qos: 1 });

    // se o servidor perdeu algum personagem, manda o que esse navegador tem
    setTimeout(() => {
      for (const p of visiveis) {
        if (!recebidos.has(p.id)) enviar(p.id);
      }
    }, 3000);
  });

  cliente.on('message', (topico, msg) => {
    const id = topico.split('/').pop();
    if (!estado[id]) return;
    try {
      const p = personagens.find((x) => x.id === id);
      const dados = JSON.parse(msg.toString());
      recebidos.add(id);
      if (dados.de === EU) return;
      estado[id] = normalizar(p, dados);
      localStorage.setItem('lr_' + id, JSON.stringify(estado[id]));
      desenhar(id);
    } catch (e) {
      // mensagem quebrada, ignora
    }
  });

  cliente.on('offline', () => { $('status').textContent = 'sem conexao, tentando de novo...'; });
}

function enviar(id) {
  if (!cliente || !cliente.connected) return;
  cliente.publish(TOPICO + id, JSON.stringify({ ...estado[id], de: EU }), { retain: true, qos: 1 });
}

// ---------- se ja tava logado ----------

const conta = localStorage.getItem('lr_conta');
if (conta) abrir(conta);
