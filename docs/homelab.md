# Not Enough Time en homelab01

El servicio Nuxt se ejecuta con Node 24 como unidad de usuario de systemd en `127.0.0.1:3070`. Cloudflare Tunnel conecta ese puerto con `notenoughtime.jonatancheca.com`. La aplicación Access usa la política reutilizable `only me`. El origen verifica la firma del JWT, su emisor, audiencia y correo.

## SQLite y credenciales

La base exclusiva de esta aplicación está en `~/.local/share/not-enough-time/personal.sqlite3`. Conserva minutos diarios, orden de los canales, canales excluidos y formatos seleccionados por canal, identificadores de vídeos ocultados, posición de reproducción y caché de YouTube. La caché permanece fresca una hora. Las instantáneas caducadas se purgan a los treinta días. Se empieza con preferencias nuevas.

El token de renovación se cifra con AES-256-GCM. La clave se guarda en `~/.config/not-enough-time/token.key`. El token de acceso de lectura permanece en la memoria del servidor. Cuando votas o guardas un vídeo en una playlist, el navegador solicita el permiso de escritura y conserva el token temporal en la memoria de la pestaña. Para votar desde Mis Shorts, Google vuelve al servidor por el mismo URI de retorno que usa la conexión de lectura. El servidor entrega el token de voto una sola vez al reproductor que inició la autorización y lo descarta al cabo de diez minutos si nadie lo recoge. Desconectar revoca el permiso y elimina los datos de esa conexión de la aplicación.

En el cliente OAuth **Web application** de Google, registra el origen `https://notenoughtime.jonatancheca.com` para las acciones de escritura y el URI de retorno exacto `https://notenoughtime.jonatancheca.com/api/personal/callback` para la lectura persistente. Guarda los campos `client_id` y `client_secret` del cliente como objeto JSON en `~/.config/not-enough-time/google.json` con permisos 0600. El servidor lee este archivo al conectar. Si Google exige autorización de nuevo, conecta la misma cuenta.

## Instalar una versión

1. En un directorio nuevo, instala las dependencias con `corepack pnpm install --frozen-lockfile` y compila con `corepack pnpm build`. El resultado es `.output/`.
2. Ejecuta `node ops/prepare-storage.mjs` con el usuario del servicio. Conserva la clave de cifrado junto a las copias de seguridad de SQLite.
3. Apunta `~/.local/share/not-enough-time/current` al directorio de salida de la versión elegida. Instala `ops/not-enough-time.service` en `~/.config/systemd/user/`.
4. En `~/.config/not-enough-time/service.env`, define `NET_ORIGIN` con el origen HTTPS, `NET_ACCESS_ISSUER` con el origen HTTPS del equipo Cloudflare, `NET_ACCESS_AUD` con la audiencia de la aplicación y `NET_OWNER_EMAIL` con el correo autorizado.
5. Ejecuta `systemctl --user daemon-reload` y `systemctl --user enable --now not-enough-time`. Después de cambiar la versión, ejecuta `systemctl --user restart not-enough-time`.

Para volver a una versión anterior, apunta `current` a su directorio de salida y reinicia la unidad. La base y la configuración pertenecen a la instalación y se conservan entre versiones.

## Actualizar YouTube desde cron

Conecta YouTube una vez desde la aplicación. Después, el usuario `jona` puede actualizar suscripciones, publicaciones y votos aunque el navegador esté cerrado. Instala la versión y la unidad systemd de esta revisión, ejecuta `systemctl --user daemon-reload` y reinicia el servicio.

Prueba la llamada en homelab01 con:

```sh
curl --silent --show-error --fail-with-body --unix-socket "/run/user/$(id -u)/not-enough-time/youtube.sock" --request POST http://localhost/refresh
```

La llamada espera a que el servicio guarde el resultado en SQLite. Actualiza también la lista de Shorts y las fechas de sus votos. Devuelve la fecha de actualización y el número de canales, vídeos y Shorts. Si la cuenta está desconectada, YouTube falla o algún canal queda pendiente, curl termina con un código distinto de cero. El socket está dentro de un directorio privado del usuario del servicio.

Por ejemplo, esta entrada en `crontab -e` de `jona` actualiza los datos a las 06:00, hora del servidor:

```cron
0 6 * * * /usr/bin/curl --silent --show-error --fail-with-body --unix-socket "/run/user/$(id -u)/not-enough-time/youtube.sock" --request POST http://localhost/refresh
```
