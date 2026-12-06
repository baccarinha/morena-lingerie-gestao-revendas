Morena Lingerie — Etapa 1: fundação e acesso
Aplicação web responsiva em HTML, CSS e JavaScript ES Modules. Esta etapa entrega a base visual, login por Firebase Authentication, recuperação de senha, sessão protegida pelo estado do Firebase e um painel que consulta documentos reais do Firestore. Não há dados de demonstração.
Requisitos
Node.js e npm
Firebase CLI: npm install -g firebase-tools
Um projeto Firebase com Authentication (provedor E-mail/senha), Cloud Firestore e Hosting ativados
Configuração inicial
No Firebase Console, crie ou selecione o projeto e adicione um aplicativo Web.
Em Authentication > Sign-in method, habilite E-mail/senha. Não habilite cadastro público; crie a conta da proprietária manualmente em Authentication > Users > Add user.
Em Authentication > Users, copie o UID da proprietária.
Copie a configuração Web fornecida pelo Firebase para firebase.js, substituindo cada placeholder.
Em firestore.rules, substitua COLE_AQUI_UID_DA_PROPRIETARIA pelo UID copiado. Publique as regras antes de usar o sistema.
Atualize .firebaserc com o ID real do projeto. O Firebase Web API key não é senha administrativa; a proteção dos dados é feita pelas regras Firestore. Nunca coloque service-account keys no navegador.
Testar localmente
Na pasta do projeto, execute:
Bash
firebase login
firebase use --add
firebase emulators:start --only hosting,auth,firestore
Para testar contra os serviços Firebase reais, use firebase serve --only hosting (ou um servidor estático que suporte ES Modules), abra a URL local, entre com a conta criada no Console e verifique a aba Network/Console. Em file:// o navegador bloqueia imports ES Modules; use servidor HTTP.
O dashboard lê os documentos nas subcoleções users/{UID}/sales, users/{UID}/customers e users/{UID}/products. Campos esperados para os indicadores: vendas com total (número), createdAt (Timestamp), status, commissionRate, commissionAmount, commissionReceived, paidAmount; produto com quantity e, opcionalmente, lowStockThreshold. Cadastros operacionais ainda não fazem parte desta primeira etapa.
Deploy
Bash
firebase deploy --only firestore:rules,hosting
Antes de publicar, confirme que o UID nas regras é o UID real da proprietária e que o Firebase está configurado. Sem essas configurações a autenticação não funciona e nenhum dado será carregado.
Conteúdo entregue e próximos passos
index.html, styles.css, app.js: interface, layout responsivo e fluxo inicial.
firebase.js: inicialização SDK modular versão 10.14.1 via CDN oficial.
modules/auth.js: sessão, login, reset de senha e logout.
modules/dashboard.js: leitura dos dados de painel do Firestore.
firestore.rules: autorização restrita por UID (substituir placeholder antes de publicar).
firebase.json, .firebaserc: configuração do Hosting e CLI.
As próximas etapas são CRUD de clientes e produtos, movimentações de estoque com transações, vendas e pagamentos, comissões e relatórios/exportações. Operações financeiras devem ser validadas com regras/Cloud Functions apropriadas antes do uso comercial.
