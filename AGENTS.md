# Instrucciones del repositorio

- Usa siempre la skill `/caveman`.
- Si `gh auth status` falla dentro del sandbox, repítelo fuera del sandbox antes de concluir que la autenticación está caducada. Detén el trabajo y pide renovar la autenticación solo si también falla fuera del sandbox.
- Pregunta las dudas antes de empezar.
- Cuando pida hacer una issue, haz commit, push y ciérrala al terminar.
- Si durante la resolución de dudas se cambia el planteamiento de la tarea de la issue entonces al acabar modificar la issue indicando esos cambios, remplazando el texto original
- Trabaja siempre en la rama actual. Crea o cambia de rama solo cuando se pida expresamente.

## Despliegue en homelab01

- La aplicación se despliega por SSH desde este PC con `ssh homelab01`. El alias conecta como `jona`. Cloudflare Tunnel publica el servicio de `127.0.0.1:3070` en `https://notenoughtime.jonatancheca.com` con la política de acceso `only me`.
- En el servidor, la instalación está en `/home/jona/.local/share/not-enough-time/`. Cada versión se compila en `releases/<versión>/` y el enlace `current` apunta a su directorio `.output/`. Desde la raíz de la instalación, usa `readlink -f current` para localizar la versión activa.
- La base SQLite está en `/home/jona/.local/share/not-enough-time/personal.sqlite3`. La configuración y las credenciales están en `/home/jona/.config/not-enough-time/`. Conserva ambas ubicaciones al cambiar de versión.
- La unidad de usuario está en `/home/jona/.config/systemd/user/not-enough-time.service`. Comprueba su estado en el servidor con `systemctl --user status not-enough-time`. Para desplegar o volver a una versión anterior, sigue la [guía de despliegue](docs/homelab.md).
