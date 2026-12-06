import { db } from '../firebase.js';
import { collection, getDocs } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
const numberValue = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const normalize = value => String(value || '').trim().toLocaleLowerCase('pt-BR');
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const campaignDocId = campaignKey => encodeURIComponent(campaignKey || 'sem-campanha');
const accountDocId = (campaignKey, customerKey) => encodeURIComponent(`${campaignKey}::${customerKey}`);

function dateInputKey(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 10);
  if (value?.toDate) {
    const date = value.toDate();
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }
  return '';
}

function formatDate(value) {
  const date = value?.toDate?.() || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)))
    : (value ? new Date(value) : null));
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('pt-BR') : 'Sem data';
}

function currentDateKey() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function paymentStatus(account, deadline) {
  const paidAt = account?.isPaid === false ? '' : dateInputKey(account?.paidAt);
  if (paidAt) {
    if (!deadline) return 'Pago - prazo não definido';
    return paidAt <= deadline ? 'Pago em dia' : 'Pago atrasado';
  }
  if (!deadline) return 'Prazo não definido';
  return currentDateKey() <= deadline ? 'Não pago - dentro do prazo' : 'Em atraso - não pagou';
}

function pdfSafe(value) {
  return String(value ?? '').replace(/[^\x20-\xFF]/g, '?').replace(/\s+/g, ' ').trim();
}

function slug(value) {
  return String(value || 'relatorio').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'relatorio';
}

