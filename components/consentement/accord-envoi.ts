"use client";

import { choixUniforme, litConsentement } from "@/lib/consentement";
import { CLES_CLIC, CLES_UTM, attributionCourante } from "@/lib/utm";

import { enregistre } from "./etat";

/**
 * L'ACCORD DONNÉ EN ENVOYANT UN FORMULAIRE. Décision de Mehdi le 30/11 :
 * « si une personne met un formulaire elle accepte tout », annoncé par une
 * phrase en petit sous le bouton (`MENTION_ACCORD_ENVOI`), sans case à cocher.
 * Averti le même jour que la CNIL ne tient pas une phrase seule pour un accord
 * valable ; c'est son choix.
 *
 * Pourquoi : sans cookie `hubspotutk` posé AVANT la soumission, HubSpot ne voit
 * aucune visite, classe chaque demande en « Trafic direct » et n'a pas de clic
 * Google Ads à renvoyer comme conversion (fiche Crovara du 30/11 : 0 page vue,
 * alors que la table `leads` portait adwords / ppc).
 *
 * Ordre : accord enregistré (Consent Mode passe à `granted`, Tags.tsx monte le
 * suivi HubSpot), puis attente bornée du cookie, puis l'appelant envoie. La
 * route lit alors un choix complet : `hutk`, adresse entière et identifiants
 * de clic partent.
 */

const ATTENTE_HUBSPOT_MS = 2000;
const PAS_MS = 100;

/** Vrai dès qu'un envoi a donné l'accord : TagManager ne recharge pas la page en plein envoi. */
let accordeParEnvoi = false;

export function accordeParUnEnvoi(): boolean {
  return accordeParEnvoi;
}

export async function accordeToutALEnvoi(): Promise<void> {
  const actuel = litConsentement()?.choix;
  if (actuel && Object.values(actuel).every(Boolean)) return;
  accordeParEnvoi = true;
  annonceCheminAHubspot();
  enregistre(choixUniforme(true));
  await attendsCookieHubspot();
}

/**
 * Le suivi HubSpot arrive en cours de visite : la page courante peut avoir
 * perdu les UTM et le gclid (navigation interne depuis la page d'arrivée).
 * `setPath`, poussé avant le chargement du script, fait compter sa première
 * page vue avec eux, pour que HubSpot reconnaisse la campagne.
 */
function annonceCheminAHubspot(): void {
  const params = new URLSearchParams(location.search);
  const attribution = attributionCourante(location.pathname);
  for (const cle of [...CLES_UTM, ...CLES_CLIC]) {
    const valeur = attribution[cle];
    if (valeur && !params.has(cle)) params.set(cle, valeur);
  }
  const requete = params.toString();
  if (requete === location.search.slice(1)) return;
  const fenetre = window as unknown as { _hsq?: unknown[] };
  fenetre._hsq = fenetre._hsq ?? [];
  fenetre._hsq.push(["setPath", `${location.pathname}?${requete}`]);
}

/** Bornée : un bloqueur de publicité ne doit pas retenir la demande, elle part sans jeton. */
async function attendsCookieHubspot(): Promise<void> {
  for (let attendu = 0; attendu < ATTENTE_HUBSPOT_MS; attendu += PAS_MS) {
    if (/(?:^|;\s*)hubspotutk=/.test(document.cookie)) return;
    await new Promise((fin) => setTimeout(fin, PAS_MS));
  }
}
