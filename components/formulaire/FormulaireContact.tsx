"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type CSSProperties,
  type FormEvent,
} from "react";
import { flushSync } from "react-dom";

import { accordeToutALEnvoi } from "@/components/consentement/accord-envoi";
import { attributionCourante } from "@/lib/utm";
import { signaleConversion } from "./conversion";
import {
  DERNIERE_ETAPE,
  ETAPES,
  REQUETE_TELEPHONE,
  erreursDeLEtape,
  premiereEtapeEnErreur,
  premiereEtapeIncomplete,
} from "./etapes";
import styles from "./FormulaireContact.module.css";
import {
  CHAMP_PIEGE,
  CHAMPS_CONTACT,
  chargeUtile,
  CONTACT_VIDE,
  INDICATIFS,
  OPTIONNELS,
  aDesErreurs,
  valideContact,
  type ChampContact,
  type Contact,
  type Erreurs,
} from "./validation";

import ChampEntreprise from "./ChampEntreprise";

type Etat = "repos" | "envoi" | "succes" | "erreur";

/**
 * Événement par lequel un panneau court (« Être rappelé », héros des pages
 * génériques de la maquette) remet sa saisie à ce formulaire au lieu de la
 * perdre : `detail` porte `entreprise`, `telephone`, `email`. Seuls ces trois
 * champs sont repris, et seulement s'ils sont des chaînes non vides.
 */
export const EVENEMENT_PREREMPLIR = "migen:preremplir";

/** La saisie d'un panneau court d'une page SANS formulaire complet (les 41
    pages de /ressources/ et /preuves/, audit du 14/10), gardée le temps d'un
    aller vers /contact/ : jamais dans l'adresse, seulement dans la session. */
export const CLE_PREREMPLISSAGE = "migen:preremplir";
const PREREMPLISSABLES = ["entreprise", "telephone", "email"] as const;

interface Proprietes {
  /** Identifiant du formulaire, en slug : il sert de clé d'analyse des conversions. */
  formulaire: string;
  titre?: string;
  /** Le texte du bouton d'envoi. La maquette y répète le titre du panneau. */
  libelleEnvoi?: string;
  /**
   * « panneau » : le bouton du formulaire des panneaux en verre de la maquette
   * (héros et « 10 Appel final » des offres, relevé tpl 87 des captures) tient
   * toute la largeur, et la mention RGPD prend la place de la rangée centrée
   * qui le suit (tpl 88, vide dans la maquette). « compact », par défaut : le
   * bouton à gauche du formulaire « Décrire mon besoin » (tpl 3322). Sans
   * variante, le rendu des autres gabarits, inchangé (écart mobile compris).
   */
  variante?: "compact" | "panneau";
}

interface Champ {
  nom: ChampContact;
  libelle: string;
  type: "text" | "email" | "tel" | "zone";
  /** Valeur de `autocomplete`, pour que le navigateur remplisse sans se tromper. */
  remplissage: string;
  /** Vrai si le champ occupe les deux colonnes de la grille. */
  pleineLargeur: boolean;
}

/* Ordre, libellés et largeurs relevés dans la maquette (« Migen - Site
   final.dc.html », formulaire du héros lignes 483 à 533, formulaire de bas de
   page lignes 1171 à 1200 : les deux sont identiques). Nom et prénom sont les
   seuls champs sur une colonne, tout le reste tient les deux. */
const CHAMPS: readonly Champ[] = [
  { nom: "entreprise", libelle: "Nom de l’entreprise", type: "text", remplissage: "organization", pleineLargeur: true },
  { nom: "nom", libelle: "Nom", type: "text", remplissage: "family-name", pleineLargeur: false },
  { nom: "prenom", libelle: "Prénom", type: "text", remplissage: "given-name", pleineLargeur: false },
  { nom: "email", libelle: "Courriel", type: "email", remplissage: "email", pleineLargeur: true },
  { nom: "telephone", libelle: "Téléphone", type: "tel", remplissage: "tel", pleineLargeur: true },
  { nom: "message", libelle: "Message", type: "zone", remplissage: "off", pleineLargeur: true },
];

