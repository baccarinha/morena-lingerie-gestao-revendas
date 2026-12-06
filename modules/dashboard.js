import { db } from '../firebase.js';
import { collection, getDocs } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const monthStart = () => {
  const date = new Date();
  return new Date(date.getFullYear(), date.getMonth(), 1);
};

const numberFrom = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

function countEmbeddedSaleItems(sales) {
  return sales.reduce((total, sale) => {
    const itemList = Array.isArray(sale.items)
      ? sale.items
      : (Array.isArray(sale.products) ? sale.products : []);
    const itemQuantity = itemList.reduce((sum, item) => {
      return sum + numberFrom(item.quantity ?? item.qty ?? item.quantidade);
    }, 0);
    return total + itemQuantity + numberFrom(sale.piecesSold ?? sale.itemCount);
  }, 0);
}

export async function loadDashboard(uid) {
  const base = `users/${uid}`;
  const [salesSnap, customersSnap, productsSnap, saleItemsSnap] = await Promise.all([
    getDocs(collection(db, `${base}/sales`)),
    getDocs(collection(db, `${base}/customers`)),
    getDocs(collection(db, `${base}/products`)),
    getDocs(collection(db, `${base}/sale_items`))
  ]);

  const sales = salesSnap.docs.map(document => ({ id: document.id, ...document.data() }));
  const activeSales = sales.filter(sale => sale.status !== 'cancelled');
  const salesById = new Map(sales.map(sale => [sale.id, sale]));
  const start = monthStart();
  const monthSales = activeSales.filter(sale =>
    sale.createdAt?.toDate && sale.createdAt.toDate() >= start
  );
  const total = list => list.reduce((sum, item) => sum + numberFrom(item.total), 0);
  const commission = list => list.reduce((sum, item) => {
    const savedAmount = Number(item.commissionAmount);
    const amount = Number.isFinite(savedAmount)
      ? savedAmount
      : numberFrom(item.total) * numberFrom(item.commissionRate ?? 0.30);
    return sum + amount;
  }, 0);

  const saleItemLines = saleItemsSnap.docs.map(document => document.data());
  const piecesSold = saleItemLines.length
    ? saleItemLines.reduce((sum, line) => {
      const saleId = line.saleId ?? line.sale_id ?? '';
      const relatedSale = saleId ? salesById.get(saleId) : null;
      if (relatedSale?.status === 'cancelled') return sum;
      return sum + numberFrom(line.quantity ?? line.qty ?? line.quantidade);
    }, 0)
    : countEmbeddedSaleItems(activeSales);

  const lowStock = productsSnap.docs
    .map(document => document.data())
    .filter(product => numberFrom(product.quantity) <= numberFrom(product.lowStockThreshold ?? 2));
  const recentSales = [...activeSales]
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
    .slice(0, 5);

  return {
    monthSales: total(monthSales),
    totalSales: total(activeSales),
    commissionGenerated: commission(activeSales),
    commissionReceived: activeSales.reduce((sum, sale) => sum + numberFrom(sale.commissionReceived), 0),
    receivable: activeSales.reduce((sum, sale) => sum + Math.max(0, numberFrom(sale.total) - numberFrom(sale.paidAmount)), 0),
    customerCount: customersSnap.size,
    productCount: productsSnap.size,
    lowStockCount: lowStock.length,
    piecesSold,
    recentSales,
    formatCurrency: value => brl.format(value || 0)
  };
}
