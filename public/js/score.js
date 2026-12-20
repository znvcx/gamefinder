// La note d'un jeu, de 1 à 10 : partagée par le serveur (profil, recherche) et le navigateur (curseur, badges).
export const MAX = 10;
export const LOVED = 9; // 9 et 10 : coups de cœur
export const LIKED = 6; // 6 à 8 : aimés
export const DISLIKED = 4; // 4 et moins : pas aimés ; 5 reste neutre

export const isRating = (v) => Number.isInteger(v) && v >= 1 && v <= MAX;
export const band = (r) => (!isRating(r) ? null : r >= LOVED ? 'loved' : r >= LIKED ? 'liked' : r <= DISLIKED ? 'disliked' : 'mixed');

const WORDS = [null, 'Pas du tout', 'Vraiment pas', 'Bof', 'Décevant', 'Moyen', 'Pas mal', 'Bien', 'Très bien', 'Excellent', 'Coup de cœur'];
export const ratingWord = (r) => WORDS[r] || '';

// Poids d'une note dans le profil : un 10 compte plus qu'un 7, un 2 éloigne plus qu'un 4.
const WEIGHTS = [0, -1.8, -1.5, -1.1, -0.6, 0, 0.5, 1, 1.4, 2, 2.3];
export const ratingWeight = (r) => (isRating(r) ? WEIGHTS[r] : 0);

/** Avis de la première version (2 coup de cœur, 1 aimé, -1 pas aimé) traduits sur 10. */
export const legacyRating = (v) => ({ 2: 9, 1: 7, '-1': 3 })[v] ?? null;