const ECHEC_RESEAU =
  "L'envoi n'a pas abouti. Vérifiez votre connexion et réessayez.";

/* Valeurs de la maquette, recopiées telles quelles. Déclarées au niveau du
   module : un objet de style reconstruit à chaque rendu casse la mémoïsation
   et alloue pour rien. */

const TITRE: CSSProperties = {
  font: "600 20px/1.2 var(--ft)",
  letterSpacing: "-.03em",
  gridColumn: "span 2",
  margin: 0,
};

/* Posée en ligne comme dans la maquette ; le repli mobile est dans le module. */
const GRILLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 12,
};

const ETIQUETTE: CSSProperties = {
  display: "block",
  font: "600 10.5px var(--fb)",
  letterSpacing: ".1em",
  textTransform: "uppercase",
  color: "var(--ink3)",
  marginBottom: 6,
};

const SAISIE: CSSProperties = {
  width: "100%",
  padding: "12px 14px",
  borderRadius: 12,
  border: "1px solid var(--line)",
  background: "var(--card)",
  font: "400 14.5px var(--fb)",
  color: "var(--ink)",
};

const ZONE: CSSProperties = { ...SAISIE, lineHeight: 1.5, resize: "vertical" };

/* Téléphone : la maquette met l'indicatif et le numéro dans UN SEUL cadre, la
   bordure portée par l'enveloppe et retirée des deux champs. Le focus visible
   est donc posé sur l'enveloppe par le module CSS (`:focus-within`), sinon le
   visiteur au clavier ne verrait plus où il est. */
const ENVELOPPE_TEL: CSSProperties = {
  display: "flex",
  borderRadius: 12,
  border: "1px solid var(--line)",
  background: "var(--card)",
  overflow: "hidden",
};

const INDICATIF_CHOIX: CSSProperties = {
  flex: "none",
  width: 84,
  border: "none",
  borderRight: "1px solid var(--line)",
  background: "var(--bg)",
  padding: "0 4px 0 10px",
  font: "500 12.5px var(--fb)",
  color: "var(--ink)",
};

const SAISIE_TEL: CSSProperties = {
  flex: 1,
  minWidth: 0,
  border: "none",
  padding: 12,
  background: "transparent",
  font: "400 14.5px var(--fb)",
  color: "var(--ink)",
};

/* La maquette met cette rangée en `var(--ink4)` (#a8a49d), mais elle ne
   contenait aucun texte : 2,4:1 sur blanc, sous le plancher WCAG. La mention
   RGPD est du texte à lire, donc `var(--ink2)` (5,4:1), l'encre des
   paragraphes de la maquette. */
const RANGEE_ENVOI: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
  marginTop: 4,
  gridColumn: "span 2",
  font: "400 11.5px/1.5 var(--fb)",
  color: "var(--ink2)",
  textAlign: "center",
};

const BOUTON: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "14px 24px",
  borderRadius: 999,
  border: "none",
  background: "var(--acc)",
  color: "#fff",
  font: "600 15px var(--fb)",
  cursor: "pointer",
  whiteSpace: "nowrap",
  boxShadow: "0 12px 30px -12px rgba(255,124,60,.9)",
};

/* Relevé tpl 87 : le bouton est une cellule de la grille, sur deux colonnes. */
const BOUTON_PANNEAU: CSSProperties = {
  ...BOUTON,
  gridColumn: "span 2",
  gap: 9,
  padding: "15px 26px",
};

/* Relevé tpl 88 : la rangée sous le bouton, centrée, en 11,5 px. L'encre passe
   de --ink4 à --ink2 pour la même raison que `RANGEE_ENVOI`. */
const MENTION_PANNEAU: CSSProperties = {
  gridColumn: "span 2",
  font: "400 11.5px/1.5 var(--fb)",
  color: "var(--ink2)",
  textAlign: "center",
  margin: 0,
};

