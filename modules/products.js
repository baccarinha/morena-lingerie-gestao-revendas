import { db } from '../firebase.js';
import { getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

const storage = getStorage(getApp());
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const numberValue = value => {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
};

function getErrorMessage(error) {
  if (error.code === 'permission-denied') return 'Acesso negado. Confira as regras do Firestore e do Firebase Storage.';
  if (error.code === 'storage/unauthorized') return 'O Firebase Storage recusou a foto. Publique as regras de Storage incluídas no pacote.';
  return error.message || 'Não foi possível concluir. Tente novamente.';
}

async function uploadProductImage(uid, productId, file) {
  if (!file) return null;
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) throw new Error('Escolha uma imagem JPG, PNG ou WebP.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('A foto deve ter no máximo 5 MB.');
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const imagePath = `users/${uid}/products/${productId}/${crypto.randomUUID()}.${extension}`;
  const imageRef = ref(storage, imagePath);
  await uploadBytes(imageRef, file, { contentType: file.type });
  return { imagePath, imageURL: await getDownloadURL(imageRef) };
}

async function deleteImage(imagePath) {
  if (!imagePath) return;
  try {
    await deleteObject(ref(storage, imagePath));
  } catch (error) {
    if (error.code !== 'storage/object-not-found') throw error;
  }
}

export async function renderProducts(uid, container) {
  const base = `users/${uid}`;
  const productsRef = collection(db, `${base}/products`);
  const customersRef = collection(db, `${base}/customers`);
  const saleRecordsRef = collection(db, `${base}/product_sales`);
  const saleItemsRef = collection(db, `${base}/sale_items`);
  const stockMovementsRef = collection(db, `${base}/stock_movements`);
  let products = [];
  let customers = [];
  let saleRecords = [];
  let editingProductId = null;

  container.innerHTML = `
    <section class="panel product-editor-panel">
      <div class="product-panel-heading">
        <div><h2>Cadastro de produto</h2><p class="muted">Informe código, nome, foto e estoque.</p></div>
        <button id="product-toggle-form" class="button button-primary" type="button">＋ Novo produto</button>
      </div>
      <form id="product-form" class="product-form" hidden>
        <label class="field"><span>Código do produto *</span><input name="code" required maxlength="50" autocomplete="off"></label>
        <label class="field"><span>Nome do produto *</span><input name="name" required maxlength="120"></label>
        <label class="field"><span>Preço de venda (R$) *</span><input name="price" type="number" min="0.01" step="0.01" required></label>
        <label class="field"><span>Quantidade em estoque *</span><input name="quantity" type="number" min="0" step="1" required value="0"></label>
        <label class="field product-photo-field"><span>Foto (JPG, PNG ou WebP, até 5 MB)</span><input id="product-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <div id="product-photo-preview" class="product-photo-preview" hidden></div>
        <label class="field"><span>Categoria (opcional)</span><input name="category" maxlength="80"></label>
        <label class="field product-description"><span>Descrição (opcional)</span><textarea name="description" rows="2" maxlength="500"></textarea></label>
        <p id="product-form-error" class="error-text" role="alert"></p>
        <div class="product-form-actions"><button id="product-cancel" class="button button-subtle" type="button">Cancelar</button><button id="product-save" class="button button-primary" type="submit">Salvar produto</button></div>
      </form>
    </section>

    <section class="panel product-list-panel">
      <div class="product-panel-heading"><div><h2>Produtos e estoque</h2><p id="product-count" class="muted">Carregando produtos...</p></div>
        <label class="product-search"><span>⌕</span><input id="product-search" type="search" aria-label="Buscar produtos" placeholder="Buscar por código ou nome"></label>
      </div>
      <div id="product-list" class="product-grid"><div class="empty-state">Carregando produtos...</div></div>
    </section>

    <section class="panel product-sale-panel">
      <div class="product-panel-heading"><div><h2>Registrar saída / venda</h2><p class="muted">Escolha o cliente e digite o nome da campanha.</p></div></div>
      <form id="product-sale-form" class="product-sale-form">
        <label class="field"><span>Produto *</span><select name="productId" id="sale-product" required><option value="">Carregando...</option></select></label>
        <label class="field"><span>Cliente *</span><select name="customerId" id="sale-customer" required><option value="">Carregando...</option></select></label>
        <label class="field"><span>Campanha *</span><input name="campaign" required maxlength="100" placeholder="Ex.: Natal 2026"></label>
        <label class="field"><span>Quantidade *</span><input name="quantity" type="number" min="1" step="1" required value="1"></label>
        <p id="sale-stock-hint" class="sale-stock-hint" aria-live="polite"></p>
        <p id="product-sale-error" class="error-text" role="alert"></p>
        <button id="product-sale-submit" class="button button-primary" type="submit">Registrar e baixar do estoque</button>
      </form>
      <div class="product-sale-history"><h3>Saídas recentes</h3><div id="product-sale-list"><div class="empty-state">Carregando saídas...</div></div></div>
    </section>`;

  const productForm = container.querySelector('#product-form');
  const productFormError = container.querySelector('#product-form-error');
  const productPhotoInput = container.querySelector('#product-photo');
  const photoPreview = container.querySelector('#product-photo-preview');
  const productsList = container.querySelector('#product-list');
  const productsCount = container.querySelector('#product-count');
  const productSearch = container.querySelector('#product-search');
  const saleForm = container.querySelector('#product-sale-form');
  const saleProductSelect = container.querySelector('#sale-product');
  const saleCustomerSelect = container.querySelector('#sale-customer');
  const saleHint = container.querySelector('#sale-stock-hint');
  const saleError = container.querySelector('#product-sale-error');
  const saleSubmit = container.querySelector('#product-sale-submit');

  function showProductForm(product = null) {
    editingProductId = product?.id || null;
    productForm.reset();
    productFormError.textContent = '';
    productForm.elements.code.value = product?.code || '';
    productForm.elements.name.value = product?.name || '';
    productForm.elements.price.value = product?.price ?? '';
    productForm.elements.quantity.value = product?.quantity ?? 0;
    productForm.elements.category.value = product?.category || '';
    productForm.elements.description.value = product?.description || '';
    container.querySelector('#product-save').textContent = product ? 'Salvar alterações' : 'Salvar produto';
    const heading = container.querySelector('.product-editor-panel h2');
    heading.textContent = product ? 'Editar produto' : 'Cadastro de produto';
    if (product?.photoURL) {
      photoPreview.innerHTML = `<img src="${safe(product.photoURL)}" alt="Foto atual do produto"><span>Foto atual — envie outra para substituir</span>`;
      photoPreview.hidden = false;
    } else {
      photoPreview.innerHTML = '';
      photoPreview.hidden = true;
    }
    productForm.hidden = false;
    productForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderProductsList() {
    const searchTerm = productSearch.value.trim().toLocaleLowerCase('pt-BR');
    const filtered = products.filter(product =>
      [product.code, product.name, product.category].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(searchTerm))
    );
    productsCount.textContent = `${products.length} ${products.length === 1 ? 'produto cadastrado' : 'produtos cadastrados'}`;
    if (!filtered.length) {
      productsList.innerHTML = `<div class="empty-state">${products.length ? 'Nenhum produto encontrado.' : 'Nenhum produto cadastrado. Use “Novo produto” para começar.'}</div>`;
      return;
    }
    productsList.innerHTML = filtered.map(product => `
      <article class="product-card">
        <div class="product-image">${product.photoURL ? `<img src="${safe(product.photoURL)}" alt="${safe(product.name)}" loading="lazy">` : '<span>Sem foto</span>'}</div>
        <div class="product-card-body">
          <small>Código: ${safe(product.code || '—')}</small>
          <h3>${safe(product.name)}</h3>
          <p class="product-stock">Estoque: <strong>${numberValue(product.quantity)}</strong> peça(s)</p>
          <p class="product-price">${money(product.price)}</p>
          ${product.category ? `<p class="muted product-category">${safe(product.category)}</p>` : ''}
          <div class="product-actions">
            <button class="button button-subtle" type="button" data-product-edit="${safe(product.id)}">Editar</button>
            <button class="button button-danger" type="button" data-product-delete="${safe(product.id)}">Excluir</button>
          </div>
        </div>
      </article>`).join('');

    productsList.querySelectorAll('[data-product-edit]').forEach(button => button.addEventListener('click', () => {
      const product = products.find(item => item.id === button.dataset.productEdit);
      if (product) showProductForm(product);
    }));
    productsList.querySelectorAll('[data-product-delete]').forEach(button => button.addEventListener('click', async () => {
      const product = products.find(item => item.id === button.dataset.productDelete);
      if (!product) return;
      if (numberValue(product.quantity) > 0) {
        alert('Este produto ainda tem peças em estoque. Registre a saída ou ajuste o estoque para zero antes de excluir.');
        return;
      }
      if (!confirm(`Excluir o produto “${product.name}”?`)) return;
      button.disabled = true;
      try {
        if (product.photoPath) await deleteImage(product.photoPath);
        await deleteDoc(doc(productsRef, product.id));
        products = products.filter(item => item.id !== product.id);
        renderProductsList();
        refreshProductSelect();
      } catch (error) {
        button.disabled = false;
        alert(`Não foi possível excluir o produto. ${getErrorMessage(error)}`);
      }
    }));
  }

  function refreshProductSelect() {
    const previous = saleProductSelect.value;
    const availableProducts = products.filter(product => numberValue(product.quantity) > 0);
    saleProductSelect.innerHTML = '<option value="">Selecione um produto</option>' + availableProducts.map(product =>
      `<option value="${safe(product.id)}">${safe(product.code)} — ${safe(product.name)} (estoque: ${numberValue(product.quantity)})</option>`
    ).join('');
    if (availableProducts.some(product => product.id === previous)) saleProductSelect.value = previous;
    updateSaleHint();
  }

  function refreshCustomerSelect() {
    const placeholder = customers.length ? 'Selecione um cliente' : 'Cadastre primeiro um cliente';
    saleCustomerSelect.innerHTML = `<option value="">${placeholder}</option>` + customers.map(customer =>
      `<option value="${safe(customer.id)}">${safe(customer.name)}${customer.whatsapp ? ` — ${safe(customer.whatsapp)}` : ''}</option>`
    ).join('');
  }

  function updateSaleHint() {
    const product = products.find(item => item.id === saleProductSelect.value);
    saleHint.textContent = product
      ? `Disponível: ${numberValue(product.quantity)} peça(s) · ${money(product.price)} por peça`
      : '';
  }

  function renderSaleHistory() {
    const history = container.querySelector('#product-sale-list');
    const recent = [...saleRecords].sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).slice(0, 10);
    history.innerHTML = recent.length ? recent.map(sale => `
      <article class="product-sale-row">
        <div><strong>${safe(sale.productName)}</strong><small>${safe(sale.productCode)} · ${numberValue(sale.quantity)} peça(s)</small></div>
        <div><span>${safe(sale.customerName)}</span><small>Campanha: ${safe(sale.campaign)}</small></div>
        <div><span>${safe(sale.createdAt?.toDate?.().toLocaleDateString('pt-BR') || 'Agora')}</span><small>${money(sale.total)}</small></div>
      </article>`).join('') : '<div class="empty-state">Nenhuma saída registrada ainda.</div>';
  }

  productSearch.addEventListener('input', renderProductsList);
  saleProductSelect.addEventListener('change', updateSaleHint);
  container.querySelector('#product-toggle-form').addEventListener('click', () => showProductForm());
  container.querySelector('#product-cancel').addEventListener('click', () => {
    productForm.hidden = true;
    editingProductId = null;
    container.querySelector('.product-editor-panel h2').textContent = 'Cadastro de produto';
  });
  productPhotoInput.addEventListener('change', () => {
    const file = productPhotoInput.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      productFormError.textContent = 'Escolha uma imagem JPG, PNG ou WebP de até 5 MB.';
      productPhotoInput.value = '';
      return;
    }
    photoPreview.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="Prévia da foto escolhida"><span>Prévia da foto selecionada</span>`;
    photoPreview.hidden = false;
    productFormError.textContent = '';
  });

  productForm.addEventListener('submit', async event => {
    event.preventDefault();
    productFormError.textContent = '';
    const submit = container.querySelector('#product-save');
    submit.disabled = true;
    submit.textContent = 'Salvando...';
    const values = new FormData(productForm);
    const code = String(values.get('code') || '').trim();
    const name = String(values.get('name') || '').trim();
    const price = Number(values.get('price'));
    const quantity = Number(values.get('quantity'));
    const file = productPhotoInput.files?.[0] || null;
    if (!code || !name || !Number.isFinite(price) || price <= 0 || !Number.isInteger(quantity) || quantity < 0) {
      productFormError.textContent = 'Confira código, nome, preço maior que zero e quantidade inteira igual ou maior que zero.';
      submit.disabled = false;
      submit.textContent = editingProductId ? 'Salvar alterações' : 'Salvar produto';
      return;
    }

    let uploadedImage = null;
    let oldPhotoPath = '';
    try {
      const isEditing = Boolean(editingProductId);
      const productId = editingProductId || doc(productsRef).id;
      const productRef = doc(productsRef, productId);
      const existing = products.find(item => item.id === productId);
      oldPhotoPath = existing?.photoPath || '';
      if (file) uploadedImage = await uploadProductImage(uid, productId, file);
      const updatedProduct = {
        code,
        name,
        price,
        quantity,
        category: String(values.get('category') || '').trim(),
        description: String(values.get('description') || '').trim(),
        photoURL: uploadedImage?.imageURL || existing?.photoURL || '',
        photoPath: uploadedImage?.imagePath || existing?.photoPath || '',
        updatedAt: serverTimestamp()
      };
      const movementRef = doc(stockMovementsRef);

      await runTransaction(db, async transaction => {
        let oldQuantity = 0;
        if (isEditing) {
          const snapshot = await transaction.get(productRef);
          if (!snapshot.exists()) throw new Error('O produto não existe mais. Atualize a página e tente novamente.');
          oldQuantity = numberValue(snapshot.data().quantity);
          transaction.update(productRef, updatedProduct);
        } else {
          transaction.set(productRef, { ...updatedProduct, createdAt: serverTimestamp() });
        }
        const delta = quantity - oldQuantity;
        if (delta !== 0) {
          transaction.set(movementRef, {
            type: isEditing ? 'manual_adjustment' : 'initial_stock',
            productId,
            productCode: code,
            productName: name,
            quantityDelta: delta,
            quantityBefore: oldQuantity,
            quantityAfter: quantity,
            createdAt: serverTimestamp()
          });
        }
      });

      if (uploadedImage && oldPhotoPath && oldPhotoPath !== uploadedImage.imagePath) {
        try { await deleteImage(oldPhotoPath); } catch (error) { console.warn('A foto antiga não pôde ser removida:', error); }
      }
      if (isEditing) products = products.map(item => item.id === productId ? { ...item, ...updatedProduct } : item);
      else products.push({ id: productId, ...updatedProduct });
      products.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      productForm.hidden = true;
      editingProductId = null;
      productForm.reset();
      photoPreview.hidden = true;
      photoPreview.innerHTML = '';
      container.querySelector('.product-editor-panel h2').textContent = 'Cadastro de produto';
      renderProductsList();
      refreshProductSelect();
    } catch (error) {
      if (uploadedImage) {
        try { await deleteImage(uploadedImage.imagePath); } catch {}
      }
      productFormError.textContent = getErrorMessage(error);
    } finally {
      submit.disabled = false;
      submit.textContent = editingProductId ? 'Salvar alterações' : 'Salvar produto';
    }
  });

  saleForm.addEventListener('submit', async event => {
    event.preventDefault();
    saleError.textContent = '';
    saleSubmit.disabled = true;
    saleSubmit.textContent = 'Registrando saída...';
    const values = new FormData(saleForm);
    const productId = String(values.get('productId') || '');
    const customerId = String(values.get('customerId') || '');
    const campaign = String(values.get('campaign') || '').trim();
    const quantity = Number(values.get('quantity'));
    const product = products.find(item => item.id === productId);
    const customer = customers.find(item => item.id === customerId);
    if (!product || !customer || !campaign || !Number.isInteger(quantity) || quantity < 1) {
      saleError.textContent = 'Selecione o produto e o cliente, informe a campanha e uma quantidade inteira válida.';
      saleSubmit.disabled = false;
      saleSubmit.textContent = 'Registrar e baixar do estoque';
      return;
    }

    const productRef = doc(productsRef, product.id);
    const productSaleRef = doc(saleRecordsRef);
    const saleItemRef = doc(saleItemsRef);
    const movementRef = doc(stockMovementsRef);
    try {
      await runTransaction(db, async transaction => {
        const productSnapshot = await transaction.get(productRef);
        if (!productSnapshot.exists()) throw new Error('Produto não encontrado. Atualize a lista e tente novamente.');
        const currentProduct = productSnapshot.data();
        const available = numberValue(currentProduct.quantity);
        if (available < quantity) throw new Error(`Estoque insuficiente. Disponível: ${available} peça(s).`);
        const unitPrice = numberValue(currentProduct.price);
        const total = unitPrice * quantity;
        const quantityAfter = available - quantity;
        const now = serverTimestamp();

        transaction.update(productRef, { quantity: quantityAfter, updatedAt: now });
        transaction.set(productSaleRef, {
          productId: product.id,
          productCode: currentProduct.code || product.code,
          productName: currentProduct.name || product.name,
          productCategory: currentProduct.category || product.category || 'Sem categoria',
          customerId: customer.id,
          customerName: customer.name,
          campaign,
          quantity,
          unitPrice,
          total,
          status: 'recorded',
          createdAt: now
        });
        transaction.set(saleItemRef, {
          saleId: productSaleRef.id,
          productId: product.id,
          productCode: currentProduct.code || product.code,
          productName: currentProduct.name || product.name,
          productCategory: currentProduct.category || product.category || 'Sem categoria',
          customerId: customer.id,
          customerName: customer.name,
          campaign,
          quantity,
          unitPrice,
          total,
          createdAt: now
        });
        transaction.set(movementRef, {
          type: 'sale',
          productId: product.id,
          productCode: currentProduct.code || product.code,
          productName: currentProduct.name || product.name,
          customerId: customer.id,
          customerName: customer.name,
          campaign,
          quantityDelta: -quantity,
          quantityBefore: available,
          quantityAfter,
          referenceId: productSaleRef.id,
          createdAt: now
        });
      });

      const createdSale = {
        id: productSaleRef.id,
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        productCategory: product.category || 'Sem categoria',
        customerId: customer.id,
        customerName: customer.name,
        campaign,
        quantity,
        total: numberValue(product.price) * quantity,
        createdAt: { toMillis: () => Date.now(), toDate: () => new Date() }
      };
      product.quantity = numberValue(product.quantity) - quantity;
      saleRecords.unshift(createdSale);
      renderProductsList();
      refreshProductSelect();
      renderSaleHistory();
      saleForm.elements.quantity.value = '1';
      saleForm.elements.campaign.value = '';
    } catch (error) {
      saleError.textContent = getErrorMessage(error);
    } finally {
      saleSubmit.disabled = false;
      saleSubmit.textContent = 'Registrar e baixar do estoque';
    }
  });

  try {
    const [productsSnapshot, customersSnapshot, salesSnapshot] = await Promise.all([
      getDocs(productsRef),
      getDocs(customersRef),
      getDocs(saleRecordsRef)
    ]);
    products = productsSnapshot.docs.map(document => ({ id: document.id, ...document.data() }))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
    customers = customersSnapshot.docs.map(document => ({ id: document.id, ...document.data() }))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
    saleRecords = salesSnapshot.docs.map(document => ({ id: document.id, ...document.data() }));
    renderProductsList();
    refreshProductSelect();
    refreshCustomerSelect();
    renderSaleHistory();
  } catch (error) {
    productsCount.textContent = 'Não foi possível carregar os dados';
    productsList.innerHTML = `<div class="empty-state">${safe(getErrorMessage(error))}</div>`;
    saleError.textContent = getErrorMessage(error);
    console.error('Erro ao carregar Produtos e Estoque:', error);
  }
}
