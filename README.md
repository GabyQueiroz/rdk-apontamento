# RDK Apontamento — versão web (iPhone, iPad e navegador)

Mesmo aplicativo do Android, em página web: as quatro linhas (Ordem de Compra, Lavação do
Flake, Extrusão e Produção de Vaso), login por nome, área administrativa (PIN inicial **1234**),
cálculo de qualidade da seção 1.1 e importação/exportação de Excel.

## Onde ficam os dados

No próprio navegador de cada aparelho (IndexedDB, com cópia em localStorage), como no Android
ficam no aparelho. Fechar a página, recarregar ou desligar o aparelho não apaga nada.

No iPhone/iPad, **adicione à Tela de Início** (Safari → Compartilhar → *Adicionar à Tela de
Início*). Assim a página abre como aplicativo, funciona sem internet e o iOS não apaga os dados
por falta de uso. Pelo Safari comum, o iOS pode limpar dados de sites não visitados há muitas
semanas. Para guardar uma cópia, use *Exportar para Excel* na área administrativa.

As planilhas têm o **mesmo formato do Android**: o arquivo exportado no iPhone importa no
Android e vice-versa.

## Arquivos

| Arquivo | O que tem |
|---|---|
| `index.html` | página |
| `estilo.css` | visual (cores e medidas do app Android) |
| `app.js` | telas |
| `dados.js` | banco local, cálculo de qualidade, Excel e a configuração (lista inicial de funcionários, motivos, modelos, meta) |
| `xlsx.js` | leitura e gravação de .xlsx, sem bibliotecas externas |
| `sw.js`, `manifest.webmanifest`, `icones/` | instalação como aplicativo e uso offline |

## Publicar

É uma página estática: basta hospedar a pasta `web/` em qualquer endereço com **https**
(GitHub Pages, Netlify, servidor da UEPG). Ao publicar uma versão nova, mude `VERSAO` em
`sw.js` para os aparelhos baixarem os arquivos novos.

Para testar no computador: `python -m http.server 8097 --directory web` e abra
http://localhost:8097.