const MENTION: CSSProperties = {
  gridColumn: "span 2",
  // 11 px : la taille des mentions de la maquette (notes de carte, légendes).
  // Sur deux lignes, 33 px : c'est le seul ajout au gabarit de la maquette, et
  // il est là parce que la loi l'exige au point de collecte, pas par goût.
  font: "400 11px/1.5 var(--fb)",
  color: "var(--ink2)",
  margin: 0,
};

/** Même gabarit que la mention, sans couleur : l'état la fournit. */
const ANNONCE: CSSProperties = {
  gridColumn: "span 2",
  font: "400 11.5px/1.5 var(--fb)",
  margin: 0,
};

const ERREUR: CSSProperties = {
  font: "400 11.5px/1.5 var(--fb)",
  margin: "6px 0 0",
  // `--err`, posé dans la charte, et non `text-red-700` de Tailwind : la couleur
  // d'une alerte appartient à la charte du site, pas à la palette d'un outil.
  // Mesuré à 6,54:1 sur le fond de la carte.
  color: "var(--err)",
};

const ASTERISQUE: CSSProperties = { color: "var(--acc)" };

/* LES ÉTAPES, SUR TÉLÉPHONE (voir ./etapes.ts). Rien de ce qui suit n'est rendu
   au-dessus de 880 px ni avant l'hydratation : sans JavaScript, tous les champs
   restent visibles et le formulaire part comme avant. */

/* Le dessin des libellés, l'encre en `--ink2` pour la même raison que `RANGEE_ENVOI`. */
const ETAPE_TEXTE: CSSProperties = {
  font: "600 10.5px var(--fb)",
  letterSpacing: ".1em",
  textTransform: "uppercase",
  color: "var(--ink2)",
  margin: "0 0 8px",
};

/* Barre sobre : la piste en `--line`, la jauge en orange de marque. */
const PISTE: CSSProperties = {
  height: 4,
  borderRadius: 999,
  background: "var(--line)",
  overflow: "hidden",
};

const JAUGE: CSSProperties = {
  height: "100%",
  borderRadius: 999,
  background: "var(--acc)",
  transformOrigin: "left center",
};

const NAVIGATION: CSSProperties = { gridColumn: "span 2", display: "grid", gap: 4 };

/* Le bouton orange pleine largeur de la maquette mobile v2 (dc.html L138). */
const BOUTON_SUIVANT: CSSProperties = {
  minHeight: 52,
  padding: "0 24px",
  borderRadius: 999,
  border: "none",
  background: "var(--acc)",
  color: "#fff",
  font: "600 14.5px var(--fb)",
  cursor: "pointer",
  boxShadow: "0 14px 30px -14px rgba(255,124,60,.9)",
};

/* Le lien sous le bouton de la maquette (dc.html L138), 44 px de cible au doigt. */
const RETOUR: CSSProperties = {
  minHeight: 44,
  padding: "8px 0 2px",
  border: "none",
  background: "none",
  font: "600 13px var(--fb)",
  color: "var(--ink2)",
  textAlign: "center",
  cursor: "pointer",
};

/* Le téléphone, lu par `matchMedia`. Côté serveur, et à l'hydratation, `false` :
   le HTML servi garde tous ses champs, et les étapes n'arrivent qu'ensuite. */
function abonneTelephone(rappel: () => void): () => void {
  const requete = window.matchMedia(REQUETE_TELEPHONE);
  requete.addEventListener("change", rappel);
  return () => requete.removeEventListener("change", rappel);
}
const estTelephone = () => window.matchMedia(REQUETE_TELEPHONE).matches;
const jamaisAuServeur = () => false;

