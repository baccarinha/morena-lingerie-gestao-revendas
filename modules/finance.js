import { db } from '../firebase.js';
import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const COMMISSION_RATE = 0.30;
const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
const numeric = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const keyOf = value => String(value || '').trim().toLocaleLowerCase('pt-BR');
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const dateLabel = value => value?.toDate?.().toLocaleDateString('pt-BR') || '—';
const financeDocId = campaignKey => encodeURIComponent(campaignKey || 'sem-campanha');

export async function renderFinance(uid, container) {
  const base = `users/${uid}`;
  const salesRef = collection(db, `${base}/product_sales`);
  const movementsRef = collection(db, `${base}/stock_movements`);
  const productsRef = collection(db, `${base}/products`);
  const financeRef = collection(db, `${base}/campaign_finance`);

  container.innerHTML = '<div class="panel empty-state">Carregando financeiro...</div>';

  try {
    const [salesSnapshot, movementsSnapshot, productsSnapshot, financeSnapshot] = await Promise.all([
      getDocs(salesRef), getDocs(movementsRef), getDocs(productsRef), getDocs(financeRef)
    ]);
    const sales = salesSnapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .filter(item => !['cancelled', 'canceled', 'cancelado', 'cancelada'].includes(String(item.status || '').toLowerCase()));
    const movements = movementsSnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    const products = productsSnapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
    const extras = new Map(financeSnapshot.docs.map(item => [keyOf(item.data().campaign), { id: item.id, ...item.data() }]));

    const productOptions = products.length
      ? products.map(product => `<option value="${safe(product.id)}">${safe(product.code || '—')} — ${safe(product.name)}</option>`).join('')
      : '';

    container.innerHTML = `
      <section class="panel finance-intro"><div><h2>Financeiro por campanha</h2><p class="muted">A comissão é calculada sobre o valor líquido vendido: vendas menos devoluções, com 30% mais o extra informado em cada campanha.</p></div></section>
      <section class="panel finance-entry-panel">
        <div class="product-panel-heading"><div><h2>Registrar ocorrência da campanha</h2><p class="muted">Devoluções voltam ao estoque. Perdas e roubos são registrados sem nova baixa, pois a saída da campanha já foi descontada do estoque.</p></div></div>
        <form id="finance-movement-form" class="finance-movement-form">
          <label class="field"><span>Produto *</span><select name="productId" required><option value="">${products.length ? 'Selecione o produto' : 'Cadastre um produto primeiro'}</option>${productOptions}</select></label>
          <label class="field"><span>Campanha *</span><input name="campaign" required maxlength="100" placeholder="Digite o nome da campanha"></label>
          <label class="field"><span>Tipo de ocorrência *</span><select name="kind" required><option value="return">Retornado para a loja</option><option value="loss">Perdido</option><option value="theft">Roubado</option></select></label>
          <label class="field"><span>Quantidade *</span><input name="quantity" type="number" min="1" step="1" value="1" required></label>
          <p id="finance-entry-error" class="error-text" role="alert"></p>
          <button id="finance-entry-submit" class="button button-primary" type="submit" ${products.length ? '' : 'disabled'}>Registrar ocorrência</button>
        </form>
      </section>
      <div id="finance-report"><div class="panel empty-state">Calculando resumo...</div></div>`;

    const report = container.querySelector('#finance-report');
    const form = container.querySelector('#finance-movement-form');
    const formError = container.querySelector('#finance-entry-error');
    const submit = container.querySelector('#finance-entry-submit');

    const campaignStats = new Map();
    const getStats = (campaign, label = campaign) => {
      const key = keyOf(campaign) || 'sem-campanha';
      if (!campaignStats.has(key)) campaignStats.set(key, { key, label: label || 'Sem campanha', sold: 0, returned: 0, losses: 0, grossValue: 0, returnedValue: 0, extra: 0, soldByProduct: new Map(), returnedByProduct: new Map() });
      return campaignStats.get(key);
    };
    for (const sale of sales) {
      const row = getStats(sale.campaign, sale.campaign || 'Sem campanha');
      row.sold += numeric(sale.quantity);
      row.grossValue += numeric(sale.total);
      const productKey = sale.productId || sale.productCode || sale.productName || 'produto';
      const productSales = row.soldByProduct.get(productKey) || { quantity: 0, value: 0 };
      productSales.quantity += numeric(sale.quantity);
      productSales.value += numeric(sale.total);
      row.soldByProduct.set(productKey, productSales);
    }
    for (const movement of movements) {
      const kind = String(movement.type || '').toLowerCase();
      if (!['campaign_return', 'campaign_loss', 'campaign_theft'].includes(kind)) continue;
      const row = getStats(movement.campaign, movement.campaign || 'Sem campanha');
      const quantity = numeric(movement.quantity) || Math.abs(numeric(movement.quantityDelta));
      if (kind === 'campaign_return') {
        row.returned += quantity;
        const productKey = movement.productId || movement.productCode || movement.productName || 'produto';
        row.returnedByProduct.set(productKey, (row.returnedByProduct.get(productKey) || 0) + quantity);
      } else {
        row.losses += quantity;
      }
    }
    for (const row of campaignStats.values()) {
      for (const [productKey, returnQuantity] of row.returnedByProduct) {
        const soldProduct = row.soldByProduct.get(productKey);
        if (!soldProduct || soldProduct.quantity <= 0) continue;
        const refundedQuantity = Math.min(returnQuantity, soldProduct.quantity);
        row.returnedValue += refundedQuantity * (soldProduct.value / soldProduct.quantity);
      }
    }
    for (const [key, extra] of extras) {
      if (key) getStats(extra.campaign, extra.campaign || 'Sem campanha').extra = numeric(extra.extraAmount);
    }

    const stats = [...campaignStats.values()].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
    const soldQty = stats.reduce((sum, item) => sum + item.sold, 0);
    const returnedQty = stats.reduce((sum, item) => sum + item.returned, 0);
    const lossesQty = stats.reduce((sum, item) => sum + item.losses, 0);
    const netAmount = stats.reduce((sum, item) => sum + Math.max(0, item.grossValue - item.returnedValue), 0);
    const commissionTotal = stats.reduce((sum, item) => sum + Math.max(0, item.grossValue - item.returnedValue) * COMMISSION_RATE + item.extra, 0);
    const table = stats.length ? `<div class="sales-table-wrap"><table class="sales-table finance-table"><thead><tr><th>Campanha</th><th>Peças vendidas</th><th>Perdidas/roubadas</th><th>Retornadas</th><th>Valor líquido</th><th>Comissão 30%</th><th>Extra editável</th><th>Comissão + extra</th></tr></thead><tbody>
      ${stats.map(item => {
        const net = Math.max(0, item.grossValue - item.returnedValue);
        const commission = net * COMMISSION_RATE;
        return `<tr><td><strong>${safe(item.label)}</strong></td><td>${item.sold}</td><td>${item.losses}</td><td>${item.returned}</td><td>${money(net)}<small>Bruto ${money(item.grossValue)} · devolvido ${money(item.returnedValue)}</small></td><td>${money(commission)}</td><td><div class="finance-extra-control"><span>R$</span><input type="number" min="0" step="0.01" value="${item.extra.toFixed(2)}" aria-label="Valor extra da campanha ${safe(item.label)}" data-extra-campaign="${safe(item.key)}"><button class="button button-subtle" type="button" data-save-extra="${safe(item.key)}">Salvar</button></div></td><td><strong>${money(commission + item.extra)}</strong></td></tr>`;
      }).join('')}
      </tbody></table></div>` : '<div class="empty-state">Ainda não há vendas ou ocorrências de campanha para resumir.</div>';

    report.innerHTML = `
      <div class="sales-summary-grid finance-summary-grid">
        <article class="metric-card"><div class="metric-top"><span>Valor líquido das campanhas</span><span class="metric-icon">＄</span></div><p class="metric-value">${money(netAmount)}</p><div class="metric-note">Vendas menos devoluções</div></article>
        <article class="metric-card"><div class="metric-top"><span>Comissão + extras</span><span class="metric-icon">✧</span></div><p class="metric-value">${money(commissionTotal)}</p><div class="metric-note">30% do líquido + extras salvos</div></article>
        <article class="metric-card"><div class="metric-top"><span>Peças vendidas</span><span class="metric-icon">◈</span></div><p class="metric-value">${soldQty}</p><div class="metric-note">Quantidade registrada como venda</div></article>
        <article class="metric-card"><div class="metric-top"><span>Perdidas ou roubadas</span><span class="metric-icon">!</span></div><p class="metric-value">${lossesQty}</p><div class="metric-note">Somadas em todas as campanhas</div></article>
        <article class="metric-card"><div class="metric-top"><span>Retornadas à loja</span><span class="metric-icon">↩</span></div><p class="metric-value">${returnedQty}</p><div class="metric-note">Somadas em todas as campanhas</div></article>
      </div>
      <section class="panel sales-report-panel"><h2>Fechamento por campanha</h2><p class="muted">O extra é salvo separadamente para cada campanha. A comissão total corresponde a 30% do valor líquido mais esse extra.</p>${table}</section>`;

    report.querySelectorAll('[data-save-extra]').forEach(button => button.addEventListener('click', async () => {
      const key = button.dataset.saveExtra;
      const input = report.querySelector(`[data-extra-campaign="${CSS.escape(key)}"]`);
      const amount = Number(input?.value);
      if (!Number.isFinite(amount) || amount < 0) {
        input?.focus();
        alert('Informe um valor extra válido, igual ou maior que zero.');
        return;
      }
      button.disabled = true;
      const previous = button.textContent;
      button.textContent = 'Salvando...';
      try {
        const row = stats.find(item => item.key === key);
        await setDoc(doc(db, `${base}/campaign_finance/${financeDocId(key)}`), {
          campaign: row?.label || key,
          extraAmount: amount,
          updatedAt: serverTimestamp()
        }, { merge: true });
        if (row) row.extra = amount;
        const nextCommission = stats.reduce((sum, item) => sum + Math.max(0, item.grossValue - item.returnedValue) * COMMISSION_RATE + item.extra, 0);
        const metricValue = report.querySelector('.finance-summary-grid .metric-card:nth-child(2) .metric-value');
        if (metricValue) metricValue.textContent = money(nextCommission);
        const tr = button.closest('tr');
        const totalCell = tr?.lastElementChild?.querySelector('strong');
        if (totalCell && row) totalCell.textContent = money(Math.max(0, row.grossValue - row.returnedValue) * COMMISSION_RATE + amount);
        button.textContent = 'Salvo';
        setTimeout(() => {
          if (button.isConnected) {
            button.textContent = previous;
            button.disabled = false;
          }
        }, 1400);
      } catch (error) {
        console.error('Erro ao salvar o extra da campanha:', error);
        alert(`Não foi possível salvar o valor extra. ${error.message || ''}`);
        button.disabled = false;
        button.textContent = previous;
      }
    }));

    form.addEventListener('submit', async event => {
      event.preventDefault();
      formError.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Registrando...';
      const values = new FormData(form);
      const productId = String(values.get('productId') || '');
      const campaign = String(values.get('campaign') || '').trim();
      const kind = String(values.get('kind') || '');
      const quantity = Number(values.get('quantity'));
      const product = products.find(item => item.id === productId);
      if (!product || !campaign || !Number.isInteger(quantity) || quantity < 1 || !['return', 'loss', 'theft'].includes(kind)) {
        formError.textContent = 'Confira produto, campanha, tipo de ocorrência e quantidade inteira.';
        submit.disabled = false;
        submit.textContent = 'Registrar ocorrência';
        return;
      }
      const productRef = doc(productsRef, productId);
      const movementRef = doc(movementsRef);
      const movementType = kind === 'return' ? 'campaign_return' : kind === 'loss' ? 'campaign_loss' : 'campaign_theft';
      try {
        await runTransaction(db, async transaction => {
          const productSnapshot = await transaction.get(productRef);
          if (!productSnapshot.exists()) throw new Error('O produto não foi encontrado. Atualize a página e tente novamente.');
          const current = productSnapshot.data();
          const currentStock = numeric(current.quantity);
          const updatedStock = kind === 'return' ? currentStock + quantity : currentStock;
          if (kind === 'return') transaction.update(productRef, { quantity: updatedStock, updatedAt: serverTimestamp() });
          transaction.set(movementRef, {
            type: movementType,
            productId,
            productCode: current.code || product.code || '',
            productName: current.name || product.name || '',
            campaign,
            quantity,
            unitPrice: numeric(current.price) || numeric(product.price),
            quantityDelta: kind === 'return' ? quantity : 0,
            quantityBefore: currentStock,
            quantityAfter: updatedStock,
            createdAt: serverTimestamp()
          });
        });
        await renderFinance(uid, container);
      } catch (error) {
        console.error('Erro ao registrar ocorrência da campanha:', error);
        formError.textContent = error.code === 'permission-denied'
          ? 'Acesso negado. Confira as regras do Firestore e tente novamente.'
          : error.message || 'Não foi possível registrar a ocorrência.';
        submit.disabled = false;
        submit.textContent = 'Registrar ocorrência';
      }
    });
  } catch (error) {
    console.error('Erro ao carregar o financeiro:', error);
    container.innerHTML = `<div class="notice">Não foi possível carregar o Financeiro. Confira as regras do Firestore.<br>${safe(error.message)}</div>`;
  }
}
