/*
 * Telas do RDK Apontamento (versão web), equivalentes às do aplicativo Android:
 * configuração do dispositivo, login, Ordem de Compra, Lavação do Flake, Extrusão,
 * Produção de Vaso e área administrativa.
 */
(function () {
  'use strict';

  const { F, LINHAS, QUALIDADE, CONFIG, AGUARDANDO, LAVADA, Sessao, Config, Operadores, Consultas, Gravar, Apagar } = Rdk;
  const app = document.getElementById('app');

  // ================================================================== utilidades de DOM

  /** h('div', {class: 'x', onclick: fn}, filhos...) — textos entram sempre como texto, nunca como HTML. */
  function h(tag, props, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos.flat()) {
      if (f === null || f === undefined || f === false) continue;
      el.append(f instanceof Node ? f : document.createTextNode(String(f)));
    }
    return el;
  }

  const SVG_BALDE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M3,5h18v2.2h-18z M5,8.4h14l-1.6,11.8c-0.1,0.7 -0.7,1.3 -1.5,1.3h-7.8c-0.8,0 -1.4,-0.6 -1.5,-1.3z M9,2.5h6v1.8h-6z"/></svg>';
  function iconeBalde(classe) {
    const el = h('div', { class: classe });
    el.innerHTML = SVG_BALDE; // SVG fixo do próprio app
    return el;
  }

  // ================================================================== diálogo e aviso

  const camada = document.getElementById('camada-dialogo');

  /** botoes: [{texto, acao}] — a acao pode devolver false para manter o diálogo aberto. */
  function dialogo({ titulo, mensagem, conteudo, botoes }) {
    // Fecha só o próprio diálogo: uma ação pode abrir outro (ex.: concluir → resultado da qualidade).
    const fechar = () => { fundo.remove(); document.removeEventListener('keydown', tecla); };
    const tecla = (e) => { if (e.key === 'Escape') fechar(); };
    const caixa = h('div', { class: 'dialogo', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo || 'Aviso' },
      titulo ? h('h2', { text: titulo }) : null,
      mensagem ? h('p', { class: 'dialogo-msg', text: mensagem }) : null,
      conteudo ? h('div', { class: 'dialogo-conteudo' }, conteudo) : null,
      h('div', { class: 'dialogo-botoes' }, (botoes || [{ texto: 'OK' }]).map((b) =>
        h('button', {
          type: 'button', text: b.texto,
          onclick: async () => { if (b.acao && (await b.acao()) === false) return; fechar(); },
        }))));
    const fundo = h('div', { class: 'fundo-dialogo', onclick: (e) => { if (e.target === e.currentTarget) fechar(); } }, caixa);
    camada.append(fundo);
    document.addEventListener('keydown', tecla);
    const foco = caixa.querySelector('input, textarea') || caixa.querySelector('.dialogo-botoes button:last-child');
    if (foco) setTimeout(() => foco.focus(), 50);
    return fechar;
  }

  function confirmar(titulo, mensagem, botao, acao) {
    dialogo({ titulo, mensagem, botoes: [{ texto: 'Voltar' }, { texto: botao, acao }] });
  }

  let tempoAviso = null;
  function aviso(mensagem, erro = false) {
    const s = document.getElementById('snackbar');
    s.textContent = mensagem;
    s.className = erro ? 'erro' : '';
    s.hidden = false;
    clearTimeout(tempoAviso);
    tempoAviso = setTimeout(() => { s.hidden = true; }, 4000);
  }
  const erro = (m) => aviso(m, true);

  // ================================================================== navegação

  let telaAtual = null;
  let diaAtual = F.dia();
  const relogios = new Set();

  function mostrar(tela) {
    camada.replaceChildren();
    telaAtual = tela;
    app.replaceChildren(...tela.elementos);
    tela.atualizar?.();
  }

  /** Abre a tela certa: configuração do dispositivo, login ou o formulário da linha. */
  function iniciar() {
    const linha = Sessao.linha();
    if (!linha) return mostrar(telaConfigurar());
    if (!Sessao.operador()) return mostrar(telaLogin());
    return mostrar(TELAS_LINHA[linha]());
  }

  Rdk.ouvir(() => telaAtual?.atualizar?.());
  setInterval(() => {
    relogios.forEach((f) => f());
    const hoje = F.dia();
    if (hoje !== diaAtual) { diaAtual = hoje; telaAtual?.atualizar?.(); } // totais voltam a zero à meia-noite
  }, 15000);

  // ================================================================== componentes

  function cabecalho({ subtitulo, operador = null, acessoAdmin = true }) {
    const logo = iconeBalde('logo');
    logo.setAttribute('role', 'img');
    logo.setAttribute('aria-label', 'RDK');
    if (acessoAdmin) {
      // Acesso discreto à área administrativa: toque longo no logo, protegido por PIN.
      let t = null;
      const cancelar = () => clearTimeout(t);
      logo.addEventListener('pointerdown', () => { t = setTimeout(pedirAcessoAdmin, 700); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => logo.addEventListener(ev, cancelar));
      logo.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    const turno = h('span', { class: 'pilula turno' }, h('span', { class: 'ponto' }), h('span'));
    const relogio = h('span', { class: 'pilula' });
    const cab = h('header', { class: 'cab' },
      logo,
      h('div', { class: 'cab-textos' },
        h('div', { class: 'cab-titulo', text: 'RDK · Apontamento' }),
        h('div', { class: 'cab-sub', text: subtitulo })),
      turno, relogio,
      operador ? h('button', {
        type: 'button', class: 'avatar', text: F.iniciais(operador),
        'aria-label': 'Trocar operador', title: 'Trocar operador', onclick: () => trocarOperador(operador),
      }) : null);
    let montado = false;
    const atualizar = () => {
      // Quando a tela deste cabeçalho sai, ele para de atualizar.
      if (cab.isConnected) montado = true;
      else if (montado) { relogios.delete(atualizar); return; }
      turno.lastChild.textContent = F.turno();
      relogio.textContent = F.hora();
    };
    atualizar();
    relogios.add(atualizar);
    return cab;
  }

  function trocarOperador(operador) {
    dialogo({
      titulo: 'Trocar operador',
      mensagem: `${operador} vai sair. O próximo funcionário poderá fazer o login.`,
      botoes: [{ texto: 'Cancelar' }, { texto: 'Trocar', acao: () => { Sessao.sair(); iniciar(); } }],
    });
  }

  function rotulos(rotulo, dica) {
    return h('div', { class: 'rotulos' }, h('span', { class: 'rotulo', text: rotulo }),
      dica ? h('span', { class: 'rotulo dica', text: dica }) : null);
  }

  /** Campo numérico com botões de incremento (− valor +). O valor também pode ser digitado. */
  function stepper({ rotulo, dica, unidade, decimal = true, passo = 1, id }) {
    let ehDecimal = decimal;
    const input = h('input', {
      class: 'stepper-valor', id, type: 'text', inputmode: decimal ? 'decimal' : 'numeric',
      autocomplete: 'off', maxlength: '9', value: '0', 'aria-label': rotulo || 'Quantidade',
      onfocus: (e) => e.target.select(),
    });
    const ler = () => Math.max(0, F.lerNumero(input.value) || 0);
    const escrever = (v) => { input.value = ehDecimal ? F.numeroEditavel(v) : String(Math.trunc(v)); };
    const caixa = h('div', { class: 'stepper' },
      h('div', { class: 'stepper-caixa' },
        h('button', { type: 'button', class: 'stepper-btn', 'aria-label': 'Diminuir', text: '−', onclick: () => escrever(Math.max(0, ler() - passo)) }),
        input,
        h('button', { type: 'button', class: 'stepper-btn', 'aria-label': 'Aumentar', text: '+', onclick: () => escrever(ler() + passo) })),
      unidade ? h('span', { class: 'stepper-unidade', text: unidade }) : null);
    const el = h('div', {}, rotulo ? rotulos(rotulo, dica) : null, caixa);
    return {
      el, caixa,
      get valor() { return ler(); },
      set valor(v) { escrever(v); },
      set decimal(b) { ehDecimal = b; input.inputMode = b ? 'decimal' : 'numeric'; escrever(ler()); },
    };
  }

  const valorData = (ms) => F.dia(ms);
  const valorHora = (ms) => F.hora(ms);
  function millisDe(data, hora) {
    if (!data || !hora) return null;
    const [a, m, d] = data.split('-').map(Number);
    const [hh, mm] = hora.split(':').map(Number);
    return new Date(a, m - 1, d, hh, mm, 0, 0).getTime();
  }

  /** "Data e hora da operação": início preenchido sozinho (ajustável); término informado ao concluir. */
  function dataHora(prefixo) {
    const iData = h('input', { class: 'campo', type: 'date', id: prefixo + '-inicio-data', 'aria-label': 'Data de início' });
    const iHora = h('input', { class: 'campo', type: 'time', id: prefixo + '-inicio-hora', 'aria-label': 'Hora de início' });
    const tData = h('input', { class: 'campo', type: 'date', id: prefixo + '-termino-data', 'aria-label': 'Data de término' });
    const tHora = h('input', { class: 'campo', type: 'time', id: prefixo + '-termino-hora', 'aria-label': 'Hora de término' });
    const reiniciar = () => {
      const agora = Date.now();
      iData.value = valorData(agora); iHora.value = valorHora(agora);
      tData.value = valorData(agora); tHora.value = '';
    };
    reiniciar();
    const caixa = (titulo, a, b) => h('div', { class: 'dh-caixa' }, h('span', { class: 'rotulo', text: titulo }), h('div', { class: 'dh-campos' }, a, b));
    return {
      el: h('div', {}, rotulos('Data e hora da operação', 'Início e término'),
        h('div', { class: 'dh' }, caixa('Início', iData, iHora), caixa('Término', tData, tHora))),
      reiniciar,
      get inicioMillis() { return millisDe(iData.value, iHora.value); },
      get terminoMillis() { return millisDe(tData.value, tHora.value); },
      validar() {
        const ini = millisDe(iData.value, iHora.value);
        if (ini === null) return 'Informe a data e a hora de início da operação.';
        const fim = millisDe(tData.value, tHora.value);
        if (fim === null) return 'Informe a hora de término da operação.';
        if (fim <= ini) return 'O término precisa ser depois do início.';
        return null;
      },
    };
  }

  /** Seleção única; a primeira opção é a padrão. */
  function chips(opcoes, aoMudar, { laranja = [] } = {}) {
    let indice = 0;
    const botoes = opcoes.map((texto, i) => h('button', {
      type: 'button', class: 'chip' + (laranja.includes(i) ? ' laranja' : ''), text: texto,
      'aria-pressed': i === 0 ? 'true' : 'false',
      onclick: () => { selecionar(i); aoMudar?.(i); },
    }));
    function selecionar(i) {
      indice = i;
      botoes.forEach((b, j) => b.setAttribute('aria-pressed', j === i ? 'true' : 'false'));
    }
    return {
      el: h('div', { class: 'chips', role: 'group' }, botoes),
      get indice() { return indice; },
      get texto() { return opcoes[indice]; },
      selecionar,
    };
  }

  /** "Adicionar observação (opcional)": campo livre de até 140 caracteres. */
  function observacao(id) {
    const contador = h('div', { class: 'obs-contador', text: '0/140' });
    const texto = h('textarea', {
      id, maxlength: '140', rows: '3', placeholder: 'Observação (opcional)', 'aria-label': 'Observação',
      oninput: () => { contador.textContent = `${texto.value.length}/140`; },
    });
    const area = h('div', { hidden: true }, texto, contador);
    const botao = h('button', {
      type: 'button', class: 'obs-botao', text: '✎   Adicionar observação (opcional)',
      onclick: () => { botao.hidden = true; area.hidden = false; texto.focus(); },
    });
    return {
      el: h('div', { class: 'obs' }, botao, area),
      get texto() { return texto.value.trim() || null; },
      limpar() { texto.value = ''; contador.textContent = '0/140'; area.hidden = true; botao.hidden = false; },
    };
  }

  function quadroTotal(titulo, sub) {
    const valor = h('div', { class: 'total-valor', text: '0 kg' });
    return {
      el: h('div', { class: 'total' },
        h('div', { class: 'total-textos' }, h('div', { class: 'total-titulo', text: titulo }), h('div', { class: 'total-sub', text: sub })),
        valor),
      set kg(v) { valor.textContent = F.kg(v); },
    };
  }

  /** itens: [{titulo, detalhe, selo: {texto, classe}, aoTocar}] */
  function listaLancamentos(itens, vazio = 'Nenhum lançamento ainda — registre o primeiro acima.') {
    if (!itens.length) return [h('div', { class: 'ultimos-vazio', text: vazio })];
    return itens.map((it) => h(it.aoTocar ? 'button' : 'div', { class: 'item', type: it.aoTocar ? 'button' : null, onclick: it.aoTocar },
      h('div', { class: 'item-textos' }, h('div', { class: 'item-titulo', text: it.titulo }), h('div', { class: 'item-detalhe', text: it.detalhe })),
      it.selo ? h('span', { class: 'selo ' + it.selo.classe, text: it.selo.texto }) : null));
  }

  function ultimos() {
    const lista = h('div');
    return {
      el: h('div', { class: 'ultimos' }, rotulos('Últimos lançamentos', 'Ao vivo'), lista),
      mostrar(itens) { lista.replaceChildren(...listaLancamentos(itens)); },
    };
  }

  function seloQualidade(qualidade, aguardando) {
    if (aguardando) return { texto: 'Aguardando lavação', classe: 'aguardando' };
    if (!qualidade) return { texto: 'Sem qualidade', classe: 'sem' };
    const classes = { OTIMO: 'otimo', BOM: 'bom', RUIM: 'ruim', MUITO_RUIM: 'muito-ruim' };
    return { texto: QUALIDADE[qualidade].rotulo, classe: classes[qualidade] };
  }

  function detalheComum(operador, hora, obs) {
    let s = `${F.primeiroNome(operador)} · ${hora}`;
    if (obs) s += ` · “${obs}”`;
    return s;
  }

  /** Estrutura comum das quatro linhas: cabeçalho, formulário rolável e Cancelar/Registrar. */
  function estruturaLinha(linha, conteudo, registrar, limpar) {
    const operador = Sessao.operador();
    const botaoRegistrar = h('button', { type: 'button', class: 'btn btn-primario', text: 'Registrar lançamento' });
    botaoRegistrar.addEventListener('click', () => {
      // Evita lançamento duplicado com toque duplo.
      botaoRegistrar.disabled = true;
      try { registrar(); } finally { setTimeout(() => { botaoRegistrar.disabled = false; }, 400); }
    });
    const acoes = h('div', { class: 'acoes' },
      h('button', {
        type: 'button', class: 'btn', text: 'Cancelar',
        onclick: () => dialogo({
          mensagem: 'Limpar os campos preenchidos? Nada será gravado.',
          botoes: [{ texto: 'Voltar' }, { texto: 'Limpar', acao: limpar }],
        }),
      }),
      botaoRegistrar);
    return {
      cab: cabecalho({ subtitulo: LINHAS[linha].subtitulo, operador }),
      rolagem: h('main', { class: 'rolagem' }, h('div', { class: 'conteudo' }, conteudo)),
      acoes,
      operador,
    };
  }

  function lerTempoParada(grupo, campo) {
    return grupo.indice === 0 ? null : F.lerInteiro(campo.value);
  }

  function blocoParada(prefixo, opcoes, comTempo = true) {
    const tempo = h('input', {
      class: 'campo', id: prefixo + '-tempo-parada', type: 'text', inputmode: 'numeric', maxlength: '4',
      placeholder: '0', disabled: true, 'aria-label': 'Tempo de parada, em minutos',
    });
    const grupo = chips(opcoes, (i) => {
      tempo.disabled = i === 0;
      if (i === 0) tempo.value = '';
    });
    return {
      grupo, tempo,
      el: h('div', {}, rotulos('Parada nesse período?', 'Opcional'), grupo.el,
        comTempo ? h('div', { class: 'linha-tempo' }, h('label', { for: tempo.id, text: 'Tempo de parada, em minutos' }), tempo) : null),
      limpar() { grupo.selecionar(0); tempo.value = ''; tempo.disabled = true; },
    };
  }

  // ================================================================== configuração e login

  function telaConfigurar() {
    const atual = Sessao.linha();
    const opcoes = Object.entries(LINHAS).map(([chave, l]) => h('button', {
      type: 'button', class: 'selecionavel linha-opcao', 'aria-pressed': chave === atual ? 'true' : 'false',
      onclick: () => { Sessao.definirLinha(chave); iniciar(); },
    }, h('strong', { text: l.nome }), h('span', { text: l.subtitulo })));
    return {
      elementos: [h('main', { class: 'rolagem' }, h('div', { class: 'conteudo' },
        iconeBalde('logo logo-grande'),
        h('h1', { class: 'titulo-tela', style: { marginTop: '16px' }, text: 'Configurar este dispositivo' }),
        h('p', { class: 'ajuda', style: { fontSize: '14px' },
          text: 'Escolha a linha de apontamento deste tablet ou celular. A escolha fica gravada e o aplicativo passa a abrir direto na tela dessa linha. Para mudar depois, use a área administrativa (botão na tela de login ou toque longo no logo verde).' }),
        h('div', { style: { marginTop: '8px' } }, opcoes)))],
    };
  }

  function telaLogin() {
    const linha = Sessao.linha();
    const grade = h('div', { class: 'grade grade-login', style: { marginTop: '12px' } });
    const vazio = h('p', { class: 'ajuda', hidden: true, text: 'Nenhum funcionário ativo. Peça ao administrador para cadastrar os funcionários.' });
    return {
      elementos: [
        cabecalho({ subtitulo: LINHAS[linha].subtitulo }),
        h('main', { class: 'rolagem' }, h('div', { class: 'conteudo' },
          h('h1', { class: 'titulo-tela', text: 'Quem vai fazer o apontamento?' }),
          h('p', { class: 'ajuda', style: { fontSize: '14px' },
            text: 'Toque no seu nome para entrar. Ao final do turno, toque no ícone com as suas iniciais, no canto superior direito, para o próximo funcionário fazer o login.' }),
          grade, vazio)),
        h('button', { type: 'button', class: 'link-admin', text: 'Área administrativa', onclick: pedirAcessoAdmin }),
      ],
      atualizar() {
        const ops = Operadores.ativos();
        vazio.hidden = ops.length > 0;
        grade.replaceChildren(...ops.map((op) => h('button', {
          type: 'button', class: 'operador', onclick: () => { Sessao.entrar(op.nome); iniciar(); },
        }, h('span', { class: 'avatar', text: F.iniciais(op.nome) }), h('span', { class: 'operador-nome', text: op.nome }))));
      },
    };
  }

  // ================================================================== 1. Ordem de Compra

  function telaCompra() {
    const fornecedor = h('input', {
      class: 'campo campo-grande', id: 'fornecedor', type: 'text', placeholder: 'Nome do fornecedor',
      list: 'lista-fornecedores', autocomplete: 'off', autocapitalize: 'words', maxlength: '120',
      'aria-label': 'Fornecedor', oninput: () => mostrarAnteriores(),
    });
    const sugestoes = h('datalist', { id: 'lista-fornecedores' });
    const anterioresLista = h('div');
    const anteriores = h('div', { class: 'caixa-anteriores', hidden: true },
      h('h3', { text: 'Compras anteriores deste fornecedor' }), anterioresLista);
    const quantidade = stepper({ rotulo: 'Quantidade de material bruto', dica: 'Neste lançamento', unidade: 'kg', id: 'quantidade' });
    const dataCompra = h('input', { class: 'campo', id: 'data-compra', type: 'date', style: { width: '200px' }, 'aria-label': 'Data da compra' });
    dataCompra.value = F.dia();
    const valor = h('input', { id: 'valor', type: 'text', inputmode: 'decimal', placeholder: '0,00', maxlength: '14', 'aria-label': 'Valor da compra' });
    const obs = observacao('obs-compra');
    const total = quadroTotal('Comprado hoje (todos os fornecedores)', 'Soma das compras de hoje, não só do fornecedor escolhido');
    const ult = ultimos();

    function mostrarAnteriores() {
      const busca = F.normalizarNome(fornecedor.value);
      const compras = busca ? Consultas.anterioresDoFornecedor(busca) : [];
      anteriores.hidden = !compras.length;
      anterioresLista.replaceChildren(...listaLancamentos(compras.map((oc) => ({
        titulo: `${F.diaParaBr(oc.dataCompra)} · ${F.kg(oc.quantidadeBrutaKg)}`,
        detalhe: oc.situacao === LAVADA && oc.rejeitoPct !== null && oc.peadPct !== null
          ? `Rejeito ${F.pct(oc.rejeitoPct)} · PEAD ${F.pct(oc.peadPct)}` : 'Rejeito e PEAD após a lavação',
        selo: seloQualidade(oc.qualidade, oc.situacao === AGUARDANDO),
      }))));
    }

    function limpar() {
      fornecedor.value = '';
      quantidade.valor = 0;
      dataCompra.value = F.dia();
      valor.value = '';
      obs.limpar();
      mostrarAnteriores();
    }

    function registrar() {
      const nome = F.limparNome(fornecedor.value);
      if (!nome) return erro('Informe o fornecedor.');
      const valorCompra = F.lerNumero(valor.value);
      if (valor.value.trim() && valorCompra === null) return erro('Valor da compra inválido.');
      if (!dataCompra.value) return erro('Informe a data da compra.');
      const gravar = () => {
        const agora = Date.now();
        const oc = Gravar.compra({
          operador: s.operador, fornecedor: nome, fornecedorBusca: F.normalizarNome(nome),
          quantidadeBrutaKg: quantidade.valor, dataCompra: dataCompra.value, valor: valorCompra,
          observacao: obs.texto, dia: F.dia(agora), hora: F.hora(agora), registradoEm: agora,
        });
        limpar();
        aviso(`Compra registrada: OC #${oc.id}. Qualidade aguardando lavação.`);
      };
      if (quantidade.valor <= 0) {
        confirmar('Compra sem quantidade',
          'Sem a quantidade de material bruto, a qualidade desta compra não poderá ser calculada. Registrar mesmo assim?',
          'Registrar', gravar);
      } else gravar();
    }

    const selo = seloQualidade(null, true);
    const s = estruturaLinha('COMPRA', [
      rotulos('Fornecedor', 'Obrigatório'), fornecedor, sugestoes, anteriores,
      quantidade.el,
      h('div', { class: 'rotulos' }, h('label', { class: 'rotulo', for: 'data-compra', text: 'Data da compra' })), dataCompra,
      h('div', { class: 'rotulos' }, h('label', { class: 'rotulo', for: 'valor', text: 'Valor da compra' })),
      h('div', { class: 'prefixo' }, h('span', { text: 'R$' }), valor),
      h('div', { class: 'divisor' }),
      h('div', { class: 'qualidade-titulo', text: 'QUALIDADE' }),
      h('span', { class: 'selo ' + selo.classe, text: selo.texto }),
      h('p', { class: 'ajuda', text: 'Não é digitada nesta tela. Fica como "Aguardando lavação" e é preenchida sozinha (Ótimo, Bom, Ruim ou Muito ruim) quando a lavação desta compra for concluída.' }),
      obs.el, total.el, ult.el,
    ], registrar, limpar);

    return {
      elementos: [s.cab, s.rolagem, s.acoes],
      atualizar() {
        sugestoes.replaceChildren(...Consultas.nomesFornecedores().map((n) => h('option', { value: n })));
        mostrarAnteriores();
        total.kg = Consultas.totalCompradoDia(F.dia());
        ult.mostrar(Consultas.compras(5).map((oc) => ({
          titulo: `OC #${oc.id} · ${oc.fornecedor} · ${F.kg(oc.quantidadeBrutaKg)}`,
          detalhe: `Compra ${F.diaParaBr(oc.dataCompra)}${oc.valor !== null && oc.valor !== undefined ? ' · ' + F.moeda(oc.valor) : ''} · ${detalheComum(oc.operador, oc.hora, oc.observacao)}`,
          selo: seloQualidade(oc.qualidade, oc.situacao === AGUARDANDO),
        })));
      },
    };
  }

  // ================================================================== 2. Lavação do Flake

  function telaLavacao() {
    let ordens = [];
    let selecionada = null;
    const vazio = h('p', { class: 'ultimos-vazio', style: { margin: 0 }, text: 'Nenhuma ordem de compra aguardando lavação. Registre a compra na tela de Ordem de Compra.' });
    const grade = h('div', { class: 'grade grade-ordens' });
    const dh = dataHora('lav');
    const pead = stepper({ rotulo: 'Kg de flake produzido para extrusão (PEAD)', dica: 'Neste lançamento', unidade: 'kg', id: 'pead' });
    const pp = stepper({ rotulo: 'Quantidade de PP produzido', dica: 'Neste lançamento', unidade: 'kg', id: 'pp' });
    const residuo = stepper({ rotulo: 'Quantidade de resíduo produzido (descarte)', dica: 'Neste lançamento', unidade: 'kg', id: 'residuo' });
    const pet = stepper({ rotulo: 'Quantidade de PET colorido', dica: 'Neste lançamento', unidade: 'kg', id: 'pet' });
    const parada = blocoParada('lav', CONFIG.motivosParada);
    const obs = observacao('obs-lav');
    const tempoLavar = h('input', { class: 'campo', id: 'tempo-lavar', type: 'text', inputmode: 'numeric', maxlength: '5', placeholder: '0', style: { width: '140px' }, 'aria-label': 'Tempo para separar e lavar, em minutos' });
    const funcionarios = stepper({ rotulo: 'Número de funcionários no processo', dica: 'Neste turno', unidade: 'pessoas', decimal: false, id: 'funcionarios' });
    const situacao = chips(['Ainda em andamento', 'Concluída, gerar qualidade'], null, { laranja: [0] });
    const total = quadroTotal('Flake lavado hoje (todas as ordens de compra)', 'Soma do flake (PEAD) dos lançamentos de hoje nesta linha');
    const ult = ultimos();

    function mostrarOrdens() {
      ordens = Consultas.pendentesDeLavacao();
      if (!ordens.some((o) => o.id === selecionada)) selecionada = null;
      vazio.hidden = ordens.length > 0;
      grade.replaceChildren(...ordens.map((oc) => h('button', {
        type: 'button', class: 'selecionavel', 'aria-pressed': oc.id === selecionada ? 'true' : 'false',
        onclick: () => { selecionada = oc.id; mostrarOrdens(); },
      }, h('div', { class: 'oc-numero', text: `OC #${oc.id}` }), h('div', { class: 'oc-fornecedor', text: oc.fornecedor }),
      h('div', { class: 'oc-detalhe', text: `${F.diaParaBr(oc.dataCompra)} · ${F.kg(oc.quantidadeBrutaKg)}` }))));
    }

    function limpar() {
      dh.reiniciar();
      [pead, pp, residuo, pet, funcionarios].forEach((x) => { x.valor = 0; });
      parada.limpar();
      tempoLavar.value = '';
      situacao.selecionar(0);
      obs.limpar();
    }

    const pontos = (p) => (p === 1 ? '1 ponto' : `${p} pontos`);

    function mostrarResultado(oc, r) {
      let msg;
      if (!r || !r.qualidade) {
        msg = 'A compra não tem quantidade de material bruto, por isso a qualidade não foi calculada.';
      } else {
        msg = `Rejeito: ${F.pct(r.rejeitoPct)} (${pontos(r.pontosRejeito)})\n` +
          `PEAD: ${F.pct(r.peadPct)} (${pontos(r.pontosPead)})\n` +
          (r.esforco !== null
            ? `Esforço: ${F.numero(r.esforco)} min por 100 kg (${pontos(r.pontosEsforco)})\n`
            : 'Esforço: sem tempo ou pessoas informados (fora da média)\n') +
          `Média: ${F.numero(r.media, 2)}`;
      }
      dialogo({
        titulo: r && r.qualidade ? `OC #${oc.id} · Qualidade: ${QUALIDADE[r.qualidade].rotulo}` : `OC #${oc.id} · Lavação concluída`,
        mensagem: msg,
      });
    }

    function registrar() {
      const oc = ordens.find((o) => o.id === selecionada);
      if (!oc) {
        return erro(ordens.length ? 'Escolha a ordem de compra que está sendo lavada.'
          : 'Não há ordem de compra aguardando lavação. Registre a compra primeiro.');
      }
      const problema = dh.validar();
      if (problema) return erro(problema);
      const concluir = situacao.indice === 1;
      const agora = Date.now();
      const tl = F.lerInteiro(tempoLavar.value);
      const nf = Math.trunc(funcionarios.valor);
      const dados = {
        operador: s.operador, ordemCompraId: oc.id, fornecedor: oc.fornecedor, lavacaoConcluida: concluir,
        flakePeadKg: pead.valor, ppKg: pp.valor, residuoKg: residuo.valor, petColoridoKg: pet.valor,
        motivoParada: parada.grupo.texto, tempoParadaMin: lerTempoParada(parada.grupo, parada.tempo),
        tempoSepararLavarMin: tl && tl > 0 ? tl : null, numeroFuncionarios: nf > 0 ? nf : null,
        inicio: dh.inicioMillis, termino: dh.terminoMillis,
        observacao: obs.texto, dia: F.dia(agora), hora: F.hora(agora), registradoEm: agora,
      };
      const gravar = () => {
        const r = Gravar.lavacao(dados, concluir);
        limpar();
        if (concluir) mostrarResultado(oc, r);
        else aviso(`Lançamento registrado para a OC #${oc.id}.`);
      };
      if (concluir) {
        confirmar('Concluir a lavação?',
          `A OC #${oc.id} (${oc.fornecedor}) sairá da lista e a qualidade será calculada com todos os lançamentos de lavação desta compra.`,
          'Concluir', gravar);
      } else gravar();
    }

    const s = estruturaLinha('LAVACAO', [
      rotulos('Ordem de compra que está sendo lavada', 'Obrigatório'), vazio, grade,
      dh.el, pead.el, pp.el, residuo.el, pet.el,
      parada.el, obs.el,
      rotulos('Tempo para separar e lavar', 'Minutos'), tempoLavar,
      funcionarios.el,
      rotulos('Situação da lavação desta compra', 'Qualidade'), situacao.el,
      h('p', { class: 'ajuda', text: 'Ao concluir, o sistema soma todos os lançamentos desta ordem de compra e grava a qualidade (Ótimo, Bom, Ruim ou Muito ruim) na própria compra.' }),
      total.el, ult.el,
    ], registrar, limpar);

    return {
      elementos: [s.cab, s.rolagem, s.acoes],
      atualizar() {
        mostrarOrdens();
        total.kg = Consultas.totalFlakeDia(F.dia());
        ult.mostrar(Consultas.lavacoes(5).map((l) => ({
          titulo: `OC #${l.ordemCompraId} · ${l.fornecedor} · PEAD ${F.kg(l.flakePeadKg)}`,
          detalhe: `PP ${F.numero(l.ppKg)} · Resíduo ${F.numero(l.residuoKg)} · PET colorido ${F.numero(l.petColoridoKg)} kg` +
            (l.tempoParadaMin !== null || l.motivoParada !== 'Sem parada'
              ? ` · Parada: ${l.motivoParada}${l.tempoParadaMin !== null ? ` (${l.tempoParadaMin} min)` : ''}` : '') +
            ` · ${detalheComum(l.operador, l.hora, l.observacao)}`,
          selo: l.lavacaoConcluida ? { texto: 'Concluída', classe: 'concluida' } : { texto: 'Em andamento', classe: 'andamento' },
        })));
      },
    };
  }

  // ================================================================== 3. Extrusão

  function telaExtrusao() {
    const dh = dataHora('ext');
    const kg = stepper({ rotulo: 'Kg de material extrusado produzido', dica: 'Neste lançamento', unidade: 'kg', id: 'kg-extrusado' });
    const parada = blocoParada('ext', CONFIG.motivosParada);
    const obs = observacao('obs-ext');
    const total = quadroTotal('Material extrusado hoje', 'Soma dos lançamentos de hoje nesta linha');
    const ult = ultimos();

    function limpar() { dh.reiniciar(); kg.valor = 0; parada.limpar(); obs.limpar(); }

    function registrar() {
      const problema = dh.validar();
      if (problema) return erro(problema);
      if (kg.valor <= 0) return erro('Informe os quilos de material extrusado.');
      const agora = Date.now();
      const e = Gravar.extrusao({
        operador: s.operador, kgExtrusado: kg.valor, motivoParada: parada.grupo.texto,
        tempoParadaMin: lerTempoParada(parada.grupo, parada.tempo),
        inicio: dh.inicioMillis, termino: dh.terminoMillis,
        observacao: obs.texto, dia: F.dia(agora), hora: F.hora(agora), registradoEm: agora,
      });
      limpar();
      aviso(`Lançamento registrado: ${F.kg(e.kgExtrusado)}.`);
    }

    const s = estruturaLinha('EXTRUSAO', [dh.el, kg.el, parada.el, obs.el, total.el, ult.el], registrar, limpar);
    return {
      elementos: [s.cab, s.rolagem, s.acoes],
      atualizar() {
        total.kg = Consultas.totalExtrusadoDia(F.dia());
        ult.mostrar(Consultas.extrusoes(5).map((e) => ({
          titulo: `${F.kg(e.kgExtrusado)} extrusados`,
          detalhe: `${F.hora(e.inicio)}–${F.hora(e.termino)}` +
            (e.motivoParada !== 'Sem parada' ? ` · Parada: ${e.motivoParada}${e.tempoParadaMin !== null ? ` (${e.tempoParadaMin} min)` : ''}` : '') +
            ` · ${detalheComum(e.operador, e.hora, e.observacao)}`,
        })));
      },
    };
  }

  // ================================================================== 4. Produção de Vaso

  function telaVaso() {
    let sopradora = 1;
    let modelo = 0;
    let pecas = true;
    const sopradoras = h('div', { class: 'sopradoras', role: 'group', 'aria-label': 'Sopradora' });
    const gradeModelos = h('div', { class: 'grade grade-modelos' });
    const dh = dataHora('vaso');
    const quantidade = stepper({ decimal: false, id: 'quantidade-vaso' });
    const bPecas = h('button', { type: 'button', text: 'peças', 'aria-pressed': 'true' });
    const bQuilos = h('button', { type: 'button', text: 'quilos', 'aria-pressed': 'false' });
    const unidade = (p) => {
      pecas = p;
      bPecas.setAttribute('aria-pressed', String(p));
      bQuilos.setAttribute('aria-pressed', String(!p));
      quantidade.decimal = !p;
    };
    bPecas.onclick = () => unidade(true);
    bQuilos.onclick = () => unidade(false);
    quantidade.caixa.append(h('div', { class: 'alternar', role: 'group', 'aria-label': 'Unidade' }, bPecas, bQuilos));
    const perdida = stepper({ rotulo: 'Quantidade perdida', dica: 'Peças, opcional', decimal: false, id: 'perdida' });
    const outroMotivo = h('input', { class: 'campo campo-grande', id: 'perda-outro', type: 'text', maxlength: '140', placeholder: 'Especifique o motivo da perda', 'aria-label': 'Outro motivo da perda' });
    const outroArea = h('div', { hidden: true, style: { marginTop: '8px' } }, outroMotivo);
    const ultimaPerda = CONFIG.motivosPerda.length - 1;
    const perda = chips(CONFIG.motivosPerda, (i) => {
      outroArea.hidden = i !== ultimaPerda;
      if (i !== ultimaPerda) outroMotivo.value = '';
    });
    const parada = blocoParada('vaso', CONFIG.motivosParadaVaso, false);
    const obs = observacao('obs-vaso');
    const metaRotulo = h('span', { class: 'rotulo' });
    const metaValor = h('span', { class: 'rotulo dica' });
    const metaBarra = h('div', { style: { width: '0%' } });
    const ult = ultimos();

    function desenharSopradoras() {
      sopradoras.replaceChildren(...Array.from({ length: CONFIG.quantidadeSopradoras }, (_, i) => i + 1).map((n) => h('button', {
        type: 'button', class: 'sopradora', 'aria-pressed': n === sopradora ? 'true' : 'false',
        onclick: () => { sopradora = n; desenharSopradoras(); atualizarMeta(); },
      }, h('span', { class: 'num', text: n }), `Sopradora ${n}`)));
    }

    function desenharModelos() {
      gradeModelos.replaceChildren(...CONFIG.modelosVaso.map((nome, i) => h('button', {
        type: 'button', class: 'selecionavel modelo', 'aria-pressed': i === modelo ? 'true' : 'false', text: nome,
        onclick: () => { modelo = i; desenharModelos(); },
      })));
    }

    function atualizarMeta() {
      const meta = Config.metaPecas();
      const feitas = Consultas.pecasDia(F.dia(), sopradora);
      metaRotulo.textContent = `Meta do turno · Sopradora ${sopradora}`;
      metaValor.textContent = `${F.numero(feitas)} de ${meta} peças`;
      metaBarra.style.width = `${Math.min(100, (feitas / meta) * 100)}%`;
    }

    /** Mantém sopradora, modelo e unidade, que costumam se repetir no turno. */
    function limpar() {
      dh.reiniciar(); quantidade.valor = 0; perdida.valor = 0;
      perda.selecionar(0); outroMotivo.value = ''; outroArea.hidden = true;
      parada.limpar(); obs.limpar();
    }

    function registrar() {
      const problema = dh.validar();
      if (problema) return erro(problema);
      if (quantidade.valor <= 0) return erro('Informe a quantidade produzida.');
      const qPerda = Math.trunc(perdida.valor);
      if (qPerda > 0 && perda.indice === 0) return erro('Escolha o motivo da perda.');
      const ehOutro = perda.indice === ultimaPerda;
      const textoOutro = outroMotivo.value.trim();
      if (ehOutro && !textoOutro) return erro('Especifique o motivo da perda.');
      const agora = Date.now();
      const v = Gravar.vaso({
        operador: s.operador, sopradora, modelo: CONFIG.modelosVaso[modelo], quantidade: quantidade.valor,
        unidade: pecas ? 'pecas' : 'quilos', quantidadePerdida: qPerda, motivoPerda: perda.texto,
        motivoPerdaOutro: ehOutro ? textoOutro : null, motivoParada: parada.grupo.texto,
        inicio: dh.inicioMillis, termino: dh.terminoMillis,
        observacao: obs.texto, dia: F.dia(agora), hora: F.hora(agora), registradoEm: agora,
      });
      limpar();
      aviso(`Lançamento registrado na Sopradora ${v.sopradora}.`);
    }

    desenharSopradoras();
    desenharModelos();
    const s = estruturaLinha('VASO', [
      rotulos('Modelo produzido', `${CONFIG.modelosVaso.length} modelos`), gradeModelos,
      dh.el,
      rotulos('Quantidade produzida', 'Neste lançamento'), quantidade.el,
      perdida.el,
      h('div', { style: { marginTop: '8px' } }, perda.el), outroArea,
      parada.el, obs.el,
      h('div', { class: 'rotulos' }, metaRotulo, metaValor), h('div', { class: 'meta-barra' }, metaBarra),
      ult.el,
    ], registrar, limpar);

    return {
      elementos: [s.cab, h('div', { class: 'vaso' },
        h('aside', { class: 'sopradoras-area' }, h('span', { class: 'rotulo', text: 'Sopradora' }), sopradoras),
        h('div', { class: 'vaso-coluna' }, s.rolagem, s.acoes))],
      atualizar() {
        atualizarMeta();
        ult.mostrar(Consultas.vasos(5).map((v) => {
          const qtd = v.unidade === 'pecas' ? `${F.numero(v.quantidade)} peças` : F.kg(v.quantidade);
          let detalhe = '';
          if (v.quantidadePerdida > 0 || v.motivoPerda !== 'Sem perda') detalhe += `Perda ${v.quantidadePerdida}: ${v.motivoPerdaOutro || v.motivoPerda} · `;
          if (v.motivoParada !== 'Sem parada') detalhe += `Parada: ${v.motivoParada} · `;
          detalhe += detalheComum(v.operador, v.hora, v.observacao);
          return { titulo: `Sopradora ${v.sopradora} · ${v.modelo} · ${qtd}`, detalhe };
        }));
      },
    };
  }

  const TELAS_LINHA = { COMPRA: telaCompra, LAVACAO: telaLavacao, EXTRUSAO: telaExtrusao, VASO: telaVaso };

  // ================================================================== área administrativa

  function pedirAcessoAdmin() {
    const campo = h('input', { class: 'campo', type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: 'PIN', id: 'pin-admin', 'aria-label': 'PIN do administrador' });
    const entrar = async () => {
      if (await Config.verificarPin(campo.value)) { mostrar(telaAdmin()); return true; }
      erro('PIN incorreto.');
      return true;
    };
    campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); entrar(); camada.replaceChildren(); } });
    dialogo({
      titulo: 'Área administrativa',
      mensagem: Config.pinEhPadrao()
        ? `Digite o PIN do administrador.\nPIN inicial: ${CONFIG.pinPadrao} (troque-o no primeiro acesso).`
        : 'Digite o PIN do administrador.',
      conteudo: campo,
      botoes: [{ texto: 'Cancelar' }, { texto: 'Entrar', acao: entrar }],
    });
  }

  function pedirTexto(titulo, dica, inicial, aoConfirmar) {
    const campo = h('input', { class: 'campo', type: 'text', placeholder: dica, autocapitalize: 'words', value: inicial, 'aria-label': dica });
    dialogo({
      titulo, conteudo: campo,
      botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', acao: () => { const n = F.limparNome(campo.value); if (n) aoConfirmar(n); } }],
    });
  }

  const ehIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  async function exportarExcel() {
    try {
      const blob = Rdk.exportar();
      const nome = `RDK_apontamentos_${F.dia()}.xlsx`;
      const arquivo = new File([blob], nome, { type: Xlsx.MIME });
      // No iPhone/iPad, o compartilhamento permite salvar em Arquivos, mandar por WhatsApp ou e-mail.
      if (ehIos() && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        try { await navigator.share({ files: [arquivo], title: nome }); aviso('Planilha exportada.'); return; } catch (e) {
          if (e && e.name === 'AbortError') return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: nome });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      aviso('Planilha exportada.');
    } catch (e) {
      erro('Falha ao exportar: ' + e.message);
    }
  }

  function importarExcel() {
    dialogo({
      titulo: 'Importar do Excel',
      mensagem: 'Escolha um arquivo .xlsx no formato exportado por este aplicativo (web ou Android).\n\n' +
        'Registros com o mesmo Código serão atualizados com os valores da planilha; os demais serão incluídos. Nada é apagado.\n\nDica: exporte antes, para ter uma cópia.',
      botoes: [{ texto: 'Cancelar' }, {
        texto: 'Escolher arquivo', acao: () => {
          const input = h('input', { type: 'file', accept: '.xlsx,' + Xlsx.MIME, style: { display: 'none' } });
          input.addEventListener('change', async () => {
            const arq = input.files[0];
            input.remove();
            if (!arq) return;
            try {
              const r = await Rdk.importar(arq);
              dialogo({
                titulo: 'Importação concluída',
                mensagem: `Incluídos: ${r.incluidos}\nAtualizados: ${r.atualizados}\nIgnorados: ${r.ignorados}` +
                  (r.avisos.length ? '\n\n' + r.avisos.join('\n') : ''),
              });
            } catch (e) {
              dialogo({ titulo: 'Não foi possível importar', mensagem: `Verifique se o arquivo é uma planilha .xlsx.\n\nDetalhe: ${e.message}` });
            }
          });
          document.body.append(input);
          input.click();
        },
      }],
    });
  }

  function telaAdmin() {
    const linha = Sessao.linha();
    const avisoPin = h('div', { class: 'aviso-pin', text: 'O PIN do administrador ainda é o inicial (1234). Troque-o em Segurança, no fim desta tela.' });
    const listaFunc = h('div');
    const contagens = h('div', { class: 'contagens' });
    const meta = h('input', { class: 'campo', id: 'meta-pecas', type: 'text', inputmode: 'numeric', maxlength: '6', 'aria-label': 'Meta de peças por sopradora' });
    const campos = {};
    const novoCampo = (chave, i) => h('input', { class: 'campo', id: `faixa-${chave}-${i}`, type: 'text', inputmode: 'decimal', 'aria-label': `${chave} ${3 - i} pontos` });
    const faixas = h('div', { class: 'faixas' },
      h('span'), ...['3 pontos', '2 pontos', '1 ponto'].map((t) => h('span', { class: 'cab-col', text: t })),
      ...[['rejeito', 'Rejeito até (%)'], ['pead', 'PEAD a partir de (%)'], ['esforco', 'Esforço até (min por 100 kg)']].flatMap(([chave, nome]) => {
        campos[chave] = [0, 1, 2].map((i) => novoCampo(chave, i));
        return [h('span', { class: 'nome', text: nome }), ...campos[chave]];
      }));

    function mostrarFaixas(f, m) {
      Object.keys(campos).forEach((k) => campos[k].forEach((c, i) => { c.value = F.numeroEditavel(f[k][i]); }));
      meta.value = String(m);
    }
    mostrarFaixas(Config.faixas(), Config.metaPecas());

    function recalcular() {
      const n = Rdk.recalcularQualidades();
      aviso(`Qualidade recalculada em ${n} compra(s) lavada(s).`);
    }

    function salvarConfig() {
      const m = F.lerInteiro(meta.value);
      if (!m || m <= 0) return erro('Informe a meta em peças (maior que zero).');
      const lidos = {};
      for (const k of Object.keys(campos)) {
        lidos[k] = campos[k].map((c) => F.lerNumero(c.value));
        if (lidos[k].some((v) => v === null)) return erro('Preencha os nove limites das faixas de qualidade.');
      }
      const problema = Rdk.validarFaixas(lidos);
      if (problema) return erro(problema);
      const mudou = JSON.stringify(lidos) !== JSON.stringify(Config.faixas());
      Config.salvarMeta(m);
      Config.salvarFaixas(lidos);
      if (mudou) {
        dialogo({
          titulo: 'Configurações salvas',
          mensagem: 'As novas faixas valem para as próximas lavações concluídas. Recalcular também a qualidade das compras já lavadas?',
          botoes: [{ texto: 'Não' }, { texto: 'Recalcular', acao: recalcular }],
        });
      } else aviso('Configurações salvas.');
    }

    function alterarPin() {
      const novo = h('input', { class: 'campo', type: 'password', inputmode: 'numeric', placeholder: 'Novo PIN (4 a 8 números)', 'aria-label': 'Novo PIN' });
      const repete = h('input', { class: 'campo', type: 'password', inputmode: 'numeric', placeholder: 'Repita o novo PIN', 'aria-label': 'Repita o novo PIN' });
      dialogo({
        titulo: 'Alterar PIN do administrador', conteudo: [novo, repete],
        botoes: [{ texto: 'Cancelar' }, {
          texto: 'Salvar', acao: async () => {
            const pin = novo.value;
            if (!/^\d{4,8}$/.test(pin)) { erro('O PIN deve ter de 4 a 8 números.'); return false; }
            if (pin !== repete.value) { erro('Os dois PINs não conferem.'); return false; }
            await Config.alterarPin(pin);
            avisoPin.hidden = true;
            aviso('PIN alterado.');
          },
        }],
      });
    }

    const sair = () => iniciar();
    const botao = (texto, acao, cheio) => h('button', { type: 'button', class: 'btn-admin' + (cheio ? ' cheio' : ''), text: texto, onclick: acao });

    return {
      elementos: [
        cabecalho({ subtitulo: 'Área administrativa', acessoAdmin: false }),
        h('main', { class: 'rolagem' }, h('div', { class: 'conteudo', style: { paddingBottom: '24px' } },
          avisoPin,
          h('h2', { class: 'secao-titulo', text: 'Este dispositivo' }),
          h('div', { class: 'secao-caixa' },
            h('div', { text: `Linha deste aparelho: ${linha ? LINHAS[linha].nome : 'não configurada'}` }),
            h('div', { class: 'botoes' },
              botao('Abrir tela de apontamento', sair),
              botao('Alterar linha', () => mostrar(telaConfigurar())))),

          h('h2', { class: 'secao-titulo', text: 'Funcionários do login' }),
          h('div', { class: 'secao-caixa' },
            h('p', { text: 'Só os funcionários ativos aparecem na tela de login. Toque no nome para corrigir.' }),
            listaFunc,
            h('div', { class: 'botoes' }, botao('+ Adicionar funcionário', () => pedirTexto('Adicionar funcionário', 'Nome completo', '', (nome) => {
              aviso(Operadores.inserir(nome) ? `${nome} adicionado.` : `${nome} já está na lista.`);
            })))),

          h('h2', { class: 'secao-titulo', text: 'Planilha Excel' }),
          h('div', { class: 'secao-caixa' },
            h('p', { text: 'A exportação gera um arquivo .xlsx com uma aba por linha (Ordem de Compra, Lavação do Flake, Extrusão, Produção de Vaso) e uma aba de Funcionários — o mesmo formato do aplicativo Android.\n\nNa importação, cada registro é reconhecido pela coluna "Código": se já existir neste aparelho, é atualizado; se não existir, é incluído. Use para corrigir dados no Excel ou para levar as compras de um aparelho para o da Lavação.' }),
            h('div', { class: 'botoes' }, botao('Exportar para Excel', exportarExcel), botao('Importar do Excel', importarExcel))),

          h('h2', { class: 'secao-titulo', text: 'Apontamentos gravados neste aparelho' }),
          h('div', { class: 'secao-caixa' }, contagens,
            h('div', { class: 'botoes' }, botao('Ver e apagar lançamentos', () => mostrar(telaRegistros())))),

          h('h2', { class: 'secao-titulo', text: 'Meta do turno · Produção de Vaso' }),
          h('div', { class: 'secao-caixa meta-linha' }, meta, h('span', { class: 'ajuda', style: { margin: 0, fontSize: '14px' }, text: 'peças por sopradora, por dia' })),

          h('h2', { class: 'secao-titulo', text: 'Faixas de qualidade (seção 1.1)' }),
          h('div', { class: 'secao-caixa' },
            h('p', { text: 'Limites de cada medida para 3, 2 e 1 ponto. Abaixo do último limite, a medida vale 0 ponto. A média arredondada define a qualidade: 3 Ótimo, 2 Bom, 1 Ruim, 0 Muito ruim.' }),
            faixas,
            h('div', { class: 'botoes', style: { marginTop: '12px' } },
              botao('Salvar meta e faixas', salvarConfig, true),
              botao('Valores padrão', () => { mostrarFaixas(Rdk.FAIXAS_PADRAO, CONFIG.metaPecasSopradora); aviso('Valores padrão preenchidos. Toque em Salvar para aplicar.'); }),
              botao('Recalcular qualidades', recalcular))),

          h('h2', { class: 'secao-titulo', text: 'Segurança' }),
          h('div', { class: 'secao-caixa' }, botao('Alterar PIN do administrador', alterarPin)))),
        h('button', { type: 'button', class: 'btn-sair-admin', text: 'Sair da área administrativa', onclick: sair }),
      ],
      atualizar() {
        avisoPin.hidden = !Config.pinEhPadrao();
        const c = Consultas.contagens();
        contagens.replaceChildren(
          h('div', { text: `Ordem de Compra: ${c.compras}` }), h('div', { text: `Lavação do Flake: ${c.lavacoes}` }),
          h('div', { text: `Extrusão: ${c.extrusoes}` }), h('div', { text: `Produção de Vaso: ${c.vasos}` }));
        listaFunc.replaceChildren(...Operadores.todos().map((op) => {
          const ativo = h('input', { type: 'checkbox', 'aria-label': `${op.nome} ativo`, onchange: (e) => Operadores.atualizar(op, { ativo: e.target.checked }) });
          ativo.checked = op.ativo;
          return h('div', { class: 'funcionario' + (op.ativo ? '' : ' inativo') },
            h('span', { class: 'avatar', text: F.iniciais(op.nome) }),
            h('button', {
              type: 'button', class: 'funcionario-nome', text: op.nome,
              onclick: () => pedirTexto('Corrigir nome', 'Nome completo', op.nome, (novo) => {
                const outro = Operadores.porNome(novo);
                if (outro && outro.id !== op.id) erro(`${novo} já está na lista.`);
                else Operadores.atualizar(op, { nome: novo });
              }),
            }),
            h('label', { class: 'interruptor' }, ativo, h('span', { class: 'interruptor-texto', text: 'Ativo' })),
            h('button', {
              type: 'button', class: 'btn-texto-vermelho', text: 'Remover',
              onclick: () => dialogo({
                titulo: `Remover ${op.nome}?`,
                mensagem: 'O nome sai da lista de login. Os lançamentos já feitos por este funcionário continuam gravados.',
                botoes: [{ texto: 'Cancelar' }, { texto: 'Remover', acao: () => Operadores.apagar(op) }],
              }),
            }));
        }));
      },
    };
  }

  function telaRegistros() {
    const chaves = Object.keys(LINHAS);
    let linhaSel = 'COMPRA';
    const lista = h('div');
    const grupo = chips(chaves.map((k) => LINHAS[k].nome), (i) => { linhaSel = chaves[i]; tela.atualizar(); });

    const apagar = (titulo, detalhe, extra, acao) => dialogo({
      titulo: 'Apagar este lançamento?',
      mensagem: `${titulo}\n${detalhe}${extra || ''}\n\nNão é possível desfazer. Exporte para o Excel antes, se quiser guardar uma cópia.`,
      botoes: [{ texto: 'Cancelar' }, { texto: 'Apagar', acao }],
    });

    const itens = {
      COMPRA: () => Consultas.compras(200).map((o) => {
        const titulo = `OC #${o.id} · ${o.fornecedor} · ${F.kg(o.quantidadeBrutaKg)}`;
        const detalhe = `Compra ${F.diaParaBr(o.dataCompra)} · ${o.operador} · registrada ${F.diaParaBr(o.dia)} ${o.hora}`;
        return { titulo, detalhe, selo: seloQualidade(o.qualidade, o.situacao === AGUARDANDO),
          aoTocar: () => apagar(titulo, detalhe, '', () => {
            const n = Apagar.compra(o);
            if (n > 0) erro(`A OC #${o.id} tem ${n} lançamento(s) de lavação. Apague-os antes, na aba Lavação do Flake.`);
            else aviso(`OC #${o.id} apagada.`);
          }) };
      }),
      LAVACAO: () => Consultas.lavacoes(200).map((l) => {
        const titulo = `OC #${l.ordemCompraId} · ${l.fornecedor} · PEAD ${F.kg(l.flakePeadKg)}`;
        const detalhe = `PP ${F.numero(l.ppKg)} · Resíduo ${F.numero(l.residuoKg)} · PET ${F.numero(l.petColoridoKg)} kg · ` +
          `${l.lavacaoConcluida ? 'concluiu a lavação' : 'em andamento'} · ${l.operador} · ${F.diaParaBr(l.dia)} ${l.hora}`;
        return { titulo, detalhe, aoTocar: () => apagar(titulo, detalhe,
          l.lavacaoConcluida ? '\n\nEste lançamento concluiu a lavação: a compra volta a "Aguardando lavação".' : '',
          () => { Apagar.lavacao(l); aviso('Lançamento apagado.'); }) };
      }),
      EXTRUSAO: () => Consultas.extrusoes(200).map((e) => {
        const titulo = `${F.kg(e.kgExtrusado)} extrusados`;
        const detalhe = `${F.dataBr(e.inicio)} ${F.hora(e.inicio)}–${F.hora(e.termino)} · ${e.motivoParada} · ${e.operador}`;
        return { titulo, detalhe, aoTocar: () => apagar(titulo, detalhe, '', () => { Apagar.extrusao(e); aviso('Lançamento apagado.'); }) };
      }),
      VASO: () => Consultas.vasos(200).map((v) => {
        const qtd = v.unidade === 'pecas' ? `${F.numero(v.quantidade)} peças` : F.kg(v.quantidade);
        const titulo = `Sopradora ${v.sopradora} · ${v.modelo} · ${qtd}`;
        const detalhe = `Perda ${v.quantidadePerdida} (${v.motivoPerdaOutro || v.motivoPerda}) · ${v.motivoParada} · ${v.operador} · ${F.diaParaBr(v.dia)} ${v.hora}`;
        return { titulo, detalhe, aoTocar: () => apagar(titulo, detalhe, '', () => { Apagar.vaso(v); aviso('Lançamento apagado.'); }) };
      }),
    };

    const tela = {
      elementos: [
        cabecalho({ subtitulo: 'Área administrativa · lançamentos gravados', acessoAdmin: false }),
        h('div', { style: { padding: '12px var(--margem) 0' } }, grupo.el,
          h('p', { class: 'ajuda', text: 'Últimos 200 lançamentos, do mais novo para o mais antigo. Toque em um lançamento para apagá-lo.' })),
        h('main', { class: 'rolagem' }, h('div', { class: 'conteudo', style: { paddingTop: '0' } }, lista)),
        h('button', { type: 'button', class: 'btn btn-voltar', text: 'Voltar', onclick: () => mostrar(telaAdmin()) }),
      ],
      atualizar() { lista.replaceChildren(...listaLancamentos(itens[linhaSel](), 'Nenhum lançamento nesta linha.')); },
    };
    return tela;
  }

  // ================================================================== início

  Rdk.carregar().then(iniciar).catch((e) => {
    app.replaceChildren(h('p', { class: 'carregando', text: 'Não foi possível abrir os dados deste navegador: ' + e.message }));
  });
})();
