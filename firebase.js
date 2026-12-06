// Firebase Web SDK modular (v10). O firebaseConfig abaixo continua sendo o do projeto Morena Lingerie.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyAI2vb_745bx_ptb1NT7MqGrH6Njol8mRE',
  authDomain: 'morena-lingerie-gestao.firebaseapp.com',
  projectId: 'morena-lingerie-gestao',
  storageBucket: 'morena-lingerie-gestao.firebasestorage.app',
  messagingSenderId: '650398114460',
  appId: '1:650398114460:web:b36baf3e37f6b0837d4359'
};

const placeholders = Object.values(firebaseConfig).some(value => String(value).includes('COLE_AQUI') || String(value).includes('SEU_'));
if (placeholders) console.warn('Firebase não configurado: preencha firebaseConfig em firebase.js conforme o Firebase Console.');

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// O IndexedDB preserva leituras e gravações pendentes entre sessões e abas.
// Se o navegador bloquear IndexedDB, o app continua com o cache padrão em memória.
let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (error) {
  console.warn('Cache offline persistente indisponível; usando cache em memória.', error);
  db = getFirestore(app);
}

export { db };
export const firebaseConfigured = !placeholders;
