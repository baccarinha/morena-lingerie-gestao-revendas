import { observeSession, login, resetPassword, logout } from './modules/auth.js';
import { loadDashboard } from './modules/dashboard.js';

const app = document.querySelector('#app');
const errorText = value => ({
  'auth/invalid-credential': 'E-mail ou senha inválidos.',
  'auth/user-not-found': 'Não foi encontrada uma conta com este e-mail.',
  'auth/too-many-requests': 'Muitas tentativas. Aguarde um pouco e tente novamente.',
  'auth/network-request-failed': 'Falha de conexão. Verifique sua internet.',
  'auth/invalid-email': 'Informe um e-mail válido.',
  'auth/weak-password': 'A senha não atende aos requisitos definidos no Firebase.'
}[value] || value || 'Não foi possível concluir a operação. Tente novamente.');

function showMessage(title, message) {
  document.querySelector('#dialog-title').textContent = title;
  document.querySelector('#dialog-message').textContent = message;
  document.querySelector('#message-dialog').showModal();
}

function renderLogin(message = '') {
  app.innerHTML = `<section class="auth-wrap"><div class="auth-card"><div class="auth-brand"><span class="brand-mark">M</span><h1>Morena Lingerie</h1><p>Gestão de revendas</p></div><form id="login-form"><div class="field"><label for="email">E-mail</label><input id="email" type="email" autocomplete="username" required maxlength="254" placeholder="seu@email.com"></div><div class="field"><label for="password">Senha</label><input id="password" type="password" autocomplete="current-password" required minlength="6" placeholder="Sua senha"></div><p id="login-error" class="error-text" role="alert">${escapeHtml(message)}</p><button id="login-submit" class="button button-primary button-block" type="submit">Entrar</button></form><button id="reset-password" class="text-button" type="button">Esqueci minha senha</button></div></section>`;
  document.querySelector('#login-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = document.querySelector('#login-submit'); const error = document.querySelector('#login-error');
    button.disabled = true; button.textContent = 'Entrando...'; error.textContent = '';
    try { await login(document.querySelector('#email').value, document.querySelector('#password').value); }
    catch (e) { error.textContent = errorText(e.code || e.message); button.disabled = false; button.textContent = 'Entrar'; }
  });
  document.querySelector('#reset-password').addEventListener('click', async () => {
    const email = document.querySelector('#email').value.trim();
    if (!email) { showMessage('Recuperar senha', 'Digite seu e-mail no campo acima e tente novamente.'); return; }
    try { await resetPassword(email); showMessage('E-mail enviado', 'Se o endereço estiver cadastrado, você receberá instruções para redefinir a senha.'); }
    catch (e) { showMessage('Não foi possível enviar', errorText(e.code || e.message)); }
  });
}

function escapeHtml(value='') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const money = value => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value || 0);

async function renderDashboard(user) {
  app.innerHTML = `<div class="dashboard"><aside id="sidebar" class="sidebar"><div class="side-brand"><span class="brand-mark">M</span><div><strong>Morena Lingerie</strong><small>Gestão de revendas</small></div></div><div class="nav-label">Menu principal</div><nav class="nav-list"><button class="nav-item active"><span class="nav-icon">⌂</span>Visão geral</button><button class="nav-item" data-section="customers"><span class="nav-icon">♙</span>Clientes</button><button class="nav-item" data-section="products"><span class="nav-icon">◇</span>Produtos e estoque</button><button class="nav-item" data-section="sales"><span class="nav-icon">▤</span>Vendas</button><button class="nav-item" data-section="finance"><span class="nav-icon">＄</span>Financeiro</button><button class="nav-item" data-section="reports"><span class="nav-icon">▥</span>Relatórios</button></nav><div class="sidebar-bottom"><div class="user-row">${escapeHtml(user.email || 'Proprietária')}<small>Sessão protegida</small></div><button id="logout" class="nav-item"><span class="nav-icon">↪</span>Sair da conta</button></div></aside><main class="content"><header class="topbar"><button id="mobile-menu" class="mobile-menu" aria-label="Abrir menu">☰</button><div class="topbar-main"><h1>Visão geral</h1><p>Acompanhe o resumo da sua revenda.</p></div><span class="period-chip">● Este mês</span></header><div id="dashboard-content"><p class="muted">Carregando dados do Firestore...</p></div></main></div>`;
  document.querySelector('#logout').addEventListener('click', async () => { try { await logout(); } catch(e) { showMessage('Erro ao sair', errorText(e.message)); } });
  document.querySelector('#mobile-menu').addEventListener('click', () => document.querySelector('#sidebar').classList.toggle('open'));
  document.querySelectorAll('.nav-item[data-section]').forEach(button => button.addEventListener('click', () => showMessage('Módulo em próxima etapa', 'Esta área será implementada e conectada ao Firestore nas próximas etapas do projeto.')));
  try {
    const d = await loadDashboard(user.uid);
    const metric = (label,value,icon,note='Dados atualizados do Firestore') => `<article class="metric-card"><div class="metric-top"><span>${label}</span><span class="metric-icon">${icon}</span></div><p class="metric-value">${value}</p><div class="metric-note">${note}</div></article>`;
    const recent = d.recentSales.length ? `<div>${d.recentSales.map(s => `<div class="sale-row"><span>Venda ${escapeHtml(s.number || s.id.slice(0,8))}</span><strong>${money(s.total)}</strong></div>`).join('')}</div>` : '<div class="empty-state"><div class="empty-icon">♡</div>Nenhuma venda registrada ainda.</div>';
    document.querySelector('#dashboard-content').innerHTML = `<div class="metric-grid">${metric('Vendas do mês',money(d.monthSales),'↗')}${metric('Comissão gerada',money(d.commissionGenerated),'✧','Percentual registrado nas vendas')}${metric('Comissão recebida',money(d.commissionReceived),'✓')}${metric('Valores a receber',money(d.receivable),'◷')}${metric('Clientes',d.customerCount,'♙','Cadastrados')}${metric('Produtos',d.productCount,'◇','No catálogo')}${metric('Estoque baixo',d.lowStockCount,'!','Produtos no limite de alerta')}${metric('Vendas no período',money(d.totalSales),'▤','Total histórico')}</div><div class="panel-grid"><section class="panel"><h2>Vendas recentes</h2><p class="muted" style="font-size:12px">Últimas vendas encontradas</p>${recent}</section><section class="panel"><h2>Resumo de comissões</h2><div class="empty-state"><div><strong>${money(Math.max(0,d.commissionGenerated-d.commissionReceived))}</strong><br>Comissão pendente registrada</div></div></section></div><div class="notice">Painel conectado às coleções do Firestore da sua conta. Cadastros, vendas e gráficos serão adicionados nas etapas seguintes.</div>`;
  } catch (e) {
    document.querySelector('#dashboard-content').innerHTML = `<div class="notice">Não foi possível carregar os dados do Firestore. Confira as regras de acesso, a conexão e a configuração do Firebase.<br><button id="retry-dashboard" class="text-button">Tentar novamente</button></div>`;
    document.querySelector('#retry-dashboard').addEventListener('click', () => renderDashboard(user));
  }
}

observeSession((user, error) => {
  if (error) { renderLogin(errorText(error.message)); return; }
  if (user) renderDashboard(user); else renderLogin();
});
