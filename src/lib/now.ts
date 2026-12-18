/** Horloge isolée dans une fonction : les pages serveur ont besoin de « maintenant » à chaque requête (échéances, retards). */
export const nowMs = () => Date.now();
