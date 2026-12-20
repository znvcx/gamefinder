// Contrôle parental : classification ESRB des jeux (la seule que RAWG fournit).
const ESRB = { everyone: 0, 'everyone-10-plus': 10, teen: 13, mature: 17, 'adults-only': 18 };
export const AGE_CHOICES = [6, 10, 13, 16];

/**
 * Le jeu convient-il à un compte limité à maxAge ans ? Sans classification, seuls les jeux familiaux
 * et éducatifs passent : dans le doute, on écarte.
 */
export function ageAllowed(d, maxAge) {
  if (maxAge === null || maxAge === undefined) return true;
  if (d.adult) return false;
  const age = ESRB[d.esrb];
  if (age !== undefined) return age <= maxAge;
  return d.genres.some((g) => g === 'family' || g === 'educational');
}
export const isLimited = (user) => user?.max_age !== null && user?.max_age !== undefined;
export const forAge = (list, user) => (isLimited(user) ? list.filter((c) => ageAllowed(c, user.max_age)) : list);