export async function renderReports(uid, container) {
  const base = `users/${uid}`;
  container.innerHTML = `
    <section class="panel reports-filter-panel">
      <div><h2>Histórico por cliente e campanha</h2><p class="muted">Escolha uma campanha e um cliente para consultar e baixar o histórico individual em PDF.</p></div>
      <div class="reports-filters">
        <label class="field"><span>Campanha</span><select id="report-campaign"><option value="">Carregando campanhas...</option></select></label>
        <label class="field"><span>Cliente</span><select id="report-customer" disabled><option value="">Selecione uma campanha primeiro</option></select></label>
      </div>
      <button id="report-download" class="button button-primary" type="button" disabled>Baixar histórico em PDF</button>
      <p id="report-error" class="error-text" role="alert"></p>
    </section>
    <div id="report-preview"><div class="panel empty-state">Carregando histórico...</div></div>`;

  const campaignSelect = container.querySelector('#report-campaign');
  const customerSelect = container.querySelector('#report-customer');
  const downloadButton = container.querySelector('#report-download');
  const errorNode = container.querySelector('#report-error');
  const preview = container.querySelector('#report-preview');
  let sales = [];
  let campaigns = new Map();
  let customersByCampaign = new Map();
  let financeRecords = new Map();
  let accounts = new Map();
  let selectedRows = [];
  let selectedCustomer = null;
  let selectedCampaign = '';

  const setCustomers = (campaignKey, selected = '') => {
    const customers = customersByCampaign.get(campaignKey) || new Map();
    customerSelect.innerHTML = '<option value="">Selecione um cliente</option>' + [...customers.values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map(customer => `<option value="${safe(customer.key)}">${safe(customer.name)}</option>`).join('');
    customerSelect.disabled = customers.size === 0;
    if ([...customers.keys()].includes(selected)) customerSelect.value = selected;
  };

  const renderPreview = () => {
    const campaignKey = campaignSelect.value;
    const customerKey = customerSelect.value;
    selectedCampaign = campaignKey;
    selectedCustomer = customersByCampaign.get(campaignKey)?.get(customerKey) || null;
    selectedRows = selectedCustomer
      ? sales.filter(row => normalize(row.campaign) === campaignKey
        && String(row.customerId || normalize(row.customerName) || 'cliente') === customerKey)
        .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0))
      : [];
    downloadButton.disabled = !selectedRows.length;

    if (!selectedCustomer || !selectedRows.length) {
      preview.innerHTML = '<div class="panel empty-state">Selecione a campanha e o cliente para visualizar o histórico.</div>';
      return;
    }

    const totalPieces = selectedRows.reduce((sum, row) => sum + numberValue(row.quantity), 0);
    const totalValue = selectedRows.reduce((sum, row) => sum + numberValue(row.total), 0);
    const financeRecord = financeRecords.get(campaignKey);
    const deadline = dateInputKey(financeRecord?.dueDate);
    const account = accounts.get(accountDocId(campaignKey, customerKey));
    const status = paymentStatus(account, deadline);
    const statusClass = status === 'Pago em dia' ? 'status-paid'
      : status.includes('atras') ? 'status-late'
        : status.includes('prazo não definido') ? 'status-no-deadline' : 'status-pending';
    const rows = selectedRows.map(row => `<tr>
      <td>${safe(formatDate(row.createdAt))}</td><td>${safe(row.productCode || '—')}</td>
      <td><strong>${safe(row.productName || 'Produto')}</strong></td><td>${safe(row.productCategory || '—')}</td>
      <td>${numberValue(row.quantity)}</td><td>${money(row.unitPrice)}</td><td>${money(row.total)}</td>
    </tr>`).join('');

    preview.innerHTML = `
      <section class="panel reports-preview-panel">
        <div class="reports-preview-heading"><div><h2>${safe(selectedCustomer.name)}</h2><p class="muted">Campanha: ${safe(campaigns.get(campaignKey) || campaignKey)}</p></div>
          <span class="payment-status ${statusClass}">${safe(status)}</span>
        </div>
        <div class="reports-summary-row"><span>Prazo: <strong>${deadline ? safe(new Date(`${deadline}T00:00:00`).toLocaleDateString('pt-BR')) : 'Não definido'}</strong></span><span>Data do pagamento: <strong>${account?.isPaid !== false && account?.paidAt ? safe(formatDate(account.paidAt)) : 'Não registrado'}</strong></span><span>Peças: <strong>${totalPieces}</strong></span><span>Total: <strong>${money(totalValue)}</strong></span></div>
        <div class="sales-table-wrap"><table class="sales-table reports-history-table"><thead><tr><th>Data</th><th>Código</th><th>Produto</th><th>Categoria</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>`;
  };

  try {
    const [salesSnapshot, financeSnapshot, accountSnapshot] = await Promise.all([
      getDocs(collection(db, `${base}/product_sales`)),
      getDocs(collection(db, `${base}/campaign_finance`)),
      getDocs(collection(db, `${base}/campaign_customer_accounts`))
    ]);
    sales = salesSnapshot.docs.map(item => ({ id: item.id, ...item.data() }))
      .filter(item => !['cancelled', 'canceled', 'cancelado', 'cancelada'].includes(String(item.status || '').toLowerCase()));
    financeRecords = new Map(financeSnapshot.docs.map(item => [normalize(item.data().campaign), item.data()]));
    accounts = new Map(accountSnapshot.docs.map(item => [item.id, item.data()]));

    for (const sale of sales) {
      const campaignKey = normalize(sale.campaign) || 'sem-campanha';
      if (!campaigns.has(campaignKey)) campaigns.set(campaignKey, sale.campaign || 'Sem campanha');
      if (!customersByCampaign.has(campaignKey)) customersByCampaign.set(campaignKey, new Map());
      const customerKey = String(sale.customerId || normalize(sale.customerName) || 'cliente');
      const list = customersByCampaign.get(campaignKey);
      if (!list.has(customerKey)) list.set(customerKey, {
        key: customerKey,
        id: sale.customerId || '',
        name: sale.customerName || 'Cliente'
      });
    }

    campaignSelect.innerHTML = '<option value="">Selecione uma campanha</option>' + [...campaigns.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
      .map(([key, label]) => `<option value="${safe(key)}">${safe(label)}</option>`).join('');
    preview.innerHTML = sales.length
      ? '<div class="panel empty-state">Selecione a campanha e o cliente para visualizar o histórico.</div>'
      : '<div class="panel empty-state">Ainda não há vendas registradas para gerar relatórios.</div>';

    campaignSelect.addEventListener('change', () => {
      setCustomers(campaignSelect.value);
      renderPreview();
    });
    customerSelect.addEventListener('change', renderPreview);

    downloadButton.addEventListener('click', async () => {
      if (!selectedCustomer || !selectedRows.length) return;
      downloadButton.disabled = true;
      downloadButton.textContent = 'Preparando PDF...';
      errorNode.textContent = '';
      try {
        const { jsPDF } = await import('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm');
        const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        const campaignLabel = campaigns.get(selectedCampaign) || selectedCampaign;
        const financeRecord = financeRecords.get(selectedCampaign);
        const deadline = dateInputKey(financeRecord?.dueDate);
        const account = accounts.get(accountDocId(selectedCampaign, selectedCustomer.key));
        const status = paymentStatus(account, deadline);
        const totalPieces = selectedRows.reduce((sum, row) => sum + numberValue(row.quantity), 0);
        const totalValue = selectedRows.reduce((sum, row) => sum + numberValue(row.total), 0);
        const pageWidth = pdf.internal.pageSize.getWidth();
        const margin = 14;
        const cols = [
          { title: 'Data', width: 25 }, { title: 'Código', width: 25 }, { title: 'Produto', width: 72 },
          { title: 'Categoria', width: 37 }, { title: 'Qtd.', width: 14 }, { title: 'Unitário', width: 34 },
          { title: 'Total', width: pageWidth - margin * 2 - 207 }
        ];
        const xPositions = [];
        let x = margin;
        for (const col of cols) { xPositions.push(x); x += col.width; }

        const drawHeader = () => {
          pdf.setFillColor(168, 79, 121);
          pdf.rect(margin, 52, pageWidth - margin * 2, 8, 'F');
          pdf.setTextColor(255, 255, 255);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          cols.forEach((col, index) => pdf.text(pdfSafe(col.title), xPositions[index] + 1.5, 57.2));
          pdf.setTextColor(55, 45, 53);
          pdf.setFont('helvetica', 'normal');
        };

        pdf.setProperties({ title: `Histórico de ${selectedCustomer.name} - ${campaignLabel}`, subject: 'Histórico de compras por cliente e campanha', author: 'Morena Lingerie' });
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(17);
        pdf.setTextColor(91, 48, 70);
        pdf.text('Morena Lingerie - Histórico da campanha', margin, 17);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(11);
        pdf.setTextColor(55, 45, 53);
        pdf.text(`Cliente: ${pdfSafe(selectedCustomer.name)}`, margin, 26);
        pdf.text(`Campanha: ${pdfSafe(campaignLabel)}`, margin, 33);
        pdf.text(`Prazo: ${deadline ? formatDate(deadline) : 'Não definido'}  |  Situação: ${pdfSafe(status)}`, margin, 40);
        pdf.text(`Data do pagamento: ${account?.isPaid !== false && account?.paidAt ? formatDate(account.paidAt) : 'Não registrado'}`, margin, 47);
        drawHeader();

        let y = 65;
        pdf.setFontSize(8);
        for (const sale of selectedRows) {
          const values = [
            formatDate(sale.createdAt), sale.productCode || '—', sale.productName || 'Produto',
            sale.productCategory || '—', String(numberValue(sale.quantity)), money(sale.unitPrice), money(sale.total)
          ].map(pdfSafe);
          const wrapped = values.map((value, index) => pdf.splitTextToSize(value, cols[index].width - 3));
          const lineCount = Math.max(...wrapped.map(lines => lines.length));
          const rowHeight = Math.max(8, lineCount * 4 + 3);
          if (y + rowHeight > 190) {
            pdf.addPage();
            drawHeader();
            y = 65;
          }
          pdf.setDrawColor(230, 220, 226);
          pdf.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
          wrapped.forEach((lines, index) => pdf.text(lines, xPositions[index] + 1.5, y + 4.5));
          y += rowHeight;
        }
        if (y + 17 > 196) { pdf.addPage(); y = 20; }
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.text(`Total de peças: ${totalPieces}`, margin, y + 9);
        pdf.text(`Total da compra: ${money(totalValue)}`, margin + 70, y + 9);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.text(`Gerado em ${new Date().toLocaleString('pt-BR')}`, pageWidth - margin - 55, 201);

        pdf.save(`historico-${slug(selectedCustomer.name)}-${slug(campaignLabel)}.pdf`);
      } catch (error) {
        console.error('Erro ao gerar PDF:', error);
        errorNode.textContent = 'Não foi possível gerar o PDF. Verifique sua conexão e tente novamente.';
      } finally {
        downloadButton.disabled = !selectedRows.length;
        downloadButton.textContent = 'Baixar histórico em PDF';
      }
    });
  } catch (error) {
    console.error('Erro ao carregar relatórios:', error);
    preview.innerHTML = `<div class="notice">Não foi possível carregar o histórico. Confira as regras do Firestore.<br>${safe(error.message)}</div>`;
    campaignSelect.innerHTML = '<option value="">Não foi possível carregar campanhas</option>';
  }
}
