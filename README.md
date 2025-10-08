# API de Conversão de URL para PDF

API em Node.js/Express que converte qualquer página acessível por HTTP(S) em um PDF pesquisável e preserva o layout original, retornando uma URL temporária para download do arquivo gerado.

## Requisitos

- Node.js 18 ou superior.
- Uma instalação do Google Chrome ou Chromium disponível no sistema.
  - Informe o caminho do executável via variável `PUPPETEER_EXECUTABLE_PATH` (ou `CHROMIUM_PATH`) caso o binário não esteja em um local conhecido.

## Configuração

```bash
npm install
```

Variáveis de ambiente disponíveis:

- `PORT`: porta do servidor (padrão `3000`).
- `TEMP_URL_TTL_MS`: tempo de vida, em milissegundos, da URL de download (padrão 5 minutos).
- `TEMP_STORAGE_DIR`: diretório onde os PDFs temporários serão armazenados (padrão um diretório em `os.tmpdir()`).
- `PUPPETEER_EXECUTABLE_PATH`: caminho completo para o binário do Chrome/Chromium a ser utilizado pelo Puppeteer.

## Execução

```bash
npm start
```

O servidor ficará disponível em `http://localhost:3000`.

### Via Docker

```bash
docker compose up --build
```

Sobre a primeira execução:

- A imagem instala o `chromium` e configura `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`.
- O volume `pdf-cache` mantém os arquivos temporários em `/tmp/api-pdf-cache`.
- Ajuste variáveis com `PORT`, `TEMP_URL_TTL_MS` e `TEMP_STORAGE_DIR` conforme necessário (ex.: `PORT=8080 docker compose up`).

## Endpoints

### POST `/convert`

Requisita a conversão de uma página em PDF.

**Body JSON**

```json
{
  "url": "https://exemplo.com"
}
```

**Resposta**

```json
{
  "downloadUrl": "http://localhost:3000/download/<token>",
  "expiresAt": 1700000000000,
  "ttlMs": 300000
}
```

- `downloadUrl`: link temporário para download.
- `expiresAt`: timestamp em milissegundos indicando quando o link expira.
- `ttlMs`: tempo de vida configurado para o link.

### GET `/download/:token`

Faz o download do PDF associado ao token enquanto o link estiver ativo. Após a expiração, o link retorna `410` e o arquivo é removido automaticamente.

## Observações

- A geração do PDF é feita com o `puppeteer-core` em modo headless, garantindo que o conteúdo de texto permaneça pesquisável.
- Um job periódico remove PDFs expirados do armazenamento temporário.
