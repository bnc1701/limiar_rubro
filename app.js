// personagens da mesa (vida e pd maximos)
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

// estado atual de cada um (comeca cheio, ou com o que ficou salvo no navegador)
const estado = {};
for (const p of personagens) {
  const salvo = JSON.parse(localStorage.getItem('lr_' + p.id) || 'null');
  estado[p.id] = salvo || { pv: p.pv, pd: p.pd };
}

let cliente = null;
let visiveis = [];
const recebidos = new Set();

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

  for (const p of visiveis) desenhar(p.id);
}

function linha(p, campo, classe) {
  return `
    <div class="linha">
      <button class="seta" data-id="${p.id}" data-campo="${campo}" data-passo="-1">&#9664;</button>
      <div class="barra ${classe}" id="${p.id}-${campo}">
        <div class="preenche"></div>
        <div class="texto"></div>
      </div>
      <button class="seta" data-id="${p.id}" data-campo="${campo}" data-passo="1">&#9654;</button>
    </div>`;
}

function desenhar(id) {
  const p = personagens.find((x) => x.id === id);
  for (const campo of ['pv', 'pd']) {
    const el = document.getElementById(`${id}-${campo}`);
    if (!el) continue;
    const atual = estado[id][campo];
    const max = p[campo];
    el.querySelector('.preenche').style.width = (atual / max) * 100 + '%';
    el.querySelector('.texto').textContent = `${campo.toUpperCase()}: ${atual}/${max}`;
  }
}

function mudar(id, campo, passo) {
  const p = personagens.find((x) => x.id === id);
  const novo = Math.max(0, Math.min(p[campo], estado[id][campo] + passo));
  if (novo === estado[id][campo]) return;
  estado[id][campo] = novo;
  guardar(id);
  desenhar(id);
  enviar(id);
}

function guardar(id) {
  localStorage.setItem('lr_' + id, JSON.stringify(estado[id]));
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
      const dados = JSON.parse(msg.toString());
      recebidos.add(id);
      estado[id] = { pv: Number(dados.pv), pd: Number(dados.pd) };
      guardar(id);
      desenhar(id);
    } catch (e) {
      // mensagem quebrada, ignora
    }
  });

  cliente.on('offline', () => { $('status').textContent = 'sem conexao, tentando de novo...'; });
}

function enviar(id) {
  if (!cliente || !cliente.connected) return;
  cliente.publish(TOPICO + id, JSON.stringify(estado[id]), { retain: true, qos: 1 });
}

// ---------- se ja tava logado ----------

const conta = localStorage.getItem('lr_conta');
if (conta) abrir(conta);