/**
 * LA SUITE DE LA MENTION, DONNÉE PAR MEHDI LE 13/10, mot pour mot.
 *
 * Il avait d'abord demandé une case à cocher, puis tranché : « pas besoin du
 * consentement du coup, la phrase est déjà écrite et il accepte ». La case
 * posée dans l'après-midi est retirée, cette phrase la remplace.
 *
 * ET C'EST LE MONTAGE JURIDIQUEMENT JUSTE, pas un repli. Deux finalités
 * cohabitent ici, et elles n'appellent pas le même mécanisme :
 *
 *   1. RÉPONDRE À LA DEMANDE. La personne vient de la formuler : ce sont des
 *      mesures précontractuelles (RGPD art. 6.1.b). Aucun consentement à
 *      recueillir, une information au point de collecte suffit, et c'est la
 *      première phrase de la mention.
 *   2. LUI PROPOSER NOS PRODUITS ET SERVICES. Finalité distincte, couverte
 *      entre professionnels par l'intérêt légitime, à la condition expresse
 *      que le refus soit possible à tout moment. D'où la seconde phrase, qui
 *      porte ce droit d'opposition.
 *
 * Une case cochée de force aurait transformé le point 1 en consentement, donc
 * en quelque chose de révocable : Migen aurait dû effacer une demande que la
 * personne lui avait elle-même adressée. La mention est le bon outil.
 */
const MENTION_PROSPECTION =
  "Vos informations seront conservées et utilisées pour vous proposer nos " +
  "produits et services. Vous restez libre de vous désinscrire à tout moment.";

