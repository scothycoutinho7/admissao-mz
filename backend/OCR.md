# Exames digitalizados na importação em lote

Os PDFs com perguntas legíveis seguem directamente para a extracção. Quando a leitura é insuficiente, o serviço tenta o OCR em Python já configurado. Se o Python não existir, se a execução for recusada ou se o programa falhar, o serviço tenta ler as imagens em português com PDFium e Tesseract.js. Após um limite de tempo excedido, não inicia outra leitura longa.

## Instalação e teste

Numa cópia de teste do projecto com Node.js 22 ou superior, a partir da raiz do repositório, execute

```sh
cd backend
npm ci
node --test test/examImport.test.mjs test/photoOcr.test.mjs
```

Para usar apenas o leitor integrado nas importações em lote, defina `OCR_ENGINE=node` nas variáveis de ambiente do backend e reinicie o serviço pelo processo habitual do alojamento. É opcional. O leitor integrado usa o modelo de português instalado pelo npm. Não exige Python, um executável externo de Tesseract nem o envio dos exames a uma API.

Antes da publicação, confirme com a mesma conta que executa o serviço que os testes passam e que o alojamento permite WebAssembly e threads do Node.js. Instale as dependências da versão com o seu ficheiro de bloqueio e reinicie o backend. Não é necessária uma migração da base de dados para esta alteração.

## Conferência de um lote

1. Em **Enunciados**, envie primeiro um PDF com texto e uma digitalização nítida. Use o nome da disciplina e o ano no nome do ficheiro.
2. Confira as perguntas, as letras das alternativas e a numeração antes de usar o gabarito. Se a capa indicar uma pergunta a menos e todas as perguntas e opções estiverem em sequência, o painel avisa para rever a diferença.
3. Quando o OCR local for utilizado, o original continua a ser o PDF em imagem. O lote usa o texto reconhecido para criar as questões, sem substituir o original. O ficheiro de origem não ganha uma camada de texto pesquisável.
4. Uma contagem certa não garante uma transcrição certa. Se nomes, datas ou expressões estiverem ilegíveis, use uma cópia com melhor resolução e reveja o exame. O lote preserva versões já extraídas.

O leitor integrado processa uma digitalização de cada vez por processo do servidor, com limite de cinco minutos por ficheiro após o início da leitura. O tempo de espera na fila é adicional.
