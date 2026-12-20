# Contribuer

- `npm run mock` lance l'application avec un faux RAWG et un faux CheapShark : aucune clé n'est nécessaire.
- `npm test` doit passer. Une correction de bug vient si possible avec un test.
- Pas d'étape de compilation, pas de nouvelle dépendance sans bonne raison.
- L'interface est en français, au tutoiement, sans tiret cadratin.
- Tout ce qui vient de l'extérieur (RAWG, CheapShark, réponse d'un modèle, saisie) est validé côté serveur et échappé avant affichage (`esc()`).
- Chaque commit ajoute un résumé non technique à la page « Change Logs », et tout réglage paramétrable est déclaré dans `src/services/config-schema.js` : voir `CLAUDE.md`.
