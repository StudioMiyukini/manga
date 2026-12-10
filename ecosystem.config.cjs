// PM2 — Manga Shelf + son tunnel cloudflared dédié (modèle apps/admin, ais,
// portail-it).
// Un tunnel par app : ajouter un hôte ici ne redémarre aucun autre site.
// Le serveur lit ses secrets depuis .env (non versionné) via --env-file.
//
// Extension .cjs et non .js : le paquet est en "type": "module", et PM2 charge
// ses fichiers d'écosystème avec require(). Un `export default` lui remet un
// espace de noms de module, où il ne trouve pas la clé `apps` — il refuse alors
// de démarrer. C'est ce qui a laissé Manga Shelf tourner hors de PM2, donc sans
// redémarrage automatique. Les autres apps du monorepo (ais, portail-it) sont
// en .cjs pour la même raison.
//
//   pm2 start ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'manga',
      script: 'server/dist/server.mjs',
      cwd: __dirname,
      interpreter: 'node',
      interpreter_args: '--env-file=.env',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      max_memory_restart: '256M',
      time: true,
    },
    {
      name: 'manga-tunnel',
      // Barres obliques et non antislashs : Windows les accepte partout, et
      // elles ne peuvent pas etre avalees comme sequence d'echappement JS.
      script: '/usr/local/bin/cloudflared',
      args: ['tunnel', '--no-autoupdate', '--config', '/etc/cloudflared/manga-config.yml', 'run'],
      interpreter: 'none',
      autorestart: true,
      time: true,
    },
  ],
};
