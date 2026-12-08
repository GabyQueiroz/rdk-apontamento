/*
 * Dados do RDK Apontamento (versão web) — espelha o aplicativo Android:
 * formatos, cálculo de qualidade (seção 1.1), banco local e planilha Excel.
 *
 * Os dados ficam no próprio navegador (IndexedDB, com cópia em localStorage), como no
 * Android ficam no aparelho. Cada linha tem a sua lista, preservando a separação por linha
 * e a ligação entre ordem de compra e lavação (ordemCompraId).
 */
(function () {
  'use strict';

  // ================================================================== configuração
  // Itens que a RDK ainda vai fornecer ou rever (seção 6). Mesmos valores do config.xml do Android.
  const CONFIG = {
    operadores: [
      'Ana Souza', 'Bruno Lima', 'Carla Santos', 'Daniel Alves',
      'Fernanda Silva', 'Gustavo Pereira', 'João Ribeiro', 'Mariana Costa',
    ],
    metaPecasSopradora: 320,
    quantidadeSopradoras: 7,
    motivosParada: ['Sem parada', 'Falta de material', 'Manutenção', 'Queda de energia', 'Outro motivo'],
    motivosParadaVaso: [
      'Sem parada', 'Falta de Operador', 'Falta de material', 'Troca de molde', 'Queda de energia',
      'Manutenção', 'Lubrificação', 'Falha Mecânica', 'Falha Elétrica', 'Troca de telas',
      'Falha de refrigeração/água', 'Espera para aquecimento de canhão', 'Outro motivo',
    ],
    motivosPerda: ['Sem perda', 'Rebarba/acabamento', 'Vaso trincado ou deformado', 'Cor fora do padrão', 'Outro motivo'],
    modelosVaso: [
      'Bandeja PET', 'Bandeja PS', '1 L', '3 L', '4 L', '4 L Citrus', '5 L', '8 L',
      '12 L', '15 L', '18 L', '20 L', '25 L', '30 L', '50 L',
    ],
    pinPadrao: '1234',
  };

  // Faixas padrão de qualidade (seção 1.1). Ordem: 3, 2 e 1 ponto.
  const FAIXAS_PADRAO = {
    rejeito: [10, 20, 30], // até X% de rejeito
    pead: [60, 50, 40], // a partir de X% de PEAD
    esforco: [20, 40, 60], // até X minutos de uma pessoa por 100 kg
  };

  const LINHAS = {
    COMPRA: { nome: 'Ordem de Compra', subtitulo: 'Compras e qualidade da matéria-prima' },
    LAVACAO: { nome: 'Lavação do Flake', subtitulo: 'Linha de lavação' },
    EXTRUSAO: { nome: 'Extrusão', subtitulo: 'Linha de extrusão' },
    VASO: { nome: 'Produção de Vaso', subtitulo: 'Bancada de acabamento' },
  };

  const QUALIDADE = {
    OTIMO: { rotulo: 'Ótimo', pontos: 3 },
    BOM: { rotulo: 'Bom', pontos: 2 },
    RUIM: { rotulo: 'Ruim', pontos: 1 },
    MUITO_RUIM: { rotulo: 'Muito ruim', pontos: 0 },
  };
  const qualidadeDePontos = (p) => Object.keys(QUALIDADE).find((k) => QUALIDADE[k].pontos === p);

  const AGUARDANDO = 'AGUARDANDO_LAVACAO';
  const LAVADA = 'LAVADA';

  // ================================================================== formatos

  const LOCALE = 'pt-BR';
  const dois = (n) => String(n).padStart(2, '0');

  const F = {
    dia(ms = Date.now()) {
      const d = new Date(ms);
      return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
    },
    hora(ms = Date.now()) {
      const d = new Date(ms);
      return `${dois(d.getHours())}:${dois(d.getMinutes())}`;
    },
    dataBr(ms) {
      const d = new Date(ms);
      return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`;
    },
    dataHora(ms) { return `${F.dataBr(ms)} ${F.hora(ms)}`; },
    dataHoraSeg(ms) { return `${F.dataHora(ms)}:${dois(new Date(ms).getSeconds())}`; },
    diaParaBr(dia) {
      const p = String(dia || '').split('-');
      return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : dia;
    },
    numero(v, casas = 1) {
      return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: casas }).format(v);
    },
    numeroEditavel(v) {
      return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2, useGrouping: false }).format(v);
    },
    kg(v) { return `${F.numero(v)} kg`; },
    pct(v) { return `${F.numero(v)}%`; },
    moeda(v) { return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'BRL' }).format(v); },
    /** Aceita "1250,5", "1.250,5", "1250.5" e "1.250" (milhar). Nulo se não for número. */
    lerNumero(texto) {
      if (texto === null || texto === undefined) return null;
      const t = String(texto).trim().replace(/[\s ]/g, '');
      if (!t) return null;
      let normal;
      if (t.includes(',')) normal = t.replace(/\./g, '').replace(',', '.');
      else if (/^\d{1,3}(\.\d{3})+$/.test(t)) normal = t.replace(/\./g, '');
      else normal = t;
      if (!/^-?\d*\.?\d+$/.test(normal)) return null;
      const n = Number(normal);
      return Number.isFinite(n) ? n : null;
    },
    lerInteiro(texto) {
      const n = F.lerNumero(texto);
      return n === null ? null : Math.trunc(n);
    },
    // Turnos do cabeçalho: manhã 6h-14h, tarde 14h-22h, noite 22h-6h.
    turno(ms = Date.now()) {
      const h = new Date(ms).getHours();
      if (h >= 6 && h <= 13) return 'Turno manhã';
      if (h >= 14 && h <= 21) return 'Turno tarde';
      return 'Turno noite';
    },
    limparNome(nome) { return String(nome || '').trim().replace(/\s+/g, ' '); },
    /** Busca de fornecedor: ignora maiúsculas/minúsculas e espaços repetidos. */
    normalizarNome(nome) { return F.limparNome(nome).toLocaleLowerCase(LOCALE); },
    iniciais(nome) {
      const p = F.limparNome(nome).split(' ').filter(Boolean);
      const ini = p.length >= 2 ? p[0][0] + p[p.length - 1][0] : p.length === 1 ? p[0].slice(0, 2) : '?';
      return ini.toLocaleUpperCase(LOCALE);
    },
    primeiroNome(nome) { return F.limparNome(nome).split(' ')[0] || nome; },
  };

  // ================================================================== qualidade (seção 1.1)

  const TOLERANCIA = 1e-9;

  function pontosAte(valor, limites) {
    for (let i = 0; i < limites.length; i++) if (valor <= limites[i] + TOLERANCIA) return 3 - i;
    return 0;
  }

  function pontosAPartirDe(valor, limites) {
    for (let i = 0; i < limites.length; i++) if (valor >= limites[i] - TOLERANCIA) return 3 - i;
    return 0;
  }

  /** entradas: [{peadKg, ppKg, residuoKg, petColoridoKg, minutos, pessoas}] */
  function calcularQualidade(brutoKg, entradas, faixas = FAIXAS_PADRAO) {
    const soma = (f) => entradas.reduce((s, e) => s + (e[f] || 0), 0);
    const residuo = soma('residuoKg');
    const pp = soma('ppKg');
    const pet = soma('petColoridoKg');
    const pead = soma('peadKg');
    // Só entram no esforço os lançamentos com tempo e número de pessoas informados.
    const pessoasMinuto = entradas.reduce(
      (s, e) => s + ((e.minutos || 0) > 0 && (e.pessoas || 0) > 0 ? e.minutos * e.pessoas : 0), 0);

    const base = { residuoKg: residuo, ppKg: pp, petColoridoKg: pet, peadKg: pead };
    if (!(brutoKg > 0)) {
      return { ...base, qualidade: null, rejeitoPct: null, peadPct: null, esforco: null,
        pontosRejeito: null, pontosPead: null, pontosEsforco: null, media: null };
    }
    const rejeitoPct = (residuo + pp + pet) * 100 / brutoKg;
    const peadPct = pead * 100 / brutoKg;
    const esforco = pessoasMinuto > 0 ? pessoasMinuto / (brutoKg / 100) : null;
    const pR = pontosAte(rejeitoPct, faixas.rejeito);
    const pP = pontosAPartirDe(peadPct, faixas.pead);
    const pE = esforco === null ? null : pontosAte(esforco, faixas.esforco);
    const pontos = [pR, pP, pE].filter((p) => p !== null);
    const media = pontos.reduce((s, p) => s + p, 0) / pontos.length;
    // Arredondamento comercial: 1,5 vira 2.
    const final = Math.min(3, Math.max(0, Math.floor(media + 0.5)));
    return { ...base, qualidade: qualidadeDePontos(final), rejeitoPct, peadPct, esforco,
      pontosRejeito: pR, pontosPead: pP, pontosEsforco: pE, media };
  }

  function validarFaixas(f) {
    const todas = [...f.rejeito, ...f.pead, ...f.esforco];
    const crescente = (l) => l.every((v, i) => i === 0 || v >= l[i - 1]);
    const decrescente = (l) => l.every((v, i) => i === 0 || v <= l[i - 1]);
    if (f.rejeito.length !== 3 || f.pead.length !== 3 || f.esforco.length !== 3) return 'Informe os três limites de cada medida.';
    if (todas.some((v) => v < 0)) return 'Os limites não podem ser negativos.';
    if (!crescente(f.rejeito)) return 'Rejeito: os limites devem crescer (3 pontos < 2 pontos < 1 ponto).';
    if (!decrescente(f.pead)) return 'PEAD: os limites devem diminuir (3 pontos > 2 pontos > 1 ponto).';
    if (!crescente(f.esforco)) return 'Esforço: os limites devem crescer (3 pontos < 2 pontos < 1 ponto).';
    return null;
  }

  // ================================================================== banco local

  const CHAVE = 'rdk-apontamento-estado';

  function estadoVazio() {
    return {
      versao: 1,
      config: {
        linha: null, operador: null, pinHash: null,
        metaPecas: CONFIG.metaPecasSopradora,
        faixas: JSON.parse(JSON.stringify(FAIXAS_PADRAO)),
        operadoresSemeados: false,
      },
      seq: { compra: 0, lavacao: 0, extrusao: 0, vaso: 0, operador: 0 },
      compras: [], lavacoes: [], extrusoes: [], vasos: [], operadores: [],
    };
  }

  let estado = estadoVazio();
  let idb = null;
  const ouvintes = new Set();

  function abrirIdb() {
    return new Promise((ok) => {
      try {
        const req = indexedDB.open('rdk-apontamento', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => ok(null);
      } catch (e) { ok(null); }
    });
  }

  function lerIdb() {
    return new Promise((ok) => {
      if (!idb) return ok(null);
      try {
        const req = idb.transaction('kv').objectStore('kv').get(CHAVE);
        req.onsuccess = () => ok(req.result || null);
        req.onerror = () => ok(null);
      } catch (e) { ok(null); }
    });
  }

  async function carregar() {
    idb = await abrirIdb();
    let salvo = await lerIdb();
    if (!salvo) {
      try { salvo = JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (e) { salvo = null; }
    }
    if (salvo && salvo.versao === 1) {
      const vazio = estadoVazio();
      estado = { ...vazio, ...salvo, config: { ...vazio.config, ...salvo.config }, seq: { ...vazio.seq, ...salvo.seq } };
    }
    // Pede ao navegador para não apagar os dados por falta de espaço (Safari/Chrome).
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* opcional */ }
    if (!estado.config.operadoresSemeados) {
      if (!estado.operadores.length) CONFIG.operadores.forEach((nome) => inserirOperador(nome, false));
      estado.config.operadoresSemeados = true;
      salvar();
    }
  }

  function salvar() {
    const copia = JSON.parse(JSON.stringify(estado));
    try { localStorage.setItem(CHAVE, JSON.stringify(copia)); } catch (e) { /* cota ou modo privado */ }
    if (idb) {
      try { idb.transaction('kv', 'readwrite').objectStore('kv').put(copia, CHAVE); } catch (e) { /* segue com localStorage */ }
    }
    ouvintes.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  }

  const ouvir = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };

  function novoCodigo() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  // ---- sessão e configurações

  const Sessao = {
    linha: () => estado.config.linha,
    definirLinha(linha) { estado.config.linha = linha; estado.config.operador = null; salvar(); },
    operador: () => estado.config.operador,
    entrar(nome) { estado.config.operador = nome; salvar(); },
    sair() { estado.config.operador = null; salvar(); },
  };

  async function hash(pin) {
    const texto = 'rdk-apontamento:' + pin;
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0;
    for (const ch of texto) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return 'x' + h;
  }

  const Config = {
    faixas: () => estado.config.faixas,
    salvarFaixas(f) { estado.config.faixas = f; salvar(); },
    metaPecas: () => estado.config.metaPecas,
    salvarMeta(m) { estado.config.metaPecas = m; salvar(); },
    pinEhPadrao: () => !estado.config.pinHash,
    async verificarPin(pin) {
      if (!estado.config.pinHash) return pin === CONFIG.pinPadrao;
      return estado.config.pinHash === await hash(pin);
    },
    async alterarPin(pin) { estado.config.pinHash = await hash(pin); salvar(); },
  };

  // ---- operadores

  function inserirOperador(nome, gravar = true) {
    if (estado.operadores.some((o) => o.nome.toLowerCase() === nome.toLowerCase())) return null;
    const op = { id: ++estado.seq.operador, nome, ativo: true };
    estado.operadores.push(op);
    if (gravar) salvar();
    return op;
  }

  const ordenarNome = (a, b) => a.nome.localeCompare(b.nome, LOCALE, { sensitivity: 'base' });

  const Operadores = {
    todos: () => [...estado.operadores].sort(ordenarNome),
    ativos: () => estado.operadores.filter((o) => o.ativo).sort(ordenarNome),
    inserir: inserirOperador,
    porNome: (nome) => estado.operadores.find((o) => o.nome.toLowerCase() === nome.toLowerCase()) || null,
    atualizar(op, mudancas) { Object.assign(estado.operadores.find((o) => o.id === op.id), mudancas); salvar(); },
    apagar(op) { estado.operadores = estado.operadores.filter((o) => o.id !== op.id); salvar(); },
  };

  // ---- consultas

  const recentes = (lista, limite) =>
    [...lista].sort((a, b) => b.registradoEm - a.registradoEm).slice(0, limite);

  const Consultas = {
    compras: (limite = 5) => recentes(estado.compras, limite),
    lavacoes: (limite = 5) => recentes(estado.lavacoes, limite),
    extrusoes: (limite = 5) => recentes(estado.extrusoes, limite),
    vasos: (limite = 5) => recentes(estado.vasos, limite),
    compra: (id) => estado.compras.find((o) => o.id === id) || null,
    totalCompradoDia: (dia) => estado.compras.filter((o) => o.dia === dia).reduce((s, o) => s + o.quantidadeBrutaKg, 0),
    totalFlakeDia: (dia) => estado.lavacoes.filter((l) => l.dia === dia).reduce((s, l) => s + l.flakePeadKg, 0),
    totalExtrusadoDia: (dia) => estado.extrusoes.filter((e) => e.dia === dia).reduce((s, e) => s + e.kgExtrusado, 0),
    pecasDia: (dia, sopradora) => estado.vasos
      .filter((v) => v.dia === dia && v.sopradora === sopradora && v.unidade === 'pecas')
      .reduce((s, v) => s + v.quantidade, 0),
    anterioresDoFornecedor(busca) {
      return estado.compras.filter((o) => o.fornecedorBusca === busca)
        .sort((a, b) => (b.dataCompra.localeCompare(a.dataCompra)) || (b.registradoEm - a.registradoEm))
        .slice(0, 3);
    },
    nomesFornecedores() {
      const vistos = new Map();
      [...estado.compras].sort((a, b) => b.registradoEm - a.registradoEm).forEach((o) => {
        if (!vistos.has(o.fornecedorBusca)) vistos.set(o.fornecedorBusca, o.fornecedor);
      });
      return [...vistos.values()];
    },
    /** Ordens ainda aguardando lavação, das mais antigas para as mais novas (até 8 cartões). */
    pendentesDeLavacao() {
      return estado.compras.filter((o) => o.situacao === AGUARDANDO)
        .sort((a, b) => a.dataCompra.localeCompare(b.dataCompra) || a.registradoEm - b.registradoEm)
        .slice(0, 8);
    },
    contagens: () => ({
      compras: estado.compras.length, lavacoes: estado.lavacoes.length,
      extrusoes: estado.extrusoes.length, vasos: estado.vasos.length,
    }),
  };

  // ---- gravações (equivalente ao Repositorio do Android)

  function comuns(operador, observacao, agora = Date.now()) {
    return { operador, observacao: observacao || null, dia: F.dia(agora), hora: F.hora(agora), registradoEm: agora };
  }

  function lavacoesDa(ordemId) { return estado.lavacoes.filter((l) => l.ordemCompraId === ordemId); }

  function calcularOrdem(ordem) {
    return calcularQualidade(ordem.quantidadeBrutaKg, lavacoesDa(ordem.id).map((l) => ({
      peadKg: l.flakePeadKg, ppKg: l.ppKg, residuoKg: l.residuoKg, petColoridoKg: l.petColoridoKg,
      minutos: l.tempoSepararLavarMin, pessoas: l.numeroFuncionarios,
    })), estado.config.faixas);
  }

  function aplicarResultado(ordem, r, concluidaEm) {
    Object.assign(ordem, {
      situacao: LAVADA, qualidade: r.qualidade, rejeitoPct: r.rejeitoPct, peadPct: r.peadPct, esforco: r.esforco,
      residuoKg: r.residuoKg, ppKg: r.ppKg, petColoridoKg: r.petColoridoKg, peadKg: r.peadKg,
      lavacaoConcluidaEm: concluidaEm,
    });
  }

  function reabrir(ordem) {
    Object.assign(ordem, {
      situacao: AGUARDANDO, qualidade: null, rejeitoPct: null, peadPct: null, esforco: null,
      residuoKg: null, ppKg: null, petColoridoKg: null, peadKg: null, lavacaoConcluidaEm: null,
    });
  }

  const Gravar = {
    compra(dados) {
      const o = {
        id: ++estado.seq.compra, codigo: novoCodigo(), situacao: AGUARDANDO, qualidade: null,
        rejeitoPct: null, peadPct: null, esforco: null, residuoKg: null, ppKg: null, petColoridoKg: null,
        peadKg: null, lavacaoConcluidaEm: null, ...dados,
      };
      estado.compras.push(o);
      salvar();
      return o;
    },
    /** Se concluir, soma os lançamentos da OC e grava situação e qualidade nela. */
    lavacao(dados, concluir) {
      const l = { id: ++estado.seq.lavacao, codigo: novoCodigo(), ...dados };
      estado.lavacoes.push(l);
      let r = null;
      if (concluir) {
        const ordem = Consultas.compra(l.ordemCompraId);
        if (ordem) {
          r = calcularOrdem(ordem);
          aplicarResultado(ordem, r, l.registradoEm);
        }
      }
      salvar();
      return r;
    },
    extrusao(dados) {
      const e = { id: ++estado.seq.extrusao, codigo: novoCodigo(), ...dados };
      estado.extrusoes.push(e);
      salvar();
      return e;
    },
    vaso(dados) {
      const v = { id: ++estado.seq.vaso, codigo: novoCodigo(), ...dados };
      estado.vasos.push(v);
      salvar();
      return v;
    },
  };

  function recalcularQualidades(gravar = true) {
    let n = 0;
    for (const ordem of estado.compras) {
      const lancs = lavacoesDa(ordem.id);
      const concluida = ordem.situacao === LAVADA || lancs.some((l) => l.lavacaoConcluida);
      if (!concluida || !lancs.length) continue;
      const concluidas = lancs.filter((l) => l.lavacaoConcluida).map((l) => l.registradoEm);
      const quando = ordem.lavacaoConcluidaEm
        || (concluidas.length ? Math.max(...concluidas) : Math.max(...lancs.map((l) => l.registradoEm)));
      aplicarResultado(ordem, calcularOrdem(ordem), quando);
      n++;
    }
    if (gravar) salvar();
    return n;
  }

  const Apagar = {
    /** Devolve quantos lançamentos de lavação impedem apagar a compra (0 = apagada). */
    compra(ordem) {
      const n = lavacoesDa(ordem.id).length;
      if (!n) { estado.compras = estado.compras.filter((o) => o.id !== ordem.id); salvar(); }
      return n;
    },
    /** Se era o lançamento que concluía a compra, ela volta a "Aguardando lavação". */
    lavacao(l) {
      estado.lavacoes = estado.lavacoes.filter((x) => x.id !== l.id);
      const ordem = Consultas.compra(l.ordemCompraId);
      if (ordem && ordem.situacao === LAVADA) {
        if (!lavacoesDa(ordem.id).some((x) => x.lavacaoConcluida)) reabrir(ordem);
        else aplicarResultado(ordem, calcularOrdem(ordem), ordem.lavacaoConcluidaEm);
      }
      salvar();
    },
    extrusao(e) { estado.extrusoes = estado.extrusoes.filter((x) => x.id !== e.id); salvar(); },
    vaso(v) { estado.vasos = estado.vasos.filter((x) => x.id !== v.id); salvar(); },
  };

  // ================================================================== planilha Excel
  // Mesmas abas e colunas do Android (excel/PlanilhaRdk.kt): os arquivos servem nos dois.

  const ABA = {
    COMPRA: 'Ordem de Compra', LAVACAO: 'Lavação do Flake', EXTRUSAO: 'Extrusão',
    VASO: 'Produção de Vaso', FUNCIONARIOS: 'Funcionários',
  };
  const COMUNS = ['Operador', 'Observação', 'Dia', 'Hora', 'Registrado em'];
  const COLS = {
    COMPRA: ['Código', 'Nº OC', 'Fornecedor', 'Quantidade bruta (kg)', 'Data da compra', 'Valor (R$)',
      'Situação', 'Qualidade', 'Rejeito (%)', 'PEAD (%)', 'Esforço (min por 100 kg)',
      'Resíduo (kg)', 'PP (kg)', 'PET colorido (kg)', 'PEAD (kg)', 'Lavação concluída em', ...COMUNS],
    LAVACAO: ['Código', 'Código da OC', 'Nº OC', 'Fornecedor', 'Lavação concluída', 'Flake PEAD (kg)',
      'PP (kg)', 'Resíduo (kg)', 'PET colorido (kg)', 'Motivo de parada', 'Tempo de parada (min)',
      'Tempo para separar e lavar (min)', 'Nº de funcionários', 'Início', 'Término', ...COMUNS],
    EXTRUSAO: ['Código', 'Kg extrusado', 'Motivo de parada', 'Tempo de parada (min)', 'Início', 'Término', ...COMUNS],
    VASO: ['Código', 'Sopradora', 'Modelo', 'Quantidade', 'Unidade', 'Quantidade perdida (peças)',
      'Motivo da perda', 'Outro motivo da perda', 'Motivo de parada', 'Início', 'Término', ...COMUNS],
    FUNCIONARIOS: ['Nome', 'Ativo'],
  };

  const arred = (v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);
  const fimComuns = (x) => [x.operador, x.observacao, F.diaParaBr(x.dia), x.hora, F.dataHoraSeg(x.registradoEm)];

  function exportar() {
    const ordenado = (l) => [...l].sort((a, b) => a.registradoEm - b.registradoEm);
    const codigoOc = new Map(estado.compras.map((o) => [o.id, o.codigo]));
    return Xlsx.escrever([
      { nome: ABA.COMPRA, cabecalho: COLS.COMPRA, linhas: ordenado(estado.compras).map((o) => [
        o.codigo, o.id, o.fornecedor, o.quantidadeBrutaKg, F.diaParaBr(o.dataCompra), o.valor,
        o.situacao === LAVADA ? 'Lavada' : 'Aguardando lavação',
        o.qualidade ? QUALIDADE[o.qualidade].rotulo : null, arred(o.rejeitoPct), arred(o.peadPct),
        arred(o.esforco), o.residuoKg, o.ppKg, o.petColoridoKg, o.peadKg,
        o.lavacaoConcluidaEm ? F.dataHoraSeg(o.lavacaoConcluidaEm) : null, ...fimComuns(o)]) },
      { nome: ABA.LAVACAO, cabecalho: COLS.LAVACAO, linhas: ordenado(estado.lavacoes).map((l) => [
        l.codigo, codigoOc.get(l.ordemCompraId) || null, l.ordemCompraId, l.fornecedor, l.lavacaoConcluida,
        l.flakePeadKg, l.ppKg, l.residuoKg, l.petColoridoKg, l.motivoParada, l.tempoParadaMin,
        l.tempoSepararLavarMin, l.numeroFuncionarios, F.dataHora(l.inicio), F.dataHora(l.termino), ...fimComuns(l)]) },
      { nome: ABA.EXTRUSAO, cabecalho: COLS.EXTRUSAO, linhas: ordenado(estado.extrusoes).map((e) => [
        e.codigo, e.kgExtrusado, e.motivoParada, e.tempoParadaMin, F.dataHora(e.inicio), F.dataHora(e.termino),
        ...fimComuns(e)]) },
      { nome: ABA.VASO, cabecalho: COLS.VASO, linhas: ordenado(estado.vasos).map((v) => [
        v.codigo, v.sopradora, v.modelo, v.quantidade, v.unidade === 'pecas' ? 'peças' : 'quilos',
        v.quantidadePerdida, v.motivoPerda, v.motivoPerdaOutro, v.motivoParada,
        F.dataHora(v.inicio), F.dataHora(v.termino), ...fimComuns(v)]) },
      { nome: ABA.FUNCIONARIOS, cabecalho: COLS.FUNCIONARIOS, linhas: Operadores.todos().map((o) => [o.nome, o.ativo]) },
    ]);
  }

  /** Minúsculas, sem acentos e sem espaços nas pontas: "Lavação " -> "lavacao". */
  const normalizar = (t) => String(t || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/_/g, ' ');

  /** Aceita texto (dd/mm/aaaa [hh:mm[:ss]] ou aaaa-mm-dd) ou o número de série de data do Excel. */
  function lerData(texto) {
    const t = String(texto || '').trim();
    if (!t) return null;
    if (/^\d+(\.\d+)?$/.test(t)) {
      const serial = Number(t);
      if (serial < 1) return null;
      // O Excel conta dias desde 30/12/1899; a parte decimal é a hora do dia.
      const d = new Date(1899, 11, 30, 0, 0, 0);
      d.setDate(d.getDate() + Math.floor(serial));
      d.setSeconds(d.getSeconds() + Math.round((serial - Math.floor(serial)) * 86400));
      return d.getTime();
    }
    let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m) {
      const d = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
      return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 ? d.getTime() : null;
    }
    m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
    return null;
  }

  const simNao = (t) => {
    const n = normalizar(t);
    return n.startsWith('s') || n === '1' || n === 'true' || n === 'verdadeiro' || n.startsWith('conclu');
  };

  function tabela(dados) {
    const colunas = new Map((dados[0] || []).map((c, i) => [normalizar(c), i]));
    const texto = (r, col) => { const i = colunas.get(normalizar(col)); return i === undefined ? '' : String(r[i] ?? '').trim(); };
    const numero = (r, col) => {
      const t = texto(r, col);
      if (t === '') return null;
      return /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(t) ? Number(t) : F.lerNumero(t);
    };
    const inteiro = (r, col) => { const n = numero(r, col); return n === null ? null : Math.trunc(n); };
    const data = (r, col) => lerData(texto(r, col));
    const comuns = (r) => {
      const registrado = data(r, 'Registrado em') || Date.now();
      const dia = data(r, 'Dia');
      return {
        operador: texto(r, 'Operador') || 'Importado',
        observacao: (texto(r, 'Observação') || '').slice(0, 140) || null,
        dia: F.dia(dia || registrado),
        hora: texto(r, 'Hora') || F.hora(registrado),
        registradoEm: registrado,
      };
    };
    return { linhas: dados.slice(1).map((r, i) => [i + 2, r]), texto, numero, inteiro, data, comuns };
  }

  async function importar(arquivo) {
    const abas = await Xlsx.ler(await arquivo.arrayBuffer());
    const aba = (chave) => { const k = Object.keys(abas).find((n) => normalizar(n).includes(chave)); return k ? abas[k] : null; };
    const r = { incluidos: 0, atualizados: 0, ignorados: 0, avisos: [] };
    const ignorar = (nomeAba, linha, motivo) => {
      r.ignorados++;
      if (r.avisos.length < 30) r.avisos.push(`${nomeAba}, linha ${linha}: ${motivo}`);
    };
    // Trabalha numa cópia: se algo falhar no meio, nada é gravado (como a transação do Android).
    const backup = JSON.stringify(estado);
    try {
      const upsert = (lista, codigo, obj, seqChave) => {
        const existente = lista.find((x) => x.codigo === codigo);
        if (existente) { Object.assign(existente, obj, { id: existente.id }); r.atualizados++; return existente; }
        const novo = { ...obj, id: ++estado.seq[seqChave] };
        lista.push(novo);
        r.incluidos++;
        return novo;
      };

      const fun = aba('funcion');
      if (fun) {
        const t = tabela(fun);
        t.linhas.forEach(([n, l]) => {
          const nome = F.limparNome(t.texto(l, 'Nome'));
          if (!nome) return ignorar(ABA.FUNCIONARIOS, n, 'sem nome');
          const ativoTxt = t.texto(l, 'Ativo');
          const ativo = !ativoTxt || simNao(ativoTxt);
          const existente = Operadores.porNome(nome);
          if (existente) { existente.ativo = ativo; r.atualizados++; } else { inserirOperador(nome, false); Operadores.porNome(nome).ativo = ativo; r.incluidos++; }
        });
      }

      const com = aba('compra');
      if (com) {
        const t = tabela(com);
        t.linhas.forEach(([n, l]) => {
          const fornecedor = F.limparNome(t.texto(l, 'Fornecedor'));
          if (!fornecedor) return ignorar(ABA.COMPRA, n, 'sem fornecedor');
          const c = t.comuns(l);
          const lavada = normalizar(t.texto(l, 'Situação')).startsWith('lavad');
          const qTxt = normalizar(t.texto(l, 'Qualidade'));
          const q = Object.keys(QUALIDADE).find((k) => normalizar(QUALIDADE[k].rotulo) === qTxt || normalizar(k) === qTxt) || null;
          const so = (v) => (lavada ? v : null);
          const dataCompra = t.data(l, 'Data da compra');
          const codigo = t.texto(l, 'Código') || novoCodigo();
          upsert(estado.compras, codigo, {
            codigo, ...c, fornecedor, fornecedorBusca: F.normalizarNome(fornecedor),
            quantidadeBrutaKg: t.numero(l, 'Quantidade bruta (kg)') || 0,
            dataCompra: dataCompra ? F.dia(dataCompra) : c.dia,
            valor: t.numero(l, 'Valor (R$)'),
            situacao: lavada ? LAVADA : AGUARDANDO, qualidade: so(q),
            rejeitoPct: so(t.numero(l, 'Rejeito (%)')), peadPct: so(t.numero(l, 'PEAD (%)')),
            esforco: so(t.numero(l, 'Esforço (min por 100 kg)')), residuoKg: so(t.numero(l, 'Resíduo (kg)')),
            ppKg: so(t.numero(l, 'PP (kg)')), petColoridoKg: so(t.numero(l, 'PET colorido (kg)')),
            peadKg: so(t.numero(l, 'PEAD (kg)')), lavacaoConcluidaEm: so(t.data(l, 'Lavação concluída em')),
          }, 'compra');
        });
      }

      const lav = aba('lava');
      if (lav) {
        const t = tabela(lav);
        t.linhas.forEach(([n, l]) => {
          const codigoOc = t.texto(l, 'Código da OC');
          let ordem = codigoOc ? estado.compras.find((o) => o.codigo === codigoOc) : null;
          if (!ordem && !codigoOc) { const num = t.inteiro(l, 'Nº OC'); ordem = num ? Consultas.compra(num) : null; }
          if (!ordem) return ignorar(ABA.LAVACAO, n, `ordem de compra não encontrada (importe também a aba ${ABA.COMPRA})`);
          const c = t.comuns(l);
          const codigo = t.texto(l, 'Código') || novoCodigo();
          upsert(estado.lavacoes, codigo, {
            codigo, ...c, ordemCompraId: ordem.id, fornecedor: ordem.fornecedor,
            lavacaoConcluida: simNao(t.texto(l, 'Lavação concluída')),
            flakePeadKg: t.numero(l, 'Flake PEAD (kg)') || 0, ppKg: t.numero(l, 'PP (kg)') || 0,
            residuoKg: t.numero(l, 'Resíduo (kg)') || 0, petColoridoKg: t.numero(l, 'PET colorido (kg)') || 0,
            motivoParada: t.texto(l, 'Motivo de parada') || 'Sem parada',
            tempoParadaMin: t.inteiro(l, 'Tempo de parada (min)'),
            tempoSepararLavarMin: t.inteiro(l, 'Tempo para separar e lavar (min)'),
            numeroFuncionarios: t.inteiro(l, 'Nº de funcionários'),
            inicio: t.data(l, 'Início') || c.registradoEm, termino: t.data(l, 'Término') || c.registradoEm,
          }, 'lavacao');
        });
      }

      const ext = aba('extrus');
      if (ext) {
        const t = tabela(ext);
        t.linhas.forEach(([n, l]) => {
          const kg = t.numero(l, 'Kg extrusado');
          if (kg === null) return ignorar(ABA.EXTRUSAO, n, 'sem quilos');
          const c = t.comuns(l);
          const codigo = t.texto(l, 'Código') || novoCodigo();
          upsert(estado.extrusoes, codigo, {
            codigo, ...c, kgExtrusado: kg, motivoParada: t.texto(l, 'Motivo de parada') || 'Sem parada',
            tempoParadaMin: t.inteiro(l, 'Tempo de parada (min)'),
            inicio: t.data(l, 'Início') || c.registradoEm, termino: t.data(l, 'Término') || c.registradoEm,
          }, 'extrusao');
        });
      }

      const vas = aba('vaso');
      if (vas) {
        const t = tabela(vas);
        t.linhas.forEach(([n, l]) => {
          const sopradora = t.inteiro(l, 'Sopradora');
          if (sopradora === null) return ignorar(ABA.VASO, n, 'sem sopradora');
          const modelo = t.texto(l, 'Modelo');
          if (!modelo) return ignorar(ABA.VASO, n, 'sem modelo');
          const c = t.comuns(l);
          const codigo = t.texto(l, 'Código') || novoCodigo();
          upsert(estado.vasos, codigo, {
            codigo, ...c, sopradora, modelo, quantidade: t.numero(l, 'Quantidade') || 0,
            unidade: normalizar(t.texto(l, 'Unidade')).startsWith('quilo') ? 'quilos' : 'pecas',
            quantidadePerdida: t.inteiro(l, 'Quantidade perdida (peças)') || 0,
            motivoPerda: t.texto(l, 'Motivo da perda') || 'Sem perda',
            motivoPerdaOutro: t.texto(l, 'Outro motivo da perda') || null,
            motivoParada: t.texto(l, 'Motivo de parada') || 'Sem parada',
            inicio: t.data(l, 'Início') || c.registradoEm, termino: t.data(l, 'Término') || c.registradoEm,
          }, 'vaso');
        });
      }

      if (![fun, com, lav, ext, vas].some(Boolean)) {
        r.avisos.push(`Nenhuma aba reconhecida. Use as abas: ${Object.values(ABA).join(', ')}.`);
      }
      // Mantém a qualidade das compras coerente com os lançamentos de lavação.
      recalcularQualidades(false);
      salvar();
      return r;
    } catch (e) {
      estado = JSON.parse(backup);
      throw e;
    }
  }

  window.Rdk = {
    CONFIG, FAIXAS_PADRAO, LINHAS, QUALIDADE, AGUARDANDO, LAVADA, F,
    calcularQualidade, validarFaixas, carregar, ouvir, Sessao, Config, Operadores, Consultas,
    Gravar, Apagar, recalcularQualidades, exportar, importar, lerData,
  };
})();