export function FormulaireContact({
  formulaire,
  titre,
  libelleEnvoi = "On me rappelle dans l’heure",
  variante,
}: Proprietes) {
  const [contact, setContact] = useState<Contact>(CONTACT_VIDE);
  const [erreurs, setErreurs] = useState<Erreurs>({});
  /* L'ÉTABLISSEMENT DÉSIGNÉ dans la recherche d'entreprise, ou {} si le
     visiteur a tapé un nom libre. Il remplit les cinq champs cachés que la
     maquette pose et que le portail HubSpot attend. */
  const [entreprise, setEntreprise] = useState<Record<string, string>>({});
  const [etat, setEtat] = useState<Etat>("repos");
  const [annonce, setAnnonce] = useState("");
  /* L'étape affichée sur téléphone (0, 1 ou 2, voir ./etapes.ts). Sans effet
     au-dessus de 880 px, où tous les champs restent visibles. */
  const [etape, setEtape] = useState(0);
  const enEtapes = useSyncExternalStore(abonneTelephone, estTelephone, jamaisAuServeur);
  const formulaireRef = useRef<HTMLFormElement>(null);
  const contactCourant = useRef(contact);
  const prefixe = useId();
  const panneau = variante === "panneau";

  useEffect(() => {
    contactCourant.current = contact;
  }, [contact]);

  // La saisie d'un panneau court, reprise ici (voir EVENEMENT_PREREMPLIR).
  useEffect(() => {
    function reprend(evenement: Event) {
      const detail: unknown = (evenement as CustomEvent).detail;
      if (typeof detail !== "object" || detail === null) return;
      const repris: Partial<Contact> = {};
      for (const nom of PREREMPLISSABLES) {
        const valeur = (detail as Record<string, unknown>)[nom];
        if (typeof valeur === "string" && valeur.trim()) repris[nom] = valeur.trim();
      }
      // `flushSync` : le panneau pose le curseur dans « Nom » juste après cet
      // événement. Sur téléphone, l'étape qui montre ce champ doit déjà être
      // rendue, sinon le focus tombe sur un champ masqué et se perd.
      flushSync(() => {
        setContact((precedent) => ({ ...precedent, ...repris }));
        setEtape(premiereEtapeIncomplete({ ...contactCourant.current, ...repris }));
      });
    }
    window.addEventListener(EVENEMENT_PREREMPLIR, reprend);
    // Arrivée depuis une page sans formulaire complet : la saisie attend ici.
    try {
      const garde = window.sessionStorage.getItem(CLE_PREREMPLISSAGE);
      if (garde) {
        window.sessionStorage.removeItem(CLE_PREREMPLISSAGE);
        reprend(new CustomEvent(EVENEMENT_PREREMPLIR, { detail: JSON.parse(garde) as unknown }));
        formulaireRef.current?.scrollIntoView({ block: "start" });
      }
    } catch {
      // Session indisponible ou illisible : le formulaire reste vide, rien ne casse.
    }
    return () => window.removeEventListener(EVENEMENT_PREREMPLIR, reprend);
  }, []);

  /** Le curseur au premier de ces champs, dans l'ordre du document. */
  function focalise(noms: readonly string[]) {
    const champs = [...(formulaireRef.current?.elements ?? [])] as HTMLInputElement[];
    champs.find((champ) => noms.includes(champ.name))?.focus();
  }

  /**
   * Applique `maj` (erreurs, état, annonce). Sur téléphone, l'applique tout de
   * suite avec le retour à la première étape fautive, puis pose le curseur sur
   * le premier champ en faute : le champ doit être rendu, et réactivé, avant.
   */
  function montreErreurs(maj: () => void, fautives: Erreurs) {
    const cible = enEtapes ? premiereEtapeEnErreur(fautives) : null;
    if (cible === null) {
      maj();
      return;
    }
    flushSync(() => {
      maj();
      setEtape(cible);
    });
    focalise(Object.keys(fautives));
  }

  /** « Suivant » : seuls les champs de l'étape sont jugés, par la validation partagée. */
  function suivant() {
    const fautives = erreursDeLEtape(contact, etape);
    if (aDesErreurs(fautives)) {
      flushSync(() => setErreurs((precedentes) => ({ ...precedentes, ...fautives })));
      focalise(Object.keys(fautives));
      return;
    }
    const prochaine = Math.min(etape + 1, DERNIERE_ETAPE);
    flushSync(() => setEtape(prochaine));
    focalise(ETAPES[prochaine]);
  }

  function precedent() {
    const precedente = Math.max(etape - 1, 0);
    flushSync(() => setEtape(precedente));
    focalise(ETAPES[precedente]);
  }

  // La saisie efface l'erreur du champ touché, pas celle des autres : corriger
  // un champ ne doit pas faire disparaître la liste de ce qui reste à corriger.
  function saisit(nom: ChampContact, valeur: string) {
    setContact((precedent) => ({ ...precedent, [nom]: valeur }));
    setErreurs((precedent) =>
      precedent[nom] ? { ...precedent, [nom]: undefined } : precedent,
    );
  }

  async function envoie(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();

    // Lu dans le document et non dans l'état React : le champ piège n'a pas à
    // exister dans le modèle du formulaire. Lecture avant tout `await`, le
    // formulaire pouvant être démonté entre-temps.
    const piege = new FormData(evenement.currentTarget).get(CHAMP_PIEGE);

    // Sur téléphone, la touche Entrée d'une étape qui n'est pas la dernière
    // vaut « Suivant », pas un envoi.
    if (enEtapes && etape < DERNIERE_ETAPE) {
      suivant();
      return;
    }

    const trouvees = valideContact(contact);
    if (aDesErreurs(trouvees)) {
      montreErreurs(() => {
        setErreurs(trouvees);
        setEtat("erreur");
        setAnnonce("Quelques champs demandent une correction.");
      }, trouvees);
      return;
    }

    setErreurs({});
    setEtat("envoi");
    setAnnonce("");

    try {
      await accordeToutALEnvoi();
      const reponse = await fetch("/api/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          chargeUtile({
            contact,
            formulaire,
            piege: typeof piege === "string" ? piege : "",
            etablissement: entreprise,
            attribution: attributionCourante(window.location.pathname),
            // HubSpot range la soumission sous la page vue : l'URL complète et
            // le titre ne sont connus que du navigateur.
            page: { url: window.location.href, titre: document.title },
          }),
        ),
      });

      const corps: unknown = await reponse.json().catch(() => null);
      const message = messageDuServeur(corps);

      if (!reponse.ok) {
        // Le serveur nomme le champ qu'il refuse : on l'affiche sur ce champ.
        // Sans ça, le 14/10, le visiteur ne voyait que « Quelques champs
        // demandent une correction » sans savoir lequel.
        // Sur téléphone, le formulaire revient à l'étape du champ refusé.
        const refuses = erreursDuServeur(corps);
        montreErreurs(() => {
          if (refuses) setErreurs(refuses);
          setEtat("erreur");
          setAnnonce(message ?? ECHEC_RESEAU);
        }, refuses ?? {});
        return;
      }

      setEtat("succes");
      setAnnonce(message ?? "Votre demande est bien arrivée. Nous vous rappelons.");
      setContact(CONTACT_VIDE);
      setEtape(0);

      // Après le succès seulement, et sans effet tant que la finalité
      // publicitaire n'est pas consentie : voir ./conversion.ts.
      signaleConversion({ formulaire, page: window.location.pathname });
    } catch (erreur) {
      // Panne réseau ou envoi interrompu : la demande n'est jamais partie, le
      // visiteur doit le savoir pour réessayer.
      console.error("Envoi du formulaire :", erreur);
      setEtat("erreur");
      setAnnonce(ECHEC_RESEAU);
    }
  }

  const enCours = etat === "envoi";
  /* Posé sur ce qui n'appartient pas à l'étape affichée ; le module le masque
     sous 880 px. Absent au-dessus, et avant l'hydratation. */
  const horsEtape = (visible: boolean) => (enEtapes && !visible ? "" : undefined);
  const envoiHorsEtape = horsEtape(etape === DERNIERE_ETAPE);

  return (
    <form
      ref={formulaireRef}
      data-etapes={enEtapes ? "" : undefined}
      onSubmit={envoie}
      /* `post`, ET C'EST UNE QUESTION DE VIE PRIVÉE, PAS DE STYLE.
         Un formulaire sans méthode part en GET. Tant que React est attaché,
         `envoie` intercepte et rien ne part en GET. Mais le jour où le
         JavaScript n'arrive pas (réseau coupé en cours de chargement, erreur
         dans un autre composant), le navigateur fait la soumission native, et
         en GET il écrit le nom, le courriel et le téléphone du visiteur DANS
         L'URL : barre d'adresse, historique, journaux du serveur, en-tête
         `Referer` envoyé à tout tiers de la page suivante. Mesuré le 13/10 sur
         un rendu non hydraté, l'adresse portait bien `email=...@migen.fr`.
         En `post`, la même panne envoie un corps de requête, pas une adresse. */
      method="post"
      noValidate
      /* L'écart de 36 px sous 900 px est celui des panneaux d'offre (voir le module). */
      className={variante ? `${styles.grille} ${styles.grilleMaquette}` : styles.grille}
      style={GRILLE}
    >
      {titre ? <h2 style={TITRE}>{titre}</h2> : null}

      {/* Le type de formulaire est aussi dans le document, pour que la balise
          HubSpot qui lit le DOM retrouve l'origine de la demande. Le serveur,
          lui, revalide ce qu'il reçoit : ce champ n'est pas une autorité. */}
      <input type="hidden" name="formulaire" value={formulaire} readOnly />

      {/* Champ piège. Pas `type="hidden"` ni `display:none` : les robots les
          plus simples sautent l'un et l'autre. Il est sorti du cadre visible,
          retiré du parcours clavier, masqué aux technologies d'assistance et
          exclu du remplissage automatique du navigateur, donc invisible pour
          une personne et bien présent pour un automate. Étant positionné en
          absolu, il ne consomme aucune cellule de la grille. Le serveur jette
          la demande s'il revient rempli. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor={`${prefixe}-${CHAMP_PIEGE}`}>Site web</label>
        <input
          id={`${prefixe}-${CHAMP_PIEGE}`}
          name={CHAMP_PIEGE}
          type="text"
          defaultValue=""
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      {enEtapes ? (
        <div style={{ gridColumn: "span 2" }}>
          {/* `aria-live` : le passage d'une étape à l'autre est annoncé. */}
          <p aria-live="polite" aria-atomic="true" style={ETAPE_TEXTE}>
            Étape {etape + 1} sur {ETAPES.length}
          </p>
          <div aria-hidden="true" style={PISTE}>
            <div
              className={styles.jauge}
              style={{ ...JAUGE, transform: `scaleX(${(etape + 1) / ETAPES.length})` }}
            />
          </div>
        </div>
      ) : null}

      {CHAMPS.map((champ) => {
        const identifiant = `${prefixe}-${champ.nom}`;
        const identifiantErreur = `${identifiant}-erreur`;
        const erreur = erreurs[champ.nom];
        // Déduit de la validation, jamais redit ici : c'est elle qui décide
        // quels champs sont exigés, et `required` doit dire la même chose.
        const obligatoire = !OPTIONNELS.has(champ.nom);
        const commun = {
          id: identifiant,
          name: champ.nom,
          value: contact[champ.nom],
          required: obligatoire,
          // L'astérisque est décoratif : le caractère obligatoire est porté par
          // `required` et `aria-required`, donc annoncé sans dépendre d'un signe.
          "aria-required": obligatoire ? true : undefined,
          autoComplete: champ.remplissage,
          "aria-invalid": erreur ? true : undefined,
          "aria-describedby": erreur ? identifiantErreur : undefined,
          disabled: enCours,
          className: styles.champ,
          onChange: (
            evenement: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
          ) => saisit(champ.nom, evenement.target.value),
        };

        return (
          <div
            key={champ.nom}
            data-hors-etape={horsEtape(ETAPES[etape].includes(champ.nom))}
            style={{
              gridColumn: champ.pleineLargeur ? "span 2" : undefined,
              minWidth: 0,
            }}
          >
            <label htmlFor={identifiant} style={ETIQUETTE}>
              {champ.libelle}
              {obligatoire ? (
                <span aria-hidden="true" style={ASTERISQUE}>
                  &nbsp;*
                </span>
              ) : (
                <span> (facultatif)</span>
              )}
            </label>

            {champ.nom === "entreprise" ? (
              /* LE SEUL CHAMP ADOSSÉ AU REGISTRE. Même dessin, même libellé,
                 même place : la recherche propose, elle n'impose pas, et un
                 nom libre reste acceptable. */
              <ChampEntreprise
                commun={{ ...commun, style: SAISIE }}
                valeur={contact.entreprise}
                surSaisie={(v) => saisit("entreprise", v)}
                surElection={setEntreprise}
              />
            ) : champ.type === "zone" ? (
              <textarea {...commun} rows={3} style={ZONE} />
            ) : champ.type === "tel" ? (
              <span style={ENVELOPPE_TEL} className={styles.enveloppeTel}>
                <select
                  name="indicatif"
                  value={contact.indicatif}
                  onChange={(evenement) =>
                    saisit("indicatif", evenement.target.value)
                  }
                  disabled={enCours}
                  autoComplete="tel-country-code"
                  /* Le libellé « Téléphone » appartient au champ du numéro :
                     sans nom propre, un lecteur d'écran annoncerait cette liste
                     comme « liste déroulante », sans dire de quoi. */
                  aria-label="Indicatif téléphonique du pays"
                  style={INDICATIF_CHOIX}
                >
                  {INDICATIFS.map((indicatif) => (
                    <option key={indicatif.code} value={indicatif.code}>
                      {indicatif.libelle}
                    </option>
                  ))}
                </select>
                <input {...commun} type="tel" style={SAISIE_TEL} />
              </span>
            ) : (
              <input {...commun} type={champ.type} style={SAISIE} />
            )}

            {erreur ? (
              <p id={identifiantErreur} style={ERREUR}>
                {erreur}
              </p>
            ) : null}
          </div>
        );
      })}

      {panneau ? (
        <button
          type="submit"
          disabled={enCours}
          data-hors-etape={envoiHorsEtape}
          className={styles.boutonEnvoi}
          style={BOUTON_PANNEAU}
        >
          {enCours ? "Envoi en cours…" : libelleEnvoi}
        </button>
      ) : (
        <div style={RANGEE_ENVOI} data-hors-etape={envoiHorsEtape}>
          <button
            type="submit"
            disabled={enCours}
            className={styles.boutonEnvoi}
            style={BOUTON}
          >
            {enCours ? "Envoi en cours…" : libelleEnvoi}
          </button>
        </div>
      )}

      {enEtapes ? (
        <div style={NAVIGATION}>
          {etape < DERNIERE_ETAPE ? (
            <button
              type="button"
              onClick={suivant}
              className={styles.boutonEnvoi}
              style={BOUTON_SUIVANT}
            >
              Suivant
            </button>
          ) : null}
          {etape > 0 ? (
            <button type="button" onClick={precedent} disabled={enCours} style={RETOUR}>
              <span aria-hidden="true">← </span>Retour
            </button>
          ) : null}
        </div>
      ) : null}

      <MentionsRgpd style={panneau ? MENTION_PANNEAU : MENTION} />

      {/* Une seule zone d'annonce, toujours présente dans le document : un
          lecteur d'écran n'annonce pas le contenu d'un élément qui vient
          d'apparaître. `polite` n'interrompt pas la saisie en cours. */}
      <p
        role="status"
        aria-live="polite"
        style={{
          ...ANNONCE,
          // L'annonce ne dit pas son sens par la couleur SEULE : elle porte un
          // texte explicite, et le lecteur d'écran l'entend par `role="status"`.
          // La couleur n'est qu'un renfort, d'où des jetons de la charte et non
          // une palette de framework.
          color: etat === "erreur" ? "var(--err)" : "var(--ok)",
        }}
        className={styles.annonce}
      >
        {annonce}
      </p>
    </form>
  );
}

