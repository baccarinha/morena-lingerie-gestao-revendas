import { db } from '../firebase.js';
import { collection, getDocs } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
const numberValue = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const campaignKey = value => String(value || '').trim().toLocaleLowerCase('pt-BR');
const dateLabel = value => value?.toDate?.().toLocaleDateString('pt-BR') || '—';

function summarizeBy(rows, keyFn, labelFn) {
  const result = new Map();
  for (const row of rows) {
    const key = keyFn(row) || 'unknown';
    const item = result.get(key) || {
      key,
      label: labelFn(row) || 'Não informado',
      quantity: 0,
      total: 0,
      customers: new Set(),
      products: new Set(),
      campaigns: new Set()
    };
    item.quantity += numberValue(row.quantity);
    item.total += numberValue(row.total);
    if (row.customerId) item.customers.add(row.customerId);
    if (row.productId || row.productName) item.products.add(row.productId || row.productName);
    if (row.campaign) item.campaigns.add(row.campaign);
    result.set(key, item);
  }
  return [...result.values()].sort((a, b) => b.quantity - a.quantity || b.total - a.total || a.label.localeCompare(b.label, 'pt-BR'));
}

export async function renderSales(uid, container) {
  container.innerHTML = `
    <section class="panel sales-filter-panel">
      <div class="sales-filter-heading"><div><h2>Filtrar vendas</h2><p class="muted">Escolha uma campanha, um cliente ou os dois.</p></div></div>
      <div class="sales-filters">
        <label class="field"><span>Campanha</span><select id="sales-campaign-filter"><option value="">Todas as campanhas</option></select></label>
        <label class="field"><span>Cliente</span><select id="sales-customer-filter"><option value="">Todos os clientes</option></select></label>
      </div>
    </section>
    <div id="sales-report"><div class="panel empty-state">Carregando vendas...</div></div>`;

  const campaignSelect = container.querySelector('#sales-campaign-filter');
  const customerSelect = container.querySelector('#sales-customer-filter');
  const report = container.querySelector('#sales-report');
  let rows = [];

  function renderReport() {
    const campaignFilter = campaignSelect.value;
    const customerFilter = customerSelect.value;
    const filtered = rows.filter(row =>
      (!campaignFilter || campaignKey(row.campaign) === campaignFilter)
      && (!customerFilter || row.customerId === customerFilter)
    );
    const pieces = filtered.reduce((sum, row) => sum + numberValue(row.quantity), 0);
    const spent = filtered.reduce((sum, row) => sum + numberValue(row.total), 0);
    const customerCount = new Set(filtered.map(row => row.customerId).filter(Boolean)).size;
    const productCount = new Set(filtered.map(row => row.productId || row.productName)).size;
    const categories = summarizeBy(filtered, row => row.productCategory || 'sem-categoria', row => row.productCategory || 'Sem categoria');
    const products = summarizeBy(filtered, row => row.productId || row.productCode || row.productName, row => row.productName || row.productCode || 'Produto');
    const customerTotals = summarizeBy(filtered, row => row.customerId || row.customerName, row => row.customerName || 'Cliente');
    const campaignTotals = summarizeBy(filtered, row => campaignKey(row.campaign), row => row.campaign || 'Sem campanha');
    const topCategory = categories[0];

    const productTable = products.length ? `
      <div class="sales-table-wrap"><table class="sales-table"><thead><tr><th>Produto</th><th>Categoria</th><th>Campanha(s)</th><th>Peças</th><th>Total</th></tr></thead><tbody>
      ${products.map(product => {
        const relatedRows = filtered.filter(row => (row.productId || row.productCode || row.productName) === product.key);
        const cats = [...new Set(relatedRows.map(row => row.productCategory || 'Sem categoria'))].join(', ');
        const campaigns = [...new Set(relatedRows.map(row => row.campaign || 'Sem campanha'))].join(', ');
        return `<tr><td><strong>${safe(product.label)}</strong><small>${safe(relatedRows[0]?.productCode || '')}</small></td><td>${safe(cats)}</td><td>${safe(campaigns)}</td><td>${product.quantity}</td><td>${money(product.total)}</td></tr>`;
      }).join('')}
      </tbody></table></div>` : '<div class="empty-state">Nenhum produto encontrado para esta seleção.</div>';

    const categoriesList = categories.length ? `<div class="sales-ranking">${categories.map((category, index) => `
      <div class="sales-ranking-row"><span class="sales-rank-number">${index + 1}</span><strong>${safe(category.label)}</strong><span>${category.quantity} peça(s)</span></div>`).join('')}</div>` : '<div class="empty-state">Não há categorias nos registros selecionados.</div>';

    const customersList = customerTotals.length ? `<div class="sales-table-wrap"><table class="sales-table"><thead><tr><th>Cliente</th><th>Produtos diferentes</th><th>Peças</th><th>Valor gasto</th></tr></thead><tbody>
      ${customerTotals.map(customer => `<tr><td><strong>${safe(customer.label)}</strong></td><td>${customer.products.size}</td><td>${customer.quantity}</td><td><strong>${money(customer.total)}</strong></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty-state">Nenhum gasto registrado para esta seleção.</div>';

    const campaignsList = campaignTotals.length ? `<div class="sales-table-wrap"><table class="sales-table"><thead><tr><th>Campanha</th><th>Clientes</th><th>Peças vendidas</th><th>Valor vendido</th></tr></thead><tbody>
      ${campaignTotals.map(campaign => `<tr><td><strong>${safe(campaign.label)}</strong></td><td>${campaign.customers.size}</td><td>${campaign.quantity}</td><td>${money(campaign.total)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty-state">Nenhuma campanha com vendas registrada.</div>';

    const detailList = [...filtered].sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).slice(0, 50);
    const history = detailList.length ? `<div class="sales-history-list">${detailList.map(row => `
      <article class="sales-history-row">
        <div><strong>${safe(row.productName || row.productCode || 'Produto')}</strong><small>${safe(row.productCode || '')}${row.productCategory ? ` · ${safe(row.productCategory)}` : ''}</small></div>
        <div><span>${safe(row.customerName || 'Cliente')}</span><small>${safe(row.campaign || 'Sem campanha')}</small></div>
        <div><span>${numberValue(row.quantity)} peça(s)</span><small>${dateLabel(row.createdAt)}</small></div>
        <strong>${money(row.total)}</strong>
      </article>`).join('')}</div>` : '<div class="empty-state">As vendas registradas em Produtos e Estoque aparecerão aqui.</div>';

    report.innerHTML = `
      <div class="sales-summary-grid">
        <article class="metric-card"><div class="metric-top"><span>Peças vendidas</span><span class="metric-icon">◈</span></div><p class="metric-value">${pieces}</p><div class="metric-note">Na seleção atual</div></article>
        <article class="metric-card"><div class="metric-top"><span>Valor gasto</span><span class="metric-icon">＄</span></div><p class="metric-value">${money(spent)}</p><div class="metric-note">Total dos itens selecionados</div></article>
        <article class="metric-card"><div class="metric-top"><span>Clientes</span><span class="metric-icon">♙</span></div><p class="metric-value">${customerCount}</p><div class="metric-note">Com compras registradas</div></article>
        <article class="metric-card"><div class="metric-top"><span>Produtos diferentes</span><span class="metric-icon">◇</span></div><p class="metric-value">${productCount}</p><div class="metric-note">Na seleção atual</div></article>
        <article class="metric-card sales-top-category"><div class="metric-top"><span>Categoria mais procurada</span><span class="metric-icon">☆</span></div><p class="metric-value">${safe(topCategory?.label || '—')}</p><div class="metric-note">${topCategory ? `${topCategory.quantity} peça(s) nesta seleção` : 'Sem registros'}</div></article>
      </div>
      <section class="panel sales-report-panel"><h2>Produtos comprados</h2><p class="muted">Quantidades e valores por produto para os filtros escolhidos.</p>${productTable}</section>
      <section class="panel sales-report-panel"><h2>Categorias mais procuradas</h2><p class="muted">Classificadas pela quantidade de peças vendidas.</p>${categoriesList}</section>
      <section class="panel sales-report-panel"><h2>Valor gasto por cliente</h2><p class="muted">O total muda conforme a campanha e o cliente selecionados.</p>${customersList}</section>
      <section class="panel sales-report-panel"><h2>Resumo por campanha</h2><p class="muted">Peças, clientes e valor vendido em cada campanha dentro do filtro atual.</p>${campaignsList}</section>
      <section class="panel sales-report-panel"><h2>Histórico detalhado</h2><p class="muted">Mostrando até 50 registros mais recentes nesta seleção.</p>${history}</section>`;
  }

  try {
    const base = `users/${uid}`;
    const [salesSnapshot, productsSnapshot] = await Promise.all([
      getDocs(collection(db, `${base}/product_sales`)),
      getDocs(collection(db, `${base}/products`))
    ]);
    const productCategory = new Map(productsSnapshot.docs.map(document => [document.id, document.data().category || '']));
    rows = salesSnapshot.docs.map(document => {
      const sale = document.data();
      return {
        id: document.id,
        ...sale,
        campaign: String(sale.campaign || '').trim(),
        quantity: numberValue(sale.quantity),
        total: numberValue(sale.total),
        productCategory: sale.productCategory || productCategory.get(sale.productId) || 'Sem categoria'
      };
    }).filter(sale => !['cancelled', 'canceled', 'cancelado', 'cancelada'].includes(String(sale.status || '').toLowerCase()));

    const campaigns = new Map();
    for (const sale of rows) {
      const key = campaignKey(sale.campaign);
      if (key && !campaigns.has(key)) campaigns.set(key, sale.campaign);
    }
    campaignSelect.innerHTML = '<option value="">Todas as campanhas</option>' + [...campaigns.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
      .map(([key, label]) => `<option value="${safe(key)}">${safe(label)}</option>`).join('');

    const customers = new Map();
    for (const sale of rows) {
      const key = sale.customerId || sale.customerName;
      if (key && !customers.has(key)) customers.set(key, sale.customerName || 'Cliente');
    }
    customerSelect.innerHTML = '<option value="">Todos os clientes</option>' + [...customers.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
      .map(([key, label]) => `<option value="${safe(key)}">${safe(label)}</option>`).join('');

    campaignSelect.addEventListener('change', renderReport);
    customerSelect.addEventListener('change', renderReport);
    renderReport();
  } catch (error) {
    console.error('Erro ao carregar vendas:', error);
    report.innerHTML = `<div class="notice">Não foi possível carregar as vendas. Confira as regras do Firestore e tente novamente.<br>${safe(error.message)}</div>`;
  }
}
