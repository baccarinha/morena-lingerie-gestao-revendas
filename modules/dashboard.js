import { db } from '../firebase.js';
import { collection, getDocs } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };

export async function loadDashboard(uid) {
  const base = `users/${uid}`;
  const [salesSnap, customersSnap, productsSnap] = await Promise.all([
    getDocs(collection(db, `${base}/sales`)),
    getDocs(collection(db, `${base}/customers`)),
    getDocs(collection(db, `${base}/products`))
  ]);
  const sales = salesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const start = monthStart();
  const monthSales = sales.filter(s => s.createdAt?.toDate && s.createdAt.toDate() >= start && s.status !== 'cancelled');
  const sum = list => list.reduce((total, item) => total + (Number(item.total) || 0), 0);
  const commission = list => list.reduce((total, item) => total + (Number(item.commissionAmount) ?? ((Number(item.total) || 0) * (Number(item.commissionRate ?? 0.30)))), 0);
  const lowStock = productsSnap.docs.map(doc => doc.data()).filter(p => Number(p.quantity || 0) <= Number(p.lowStockThreshold ?? 2));
  const recentSales = [...sales].sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).slice(0,5);
  return {
    monthSales: sum(monthSales), totalSales: sum(sales), commissionGenerated: commission(sales),
    commissionReceived: sales.reduce((n,s) => n + (Number(s.commissionReceived) || 0), 0),
    receivable: sales.reduce((n,s) => n + Math.max(0, (Number(s.total) || 0) - (Number(s.paidAmount) || 0)), 0),
    customerCount: customersSnap.size, productCount: productsSnap.size, lowStockCount: lowStock.length, recentSales,
    formatCurrency: value => brl.format(value || 0)
  };
}
