// Registre d'espaces de noms MSCM du projet manga — declare les noeuds
// racines (par couche) des ids hierarchiques. Fichier de doc uniquement.

/*
 * @id     domain
 * @do     regrouper_domaine
 * @role   donnee
 * @layer  domaine
 * @human  Couche domaine : logique métier de manga.
 */

/*
 * @id     infra
 * @do     regrouper_infra
 * @role   orchestration
 * @layer  infra
 * @human  Couche infrastructure : accès données, services externes.
 */

/*
 * @id     outil
 * @do     regrouper_outils
 * @role   donnee
 * @layer  outil
 * @human  Couche outils : utilitaires transverses.
 */

/*
 * @id     security
 * @do     regrouper_securite
 * @role   securite
 * @layer  infra
 * @human  Couche sécurité : authentification et gardes.
 */

/*
 * @id     shared
 * @do     regrouper_partage
 * @role   donnee
 * @layer  domaine
 * @human  Couche partagée : types communs.
 */

/*
 * @id     ui
 * @do     encadrer_ui
 * @role   ui
 * @layer  ui
 * @human  Couche interface : client et API d'affichage.
 */

/*
 * @id     ui.api
 * @do     exposer_api_ui
 * @role   orchestration
 * @layer  infra
 * @human  UI — points d'API consommés par le client.
 */

/*
 * @id     ui.client
 * @do     encadrer_client_ui
 * @role   ui
 * @layer  ui
 * @human  UI — application cliente.
 */

