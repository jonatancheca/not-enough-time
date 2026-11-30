# Alojar la aplicación personal y sus datos en homelab01

Para compartir ajustes y reanudar la reproducción entre dispositivos, la aplicación pasará a ejecutarse como servicio nativo en homelab01. Usará un archivo SQLite exclusivo en el directorio privado de la aplicación. El proceso Nuxt será su único escritor y los dispositivos accederán a los datos mediante la API. Cloudflare Access limitará el acceso al correo del propietario a través de Cloudflare Tunnel.

SQLite conservará las reglas por canal, la capacidad diaria y el punto de reproducción de los verticales. Los dispositivos compartirán una caché de suscripciones, publicaciones y votos, con una hora de vigencia y una retención máxima de treinta días. La instalación empezará con datos nuevos.

Esta decisión sustituye la integración exclusiva en el navegador del [ADR 0001](0001-use-browser-only-youtube-integration.md). El servidor custodiará el token de renovación de YouTube cifrado con una clave externa a la base de datos. La aplicación solicitará el permiso de voto cuando el propietario pulse «Me gusta», según el [ADR 0003](0003-progreso-y-voto-en-verticales.md).
