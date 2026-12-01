# Identificar los perfiles personales con Cloudflare Access

En homelab01, la identidad verificada por Cloudflare Access determina a quién pertenece cada perfil. Una política propia de la aplicación controla las invitaciones. Cada persona autoriza por separado su canal de YouTube, que puede pertenecer a un correo diferente del que usa para entrar.

Al pasar de una instalación personal a varios perfiles, la conexión existente, los ajustes y el progreso pertenecen al propietario original. Los demás perfiles empiezan vacíos, con independencia del orden de su primera visita.

Cada perfil puede vincular un canal propio de YouTube, exclusivo de ese perfil. Para cambiarlo, la persona desconecta el anterior y elimina sus datos asociados. Los canales suscritos pueden coincidir entre perfiles. El cron actualiza por separado cada conexión activa.
