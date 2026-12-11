# Not Enough Time en homelab01

El servicio Nuxt se ejecuta con Node 24 como unidad de usuario de systemd en `127.0.0.1:3070`. Cloudflare Tunnel conecta ese puerto con `notenoughtime.jonatancheca.com`. La aplicación Access usa la política de invitaciones `coders`. El origen verifica la firma, el emisor, la audiencia y la caducidad del JWT de Access. El correo verificado identifica el perfil en SQLite. Cada perfil conecta su canal propio de YouTube. Las suscripciones y sus reglas son independientes, incluso cuando dos personas siguen al mismo canal.

## Invitar a una persona

1. Añade el correo con el que entrará en la aplicación a la política `coders` de Cloudflare Access.
2. Mientras el proyecto OAuth esté en **Testing**, selecciona el proyecto de Not Enough Time en Google Cloud. En **Test users**, pulsa **Add users**, introduce el correo de la cuenta de Google con la que autorizará YouTube y guarda el cambio. Este correo puede ser distinto del que usa en Cloudflare. [Abrir Audience en Google Cloud](https://console.cloud.google.com/auth/audience).

## SQLite y credenciales

La base exclusiva de esta aplicación está en `~/.local/share/not-enough-time/personal.sqlite3`. Conserva minutos diarios, orden de los canales, canales excluidos y formatos seleccionados por canal, identificadores de vídeos ocultados, posición de reproducción y caché de YouTube. El panel muestra la última copia guardada, incluso si tiene más de una hora. El botón «Actualizar» consulta YouTube. Al entrar sin una copia disponible, se hace la primera descarga. Las instantáneas caducadas se purgan a los treinta días. Las personas invitadas empiezan con un perfil vacío.

El token de renovación se cifra con AES-256-GCM. La clave se guarda en `~/.config/not-enough-time/token.key`. El token de acceso de lectura permanece en la memoria del servidor. La primera vez que votas, guardas un vídeo o modificas una lista, el servidor solicita acceso de escritura offline. Guarda la credencial de renovación cifrada y las fechas de concesión y caducidad en SQLite. Las siguientes acciones del mismo perfil obtienen acceso sin abrir Google durante un máximo de siete días, también desde otro dispositivo. Si Google invalida el permiso antes, la siguiente acción vuelve a solicitarlo. Para votar desde Mis Shorts, Google vuelve al servidor por el mismo URI de retorno que usa la conexión de lectura. El servidor entrega el token de voto una sola vez al reproductor que inició la autorización y lo descarta al cabo de diez minutos si nadie lo recoge. Desconectar revoca el permiso y elimina los datos de esa conexión de la aplicación.

En el cliente OAuth **Web application** de Google, registra el origen `https://notenoughtime.jonatancheca.com` para las acciones de escritura y el URI de retorno exacto `https://notenoughtime.jonatancheca.com/api/personal/callback` para la lectura persistente. Guarda los campos `client_id` y `client_secret` del cliente como objeto JSON en `~/.config/not-enough-time/google.json` con permisos 0600. El servidor lee este archivo al conectar. Si Google exige autorización de nuevo, conecta la misma cuenta.

El respaldo automático se ejecuta a las 05:45 en homelab01. Consulta cómo recuperar la base y las conexiones desde R2 en la [guía de copias de seguridad](backup.md).

## Instalar una versión

1. En un directorio nuevo, instala las dependencias con `corepack pnpm install --frozen-lockfile` y compila con `corepack pnpm build`. El resultado es `.output/`.
2. Ejecuta `node ops/prepare-storage.mjs` con el usuario del servicio. Conserva la clave de cifrado junto a las copias de seguridad de SQLite.
3. Apunta `~/.local/share/not-enough-time/current` al directorio de salida de la versión elegida. Instala `ops/not-enough-time.service` en `~/.config/systemd/user/`.
4. En `~/.config/not-enough-time/service.env`, define `NET_ORIGIN` con el origen HTTPS, `NET_ACCESS_ISSUER` con el origen HTTPS del equipo Cloudflare, `NET_ACCESS_AUD` con la audiencia de la aplicación y `NET_OWNER_EMAIL` con el correo verificado del propietario de los datos anteriores. La primera migración usa ese correo para asignar la conexión, los ajustes, el progreso y las cachés. En desarrollo por loopback, el perfil predeterminado se llama `local`. Para probar un segundo perfil, arranca el servidor con `NET_LOCAL_PROFILE` definido en su entorno.
5. Ejecuta `systemctl --user daemon-reload` y `systemctl --user enable --now not-enough-time`. Después de cambiar la versión, ejecuta `systemctl --user restart not-enough-time`.

Antes de migrar una instalación de un solo perfil, guarda una copia consistente de SQLite en el directorio privado de copias de seguridad. Si debes volver a una versión anterior a la migración, detén el servicio y restaura también esa copia. Para volver a una versión con el mismo esquema, apunta `current` a su directorio de salida y reinicia la unidad. La base y la configuración pertenecen a la instalación y se conservan entre versiones.

## Actualizar YouTube desde cron

Conecta YouTube una vez desde la aplicación. Después, el usuario `jona` puede actualizar suscripciones, publicaciones y votos aunque el navegador esté cerrado. Instala la versión y la unidad systemd de esta revisión, ejecuta `systemctl --user daemon-reload` y reinicia el servicio.

Prueba la llamada en homelab01 con:

```sh
curl --silent --show-error --fail-with-body --unix-socket "/run/user/$(id -u)/not-enough-time/youtube.sock" --request POST http://localhost/refresh
```

La llamada recorre los perfiles con credencial, guarda cada resultado en SQLite y devuelve una línea por perfil. Un fallo en un perfil queda en el registro y permite actualizar los siguientes. Actualiza también la lista de Shorts y sus «Me gusta». La respuesta indica la fecha, los totales de canales, vídeos y Shorts, y cuántos canales se actualizaron o fallaron. Si se actualiza al menos un canal y otros fallan, curl termina con éxito y el registro indica «Actualización parcial». Los canales pendientes conservan sus datos vigentes y se vuelven a consultar en la siguiente ejecución. Si la actualización es parcial y faltan votos de Shorts, el aviso también lo indica. Si fallan todos los canales, se pierde la conexión con YouTube o una actualización de todos los canales queda incompleta por los votos, curl termina con error. Una cuenta conectada sin suscripciones devuelve ambos contadores a cero. El socket está dentro de un directorio privado del usuario del servicio.

En homelab01, el cron de `jona` se ejecuta cada seis horas, a las 03:00, 09:00, 15:00 y 21:00, hora del servidor. Consulta el resultado con `journalctl -t not-enough-time-youtube`.

```cron
0 3,9,15,21 * * * /usr/bin/flock -n /run/user/1000/not-enough-time/refresh.lock /usr/bin/systemd-cat --identifier=not-enough-time-youtube /usr/bin/curl --silent --show-error --fail-with-body --max-time 1740 --unix-socket /run/user/1000/not-enough-time/youtube.sock --request POST http://localhost/refresh
```
