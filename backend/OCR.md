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

## Repor exames existentes

No painel de administração, abra **Documentos de exames** e use **Verificar todos os exames**. Esta verificação é de leitura. Compara os registos e procura os ficheiros em disco. O número guardado pode já ter sido reduzido por uma aprovação antiga. Para verificar uma prova sem alertas, active **Mostrar todos** e seleccione-a.

- **PDF encontrado** permite abrir a prova. Seleccione uma ou mais provas e use **Recuperar seleccionados**. Deixe o separador aberto enquanto a fila avança. Cada trabalho já iniciado continua no servidor.
- **Repor PDF** indica que há um registo sem uma cópia legível identificada. Restaure o ficheiro a partir da cópia de segurança ou envie o original na ficha do exame. **Enviar PDF** indica que não existe registo do enunciado.
- Um salto entre números é um alerta para conferência. A instrução impressa «Passe para a pergunta seguinte» não tem resposta. Não atribua uma letra a essa posição.
- Se os números ou a versão forem diferentes, marque **Criar versão separada para revisão** antes de enviar o PDF. A nova versão fica em rascunho e não herda o gabarito anterior. Confira também a duração indicada na capa. A versão anterior continua acessível até ser desactivada pelo administrador.
- **Rever questões** permite conferir enunciado, figuras, alternativas, tópico e resposta. A recuperação acrescenta apenas números novos para revisão. Numa prova publicada, cada nova aprovação altera a lista pública de questões. Aguarde o fim das tentativas activas ou faça a revisão numa versão separada.

### Instalação

Guarde uma cópia da base de dados e das pastas de documentos antes de instalar. Instale as dependências do backend com `npm ci`, actualize o frontend com `npm ci` e `npm run build` na pasta `frontend` e publique ambas as partes pelo processo habitual. A partir da raiz do projecto, teste com `node --test backend/test/*.mjs frontend/test/*.mjs`.

Para manter os ficheiros entre instalações, configure `EXAM_UPLOAD_ROOT` no serviço do backend com o caminho de um volume persistente e com permissões de leitura e escrita. A pasta deve conter os subdirectórios `exams` e `bulk`. Se necessário, copie os ficheiros antigos preservando as subpastas. O valor por omissão é `backend/src/uploads`. Esta configuração não recupera ficheiros apagados. Não publique PDFs, gabaritos, credenciais ou cópias da base de dados no Git.
