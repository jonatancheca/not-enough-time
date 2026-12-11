# Copias y recuperación en homelab01

A las 05:45 de Europe/Madrid, el temporizador de usuario crea una instantánea consistente de la SQLite activa con `VACUUM INTO`, verifica la identidad de la aplicación, la integridad y las claves foráneas. Guarda el archivo con permisos privados en `~/.local/share/not-enough-time/daily-backups/`, lo sube a `cloudflare-r2:not-enough-time-backup/snapshots/` y compara la descarga con el original. Solo entonces comunica el éxito al monitor push **Backup Not Enough Time** en Uptime Kuma. El temporizador recupera una ejecución pendiente al arrancar.

El trabajo conserva el día UTC en curso y los seis anteriores. Purga primero las copias diarias caducadas en ambos destinos. R2 tiene además una regla independiente de caducidad de siete días en `snapshots/`. La carpeta de copias manuales previas a migraciones tiene su propio ciclo de mantenimiento. El bucket es privado. Los tokens de renovación permanecen cifrados en SQLite y la clave se custodia fuera de R2. [Decisión de recuperación](adr/0011-recuperacion-de-perfiles-desde-r2.md).

## Instalar y comprobar

Como usuario del servicio y desde una copia del repositorio en homelab01:

```sh
base="$HOME/.local/share/not-enough-time/backup-tools"
install -d -m 700 "$base/ops" "$base/shared"
install -m 600 ops/backup-r2.py ops/personal-backup.mjs ops/provision-kuma.py "$base/ops/"
install -m 600 shared/personalToken.ts "$base/shared/"
install -m 600 ops/not-enough-time-backup.service ops/not-enough-time-backup.timer "$HOME/.config/systemd/user/"
python3 "$base/ops/provision-kuma.py"
# Tras crear monitores, reinicia Kuma para cargarlos.
systemctl --user restart uptime-kuma
systemctl --user daemon-reload
systemctl --user enable --now not-enough-time-backup.timer
systemctl --user start not-enough-time-backup.service
systemctl --user list-timers not-enough-time-backup.timer
journalctl --user -u not-enough-time-backup.service -n 25
```

El servicio usa Node 24, Python 3 y `~/.local/bin/rclone` con el remoto `cloudflare-r2`. Configura el bucket `not-enough-time-backup` con acceso privado y concede lectura, escritura, listado y borrado de sus objetos al trabajo. El script de aprovisionamiento se ejecuta por SSH como propietario del servicio Uptime Kuma. Añade los dos monitores en una transacción en la base local de Kuma, con el propietario de **Backup MisHistorias** y sus notificaciones predeterminadas. Al repetirlo verifica los monitores existentes. El monitor push **Backup Not Enough Time** admite 26 horas entre copias. Su token se genera en el servidor y se guarda con permisos 0600 en `~/.config/not-enough-time/backup-kuma-token`. El trabajo lo envía al servicio local en `127.0.0.1:3002`.

El monitor HTTP de palabra clave **Not Enough Time** consulta cada minuto el manifiesto del origen en `http://127.0.0.1:3070/manifest.webmanifest`. Exige HTTP 200 y el texto `Not Enough Time`. Así detecta una caída de la aplicación sin necesitar el permiso de ningún perfil.

## Restaurar en un directorio de prueba

Escoge una copia de menos de siete días. El comando prepara un archivo nuevo y rechaza sobrescribir un destino. Cuando sobreviva la base activa, úsala como referencia de las autorizaciones vigentes. Antes de una sustitución real, detén la aplicación **antes de leer la referencia** y mantenla detenida hasta instalar la base recuperada. Para un simulacro aislado puede seguir funcionando.

```sh
umask 077
data="$HOME/.local/share/not-enough-time"
remote="cloudflare-r2:not-enough-time-backup/snapshots"
"$HOME/.local/bin/rclone" lsf "$remote" --s3-no-check-bucket
read -r -p "Nombre exacto de la copia: " name
tmp=$(mktemp -d)
"$HOME/.local/bin/rclone" copyto "$remote/$name" "$tmp/$name" --s3-no-check-bucket
node "$data/backup-tools/ops/personal-backup.mjs" restore "$tmp/$name" "$tmp/recovered.sqlite3" --current "$data/personal.sqlite3"
```

Una conexión borrada o reemplazada después de la copia queda fuera. Cada conexión admitida recupera su credencial de lectura vigente. Tras restaurar, la primera acción de escritura vuelve a solicitar permiso. Si la credencial ya se invalidó, se conservan sus ajustes y se eliminan sus cachés. El comando comprueba la integridad del resultado.

## Pérdida total del servidor

1. Recupera el cliente OAuth original y `token.key` en la nueva configuración privada. En el PC de custodia, el cliente coincide con `~/.config/not-enough-time/google.json`. La clave del servidor está protegida con DPAPI del usuario de Windows en `%LOCALAPPDATA%\NotEnoughTime\Recovery\homelab01-token.dpapi`. Windows necesita ese perfil para descifrarla. La instalación de desarrollo utiliza su propia clave.
2. En un servidor nuevo, crea `~/.config/not-enough-time/` con permisos 0700. Desde PowerShell, con el alias SSH dirigido al servidor de recuperación, transfiere la clave directamente:

   ```powershell
   $sealed = Get-Content -Raw (Join-Path $env:LOCALAPPDATA 'NotEnoughTime/Recovery/homelab01-token.dpapi')
   $key = ConvertTo-SecureString $sealed
   [Net.NetworkCredential]::new('', $key).Password | ssh homelab01 'umask 077; set -C; tr -d "\r\n" > ~/.config/not-enough-time/token.key'
   ```

   Este comando exige que la clave de destino sea nueva. Instala `google.json` con permisos 0600 y restablece la configuración de Cloudflare Access y el cliente OAuth según la [guía del servicio](homelab.md).
3. Obtén confirmación independiente de cada titular de que su conexión seguía activa y no pidió borrar sus datos desde la fecha de la copia. Escribe solo esos correos de perfil en un archivo JSON privado, por ejemplo `["persona@example.test"]`. Una lista vacía recupera cero perfiles. Usa la lista confirmada directamente por los titulares, nunca una lista extraída de la copia.
4. Descarga la copia como en el simulacro. Ejecuta `node "$data/backup-tools/ops/personal-backup.mjs" restore "$tmp/$name" "$tmp/recovered.sqlite3" --confirmed "$tmp/confirmados.json" "$HOME/.config/not-enough-time"`. El comando comprueba con Google el permiso de cada perfil confirmado. Omite las autorizaciones revocadas. Si Google no está disponible, falla sin publicar el archivo.
5. Con el servicio detenido, aparta juntos la SQLite activa y sus posibles archivos `-wal`, `-shm` y `-journal` en un directorio privado de recuperación. Instala el resultado validado como `personal.sqlite3` con permiso 0600. Arranca el servicio, comprueba los perfiles y elimina el directorio temporal del simulacro o de recuperación cuando termines. Conserva cualquier copia de contingencia con los mismos límites de privacidad.
