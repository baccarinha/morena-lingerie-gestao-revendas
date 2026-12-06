import { auth, firebaseConfigured } from '../firebase.js';
import { onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

export function observeSession(callback) {
  if (!firebaseConfigured) { callback(null, new Error('Configure o Firebase em firebase.js antes de entrar.')); return () => {}; }
  return onAuthStateChanged(auth, user => callback(user, null), error => callback(null, error));
}

export async function login(email, password) {
  if (!firebaseConfigured) throw new Error('Configure o Firebase em firebase.js antes de entrar.');
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function resetPassword(email) {
  if (!firebaseConfigured) throw new Error('Configure o Firebase em firebase.js antes de recuperar a senha.');
  return sendPasswordResetEmail(auth, email.trim());
}

export async function logout() {
  return signOut(auth);
}
