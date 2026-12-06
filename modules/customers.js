import { db } from '../firebase.js';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const normalizeSearch = value => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .trim();

export async function renderCustomers(uid, container, onBack) {
  const customersRef = collection(db, `users/${uid}/customers`);
  let customers = [];
  let editingId = null;

  container.innerHTML = `
    <div class="customer-toolbar">
      <label class="customer-search">
        <span aria-hidden="true">⌕</span>
        <input id="customer-search" type="search" placeholder="Buscar por nome ou WhatsApp" aria-label="Buscar clientes">
      </label>
      <button id="customer-add" class="button button-primary" type="button">＋ Adicionar cliente</button>
    </div>
    <section id="customer-form-panel" class="panel customer-form-panel" hidden>
      <div class="customer-form-heading">
        <h2 id="customer-form-title">Novo cliente</h2>
        <button id="customer-cancel" class="text-button" type="button">Cancelar</button>
      </div>
      <form id="customer-form" class="customer-form">
        <label class="field"><span>Nome *</span><input name="name" required maxlength="120" autocomplete="name"></label>
        <label class="field"><span>WhatsApp</span><input name="whatsapp" type="tel" maxlength="30"></label>
        <label class="field customer-address"><span>Endereço (opcional)</span><input name="address" maxlength="240" autocomplete="street-address"></label>
        <label class="field customer-notes"><span>Observações</span><textarea name="notes" rows="3" maxlength="1000"></textarea></label>
        <p id="customer-form-error" class="error-text" role="alert"></p>
        <button id="customer-save" class="button button-primary" type="submit">Salvar cliente</button>
      </form>
    </section>
    <section class="panel customer-list-panel">
      <div class="customer-list-heading"><div><h2>Clientes cadastrados</h2><p id="customer-count" class="muted">Carregando...</p></div></div>
      <div id="customer-list" class="customer-list"><div class="empty-state">Carregando clientes...</div></div>
    </section>`;

  const formPanel = container.querySelector('#customer-form-panel');
  const form = container.querySelector('#customer-form');
  const list = container.querySelector('#customer-list');
  const search = container.querySelector('#customer-search');
  const count = container.querySelector('#customer-count');
  const error = container.querySelector('#customer-form-error');
  const saveButton = container.querySelector('#customer-save');

  function showForm(customer = null) {
    editingId = customer?.id ?? null;
    form.reset();
    error.textContent = '';
    container.querySelector('#customer-form-title').textContent = customer ? 'Editar cliente' : 'Novo cliente';
    saveButton.textContent = customer ? 'Salvar alterações' : 'Salvar cliente';
    if (customer) {
      for (const key of ['name', 'whatsapp', 'address', 'notes']) {
        form.elements[key].value = customer[key] || '';
      }
    }
    formPanel.hidden = false;
    form.elements.name.focus();
    formPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderList() {
    const term = normalizeSearch(search.value);
    const words = term.split(/\s+/).filter(Boolean);
    const digits = String(search.value || '').replace(/\D/g, '');
    const shown = customers.filter(customer => {
      if (!term) return true;
      const nameWords = normalizeSearch(customer.name).split(/\s+/).filter(Boolean);
      const nameMatches = words.length > 0 && words.every(queryWord =>
        nameWords.some(nameWord => nameWord.startsWith(queryWord))
      );
      const phoneDigits = String(customer.whatsapp || '').replace(/\D/g, '');
      const phoneMatches = digits.length > 0 && phoneDigits.includes(digits);
      return nameMatches || phoneMatches;
    });
    count.textContent = `${customers.length} ${customers.length === 1 ? 'cliente cadastrado' : 'clientes cadastrados'}`;
    if (!shown.length) {
      list.innerHTML = `<div class="empty-state">${customers.length ? 'Nenhum cliente corresponde à busca.' : 'Nenhum cliente cadastrado ainda. Use “Adicionar cliente” para começar.'}</div>`;
      return;
    }
    list.innerHTML = shown.map(customer => `
      <article class="customer-row">
        <div class="customer-info">
          <strong>${safe(customer.name)}</strong>
          <span>${safe(customer.whatsapp || 'WhatsApp não informado')}</span>
          ${customer.address ? `<small>${safe(customer.address)}</small>` : ''}
          ${customer.notes ? `<small class="customer-notes-text">${safe(customer.notes)}</small>` : ''}
        </div>
        <div class="customer-actions">
          <button class="button button-subtle" type="button" data-edit="${safe(customer.id)}">Editar</button>
          <button class="button button-danger" type="button" data-delete="${safe(customer.id)}">Excluir</button>
        </div>
      </article>`).join('');

    list.querySelectorAll('[data-edit]').forEach(button => button.addEventListener('click', () => {
      const customer = customers.find(item => item.id === button.dataset.edit);
      if (customer) showForm(customer);
    }));
    list.querySelectorAll('[data-delete]').forEach(button => button.addEventListener('click', async () => {
      const customer = customers.find(item => item.id === button.dataset.delete);
      if (!customer || !confirm(`Deseja excluir o cadastro de “${customer.name}”?`)) return;
      button.disabled = true;
      try {
        await deleteDoc(doc(db, `users/${uid}/customers`, customer.id));
        customers = customers.filter(item => item.id !== customer.id);
        renderList();
      } catch (e) {
        button.disabled = false;
        alert(`Não foi possível excluir o cliente. ${e.message || 'Confira as regras do Firestore.'}`);
      }
    }));
  }

  async function loadCustomers() {
    list.innerHTML = '<div class="empty-state">Carregando clientes...</div>';
    try {
      const snapshot = await getDocs(customersRef);
      customers = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      renderList();
    } catch (e) {
      count.textContent = 'Não foi possível acessar a lista';
      list.innerHTML = '<div class="empty-state">Falha ao carregar clientes. Verifique sua conexão e as regras do Firestore.</div>';
      console.error('Erro ao carregar clientes:', e);
    }
  }

  container.querySelector('#customer-add').addEventListener('click', () => showForm());
  container.querySelector('#customer-cancel').addEventListener('click', () => {
    formPanel.hidden = true;
    editingId = null;
  });
  search.addEventListener('input', renderList);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.textContent = '';
    saveButton.disabled = true;
    saveButton.textContent = 'Salvando...';
    const values = new FormData(form);
    const data = {
      name: String(values.get('name') || '').trim(),
      whatsapp: String(values.get('whatsapp') || '').trim(),
      address: String(values.get('address') || '').trim(),
      notes: String(values.get('notes') || '').trim(),
      updatedAt: serverTimestamp()
    };
    try {
      if (!data.name) throw new Error('Informe o nome do cliente.');
      if (editingId) {
        const customerId = editingId;
        await updateDoc(doc(db, `users/${uid}/customers`, customerId), data);
        customers = customers.map(customer => customer.id === customerId
          ? { ...customer, ...data }
          : customer);
        customers.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      } else {
        const createdAt = serverTimestamp();
        const newCustomer = await addDoc(customersRef, { ...data, createdAt });
        customers.push({ id: newCustomer.id, ...data, createdAt });
        customers.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      }
      formPanel.hidden = true;
      editingId = null;
      form.reset();
      renderList();
    } catch (e) {
      error.textContent = e.code === 'permission-denied'
        ? 'Acesso negado pelo Firestore. Confira as regras de segurança do banco.'
        : (e.message || 'Não foi possível salvar. Tente novamente.');
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = editingId ? 'Salvar alterações' : 'Salvar cliente';
    }
  });

  await loadCustomers();
}