/**
 * Information au point de collecte, exigée par le RGPD (articles 13 et 14) :
 * qui traite, pour quoi, qui reçoit, où lire le reste. Fixe et non
 * paramétrable, car une page qui pose un formulaire ne doit pas pouvoir
 * l'oublier en omettant une propriété. Partagée avec la variante du hub
 * (`FormulaireBesoin`) : un texte légal écrit une seule fois ne diverge pas.
 */
export function MentionsRgpd({ style }: { style: CSSProperties }) {
  return (
    <>
      <p style={style}>
        Données traitées par Migen pour répondre à votre demande, enregistrées
        dans HubSpot. Droits et durées de conservation :{" "}
        {/* `/confidentialite/`, l'URL de l'inventaire. L'ancienne,
            `/politique-de-confidentialite/`, est une 301 depuis le site
            WordPress : y lier depuis chaque formulaire du site aurait coûté
            une redirection à chaque clic, et à chaque passage de robot. */}
        <Link href="/confidentialite/" className="underline">
          politique de confidentialité
        </Link>
      </p>

      {/* Dans SON PROPRE paragraphe, et pas à la suite du précédent. Deux
          raisons, et la première suffirait. Ce sont deux informations
          distinctes : ce qu'on fait de la demande, puis ce qu'on fera de
          l'adresse ensuite. Les coller en un bloc demandait au lecteur de les
          démêler. Seconde raison, mesurée : accolées, les portes qui comparent
          le rendu à la capture lisaient un fragment commençant par « . Vos
          informations » et ne le reconnaissaient plus. */}
      <p style={style}>{MENTION_PROSPECTION}</p>

      {/* Décision de Mehdi le 30/11 : envoyer vaut accord, en tout petit
          (components/consentement/accord-envoi.ts). */}
      <p style={{ ...style, fontSize: 10, lineHeight: 1.4, opacity: 0.8 }}>
        {MENTION_ACCORD_ENVOI}
      </p>
    </>
  );
}

export const MENTION_ACCORD_ENVOI =
  "En envoyant ce formulaire, vous acceptez les cookies de mesure d’audience, de publicité et de suivi commercial.";

/** Les erreurs par champ que la route renvoie en 422, limitées aux champs du contact. */
export function erreursDuServeur(corps: unknown): Erreurs | null {
  if (typeof corps !== "object" || corps === null) return null;
  const brutes = (corps as { erreurs?: unknown }).erreurs;
  if (typeof brutes !== "object" || brutes === null) return null;
  const retenues: Erreurs = {};
  for (const champ of CHAMPS_CONTACT) {
    const texte = (brutes as Record<string, unknown>)[champ];
    if (typeof texte === "string" && texte) retenues[champ] = texte;
  }
  return Object.keys(retenues).length ? retenues : null;
}

/** Le serveur renvoie `{ message }` : tout autre corps est ignoré. */
export function messageDuServeur(corps: unknown): string | null {
  if (typeof corps !== "object" || corps === null) return null;
  const message = (corps as { message?: unknown }).message;
  return typeof message === "string" && message ? message : null;
}
