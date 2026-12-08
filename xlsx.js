/*
 * Leitura e gravação de Excel (.xlsx) sem bibliotecas externas — mesma lógica e mesmo formato
 * do aplicativo Android (excel/Xlsx.kt). Um .xlsx é um zip de arquivos XML.
 */
(function () {
  'use strict';

  const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const utf8 = new TextEncoder();

  // ------------------------------------------------------------------ zip

  const TABELA_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** Zip sem compressão (método "store"): simples e aceito pelo Excel. */
  function zipar(arquivos) {
    const partes = [];
    const central = [];
    let offset = 0;
    const agora = new Date();
    const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
    const data = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();

    for (const arq of arquivos) {
      const nome = utf8.encode(arq.nome);
      const dados = arq.dados;
      const crc = crc32(dados);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // nomes em UTF-8
      local.setUint16(8, 0, true);
      local.setUint16(10, hora, true);
      local.setUint16(12, data, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, dados.length, true);
      local.setUint32(22, dados.length, true);
      local.setUint16(26, nome.length, true);
      local.setUint16(28, 0, true);
      partes.push(new Uint8Array(local.buffer), nome, dados);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true);
      cd.setUint16(12, hora, true);
      cd.setUint16(14, data, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, dados.length, true);
      cd.setUint32(24, dados.length, true);
      cd.setUint16(28, nome.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), nome);
      offset += 30 + nome.length + dados.length;
    }
    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true);
    fim.setUint16(8, arquivos.length, true);
    fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamCentral, true);
    fim.setUint32(16, offset, true);
    return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], { type: Xlsx.MIME });
  }

  async function deszipar(buffer) {
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    let fim = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    }
    if (fim < 0) throw new Error('O arquivo não é uma planilha do Excel (.xlsx).');
    const total = dv.getUint16(fim + 10, true);
    let p = dv.getUint32(fim + 16, true);
    const saida = {};
    const decoder = new TextDecoder();
    for (let n = 0; n < total; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true);
      const tamComp = dv.getUint32(p + 20, true);
      const tamNome = dv.getUint16(p + 28, true);
      const tamExtra = dv.getUint16(p + 30, true);
      const tamComent = dv.getUint16(p + 32, true);
      const offLocal = dv.getUint32(p + 42, true);
      const nome = decoder.decode(bytes.subarray(p + 46, p + 46 + tamNome)).replace(/^\//, '');
      p += 46 + tamNome + tamExtra + tamComent;

      const inicio = offLocal + 30 + dv.getUint16(offLocal + 26, true) + dv.getUint16(offLocal + 28, true);
      const comp = bytes.subarray(inicio, inicio + tamComp);
      if (nome.endsWith('/')) continue;
      if (metodo === 0) saida[nome] = comp;
      else if (metodo === 8) saida[nome] = await inflar(comp);
    }
    return saida;
  }

  async function inflar(dados) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Este navegador não consegue ler planilhas compactadas. Atualize o iOS/navegador.');
    }
    const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  }

  // ------------------------------------------------------------------ gravação

  function xml(texto) {
    let s = '';
    for (const ch of String(texto)) {
      const c = ch.codePointAt(0);
      if (ch === '&') s += '&amp;';
      else if (ch === '<') s += '&lt;';
      else if (ch === '>') s += '&gt;';
      else if (ch === '"') s += '&quot;';
      else if (c < 0x20 && ch !== '\n' && ch !== '\t' && ch !== '\r') continue;
      else s += ch;
    }
    return s;
  }

  function coluna(i) {
    let n = i + 1;
    let s = '';
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function indiceColuna(letras) {
    let n = 0;
    for (const ch of letras) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function nomeAba(nome) {
    return nome.replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31);
  }

  function celula(ref, valor, negrito) {
    const estilo = negrito ? ' s="1"' : '';
    if (valor === null || valor === undefined) return '';
    if (typeof valor === 'number') {
      if (!Number.isFinite(valor)) return '';
      return `<c r="${ref}"${estilo}><v>${valor}</v></c>`;
    }
    const texto = typeof valor === 'boolean' ? (valor ? 'Sim' : 'Não') : String(valor);
    if (texto === '') return '';
    return `<c r="${ref}" t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(texto)}</t></is></c>`;
  }

  function aba(p) {
    let s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    s += `<worksheet xmlns="${NS_MAIN}"><sheetViews><sheetView workbookViewId="0">`;
    s += '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
    if (p.cabecalho.length) s += `<cols><col min="1" max="${p.cabecalho.length}" width="20" customWidth="1"/></cols>`;
    s += '<sheetData>';
    [p.cabecalho, ...p.linhas].forEach((linha, r) => {
      s += `<row r="${r + 1}">`;
      linha.forEach((v, c) => { s += celula(`${coluna(c)}${r + 1}`, v, r === 0); });
      s += '</row>';
    });
    return s + '</sheetData></worksheet>';
  }

  /** planilhas: [{nome, cabecalho: [..], linhas: [[..]]}] → Blob .xlsx */
  function escrever(planilhas) {
    const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const arquivos = [];
    const add = (nome, conteudo) => arquivos.push({ nome, dados: utf8.encode(conteudo) });

    let tipos = cab + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">';
    tipos += '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>';
    tipos += '<Default Extension="xml" ContentType="application/xml"/>';
    tipos += '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>';
    tipos += '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    planilhas.forEach((_, i) => {
      tipos += `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
    });
    add('[Content_Types].xml', tipos + '</Types>');
    add('_rels/.rels', cab + `<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);

    let wb = cab + `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>`;
    planilhas.forEach((p, i) => { wb += `<sheet name="${xml(nomeAba(p.nome))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`; });
    add('xl/workbook.xml', wb + '</sheets></workbook>');

    let rels = cab + `<Relationships xmlns="${NS_PKG_REL}">`;
    planilhas.forEach((_, i) => {
      rels += `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`;
    });
    rels += `<Relationship Id="rId${planilhas.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/>`;
    add('xl/_rels/workbook.xml.rels', rels + '</Relationships>');

    add('xl/styles.xml', cab + `<styleSheet xmlns="${NS_MAIN}">` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');

    planilhas.forEach((p, i) => add(`xl/worksheets/sheet${i + 1}.xml`, aba(p)));
    return zipar(arquivos);
  }

  // ------------------------------------------------------------------ leitura

  function documento(bytes) {
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Planilha com XML inválido.');
    return doc;
  }

  const elementos = (raiz, ns, nome) => Array.from(raiz.getElementsByTagNameNS(ns, nome));

  /** Devolve {nomeDaAba: [[texto, ...], ...]} — a primeira linha é o cabeçalho. */
  async function ler(buffer) {
    const arquivos = await deszipar(buffer);
    const wb = arquivos['xl/workbook.xml'];
    if (!wb) throw new Error('O arquivo não é uma planilha do Excel (.xlsx).');

    const alvos = {};
    const rels = arquivos['xl/_rels/workbook.xml.rels'];
    if (rels) {
      elementos(documento(rels), NS_PKG_REL, 'Relationship').forEach((r) => {
        const alvo = r.getAttribute('Target');
        alvos[r.getAttribute('Id')] = alvo.startsWith('/') ? alvo.slice(1) : 'xl/' + alvo;
      });
    }
    const ss = arquivos['xl/sharedStrings.xml'];
    const compartilhados = ss
      ? elementos(documento(ss), NS_MAIN, 'si').map((si) => elementos(si, NS_MAIN, 't').map((t) => t.textContent).join(''))
      : [];

    const resultado = {};
    elementos(documento(wb), NS_MAIN, 'sheet').forEach((sheet, i) => {
      const caminho = alvos[sheet.getAttributeNS(NS_REL, 'id')] || `xl/worksheets/sheet${i + 1}.xml`;
      const dados = arquivos[caminho];
      if (dados) resultado[sheet.getAttribute('name')] = linhas(documento(dados), compartilhados);
    });
    return resultado;
  }

  function linhas(doc, compartilhados) {
    const saida = [];
    for (const row of elementos(doc, NS_MAIN, 'row')) {
      const valores = {};
      let proxima = 0;
      for (const c of elementos(row, NS_MAIN, 'c')) {
        const ref = c.getAttribute('r') || '';
        const col = ref ? indiceColuna(ref.match(/^[A-Z]+/)[0]) : proxima;
        proxima = col + 1;
        const tipo = c.getAttribute('t');
        const vEl = elementos(c, NS_MAIN, 'v')[0];
        const v = vEl ? vEl.textContent : null;
        let texto;
        if (tipo === 's') texto = compartilhados[parseInt(v, 10)] ?? '';
        else if (tipo === 'inlineStr') texto = elementos(c, NS_MAIN, 't').map((t) => t.textContent).join('');
        else if (tipo === 'b') texto = v === '1' ? 'Sim' : 'Não';
        else texto = v ?? '';
        valores[col] = texto;
      }
      const chaves = Object.keys(valores).map(Number);
      if (!chaves.length || chaves.every((k) => !String(valores[k]).trim())) continue;
      const maior = Math.max(...chaves);
      const linha = [];
      for (let k = 0; k <= maior; k++) linha.push(valores[k] ?? '');
      saida.push(linha);
    }
    return saida;
  }

  const Xlsx = {
    MIME: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    escrever, ler, coluna,
  };
  window.Xlsx = Xlsx;
})();
