# Admissão MZ para Android

Primeira versão de teste para estudantes. O início, o treino e o progresso são ecrãs nativos em Java. A aplicação só cria o leitor de páginas Web quando se abre a área online. Não há bibliotecas externas de execução, publicidade ou serviços a correr em segundo plano.

## Utilização

- **Começar** apresenta cinco perguntas de disciplinas diferentes sem ligação à Internet.
- **Praticar** permite escolher uma das dez disciplinas. As 60 perguntas de treino são originais, com quatro alíneas e uma explicação por pergunta. As provas oficiais continuam no portal.
- Cada toque numa resposta regista a escolha. O botão de voltar guarda a sessão para continuar mais tarde. Uma pergunta já respondida não volta a pontuar na mesma ronda.
- **Progresso** mostra os acertos por disciplina e sugere uma matéria para rever. Conta todos os treinos terminados neste aparelho, incluindo as repetições. As respostas do último treino podem ser revistas até começar outro.
- **Área do estudante** abre [Admissão MZ](https://admissaomz.co.mz/) para entrar com a conta habitual. O acesso às secções depende da ligação, do Android System WebView e das permissões da conta. O globo abre a mesma secção no navegador, que pode pedir uma nova sessão.

## Dados e privacidade

O progresso de treino é local e partilhado por quem utiliza a mesma instalação. Não é associado ao utilizador do portal. Para o apagar, use **Progresso → Apagar progresso local**. Essa opção preserva a sessão online. Em equipamento partilhado, termine também a sessão no próprio portal.

A actividade online só aceita a abertura de páginas internas por HTTPS nos domínios da Admissão MZ. O portal gere a autenticação, a sessão e os resultados oficiais. A aplicação não copia a palavra-passe nem lê os códigos de acesso. Não há ponte JavaScript para funções nativas. A única permissão declarada é INTERNET.

## Compilar

Abra a pasta `android` no Android Studio. A configuração utiliza o JDK 17 ou 21, o SDK Android 36, o Android Gradle Plugin 8.13.2 e o Gradle 8.13. Consulte a [tabela de compatibilidade do Android](https://developer.android.com/build/releases/agp-8-13-0-release-notes). O projecto não inclui um Gradle Wrapper. Com o Gradle instalado, execute na pasta `android` a partir do terminal.

```sh
gradle :app:assembleDebug
```

O APK de desenvolvimento fica em `app/build/outputs/apk/debug/app-debug.apk`. A variante de teste usa o identificador `mz.co.admissaomz.app.teste` e a versão 0.1.0. O mínimo configurado é Android 7. O leitor do portal deve estar actualizado.

Use uma chave local de teste. Para actualizar uma instalação, o novo APK precisa de ter o mesmo identificador e a mesma assinatura. Desinstalar elimina os treinos desse aparelho.

## Conferir a lógica sem emulador

Na pasta `android`, com um JDK instalado, execute os comandos seguintes numa directoria de compilação vazia.

```sh
mkdir -p build/checks
javac -encoding UTF-8 -d build/checks app/src/main/java/mz/co/admissaomz/app/Practice.java app/src/main/java/mz/co/admissaomz/app/Portal.java checks/Checks.java
java -cp build/checks mz.co.admissaomz.app.Checks
```

As verificações cobrem o formato das perguntas, a selecção aleatória, o cálculo da nota, a retoma, as repetições e os destinos permitidos. As perguntas estão em `app/src/main/assets/treino.txt`. Ao editar a lista, conserve os identificadores das perguntas existentes e a ordem das suas alíneas. Uma pergunta substituída deve receber um novo identificador.

## Antes de distribuir

1. Testar numa ligação móvel real e em modo de avião. Interromper a sessão, rodar o ecrã, retomar e verificar as explicações.
2. Confirmar com uma conta de teste a entrada, a abertura de um exame com PDF, a selecção das alíneas, a entrega, os resultados e a saída da conta. Confirmar também os atalhos de simulados e guião.
3. Rever acessibilidade, privacidade, pagamentos e os requisitos da loja. Preparar a versão de produção com identificador e assinatura próprios. Guardar as chaves fora do repositório.

Este módulo é independente do processo de publicação do site. Não altera a base de dados, o portal ou a distribuição na Google Play.
